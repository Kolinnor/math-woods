export const OBSERVABILITY_RANGES = ["24h", "7d", "30d"] as const;
export type ObservabilityRange = (typeof OBSERVABILITY_RANGES)[number];

export type ObservabilityPoint = {
  timestamp: number;
  value: number;
};

export type ObservabilityChart = {
  key: string;
  title: string;
  unit: "%" | "ms" | "req/s" | "MiB";
  warningAt?: number;
  dangerAt?: number;
  points: ObservabilityPoint[];
};

export type ObservabilityAlert = {
  name: string;
  severity: string;
  summary: string;
  activeAt: string | null;
};

export type ObservabilityTarget = {
  job: string;
  up: boolean;
};

export type SlowRoute = {
  route: string;
  device: string;
  lcpMs: number;
};

export type WebVitalQuality = {
  name: string;
  device: string;
  poorPercent: number;
  reports: number;
};

export type ObservabilityDashboard = {
  available: boolean;
  unavailableSections: string[];
  message?: string;
  charts: ObservabilityChart[];
  alerts: ObservabilityAlert[];
  targets: ObservabilityTarget[];
  slowRoutes: SlowRoute[];
  webVitalQuality: WebVitalQuality[];
};

type PrometheusMatrixResult = {
  metric: Record<string, string>;
  values: Array<[number, string]>;
};

type PrometheusVectorResult = {
  metric: Record<string, string>;
  value: [number, string];
};

type PrometheusEnvelope<T> = {
  status: string;
  data: T;
  error?: string;
};

type PrometheusQueryData<T> = {
  result: T[];
};

const RANGE_CONFIG: Record<ObservabilityRange, { seconds: number; step: number; timeoutMs: number }> = {
  "24h": { seconds: 24 * 60 * 60, step: 5 * 60, timeoutMs: 4_000 },
  "7d": { seconds: 7 * 24 * 60 * 60, step: 30 * 60, timeoutMs: 10_000 },
  "30d": { seconds: 30 * 24 * 60 * 60, step: 2 * 60 * 60, timeoutMs: 15_000 }
};

const CHART_QUERIES: Array<Omit<ObservabilityChart, "points"> & { query: string }> = [
  {
    key: "cpu",
    title: "CPU",
    unit: "%",
    warningAt: 75,
    dangerAt: 90,
    query: "100 * (1 - avg(rate(node_cpu_seconds_total{mode=\"idle\"}[5m])))"
  },
  {
    key: "memory",
    title: "Memory",
    unit: "%",
    warningAt: 80,
    dangerAt: 90,
    query: "100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)"
  },
  {
    key: "disk",
    title: "Disk",
    unit: "%",
    warningAt: 80,
    dangerAt: 90,
    query: "100 * (1 - node_filesystem_avail_bytes{mountpoint=\"/\"} / node_filesystem_size_bytes{mountpoint=\"/\"})"
  },
  {
    key: "app-memory",
    title: "App memory",
    unit: "MiB",
    warningAt: 2048,
    dangerAt: 4096,
    query: "sum(container_memory_working_set_bytes{container_label_com_docker_compose_service=\"app\"}) / 1024 / 1024"
  },
  {
    key: "requests",
    title: "Traffic",
    unit: "req/s",
    query: "sum(rate(caddy_http_requests_total{handler=\"subroute\"}[5m]))"
  },
  {
    key: "latency",
    title: "HTTP p95",
    unit: "ms",
    warningAt: 700,
    dangerAt: 1000,
    query: "1000 * histogram_quantile(0.95, sum(rate(caddy_http_request_duration_seconds_bucket{handler=\"subroute\"}[5m])) by (le))"
  },
  {
    key: "errors",
    title: "5xx errors",
    unit: "req/s",
    warningAt: 0.02,
    dangerAt: 0.1,
    query: "sum(rate(caddy_http_response_duration_seconds_count{handler=\"subroute\",code=~\"5..\"}[5m])) or (0 * sum(rate(caddy_http_response_duration_seconds_count{handler=\"subroute\"}[5m])))"
  }
];

export function parseObservabilityRange(value: unknown): ObservabilityRange {
  return OBSERVABILITY_RANGES.includes(value as ObservabilityRange)
    ? value as ObservabilityRange
    : "24h";
}

function prometheusBaseUrl() {
  return process.env.OBSERVABILITY_PROMETHEUS_URL?.trim().replace(/\/$/, "") ?? "";
}

async function prometheusFetch<T>(path: string, params: Record<string, string>, timeoutMs = 4_000) {
  const baseUrl = prometheusBaseUrl();
  if (!baseUrl) throw new Error("Performance history is not configured in this environment.");
  const url = new URL(path, `${baseUrl}/`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`Prometheus returned ${response.status}.`);
  const payload = await response.json() as PrometheusEnvelope<T>;
  if (payload.status !== "success") throw new Error(payload.error || "Prometheus query failed.");
  return payload.data;
}

async function queryRange(query: string, range: ObservabilityRange) {
  const config = RANGE_CONFIG[range];
  const end = Math.floor(Date.now() / 1000);
  const data = await prometheusFetch<PrometheusQueryData<PrometheusMatrixResult>>(
    "/api/v1/query_range",
    {
      query,
      start: String(end - config.seconds),
      end: String(end),
      step: String(config.step),
      timeout: `${(config.timeoutMs - 1_000) / 1_000}s`
    },
    config.timeoutMs
  );
  return (data.result[0]?.values ?? []).flatMap(([timestamp, rawValue]) => {
    const value = Number(rawValue);
    return Number.isFinite(value) ? [{ timestamp, value }] : [];
  });
}

async function queryVector(query: string, timeoutMs = 4_000) {
  const data = await prometheusFetch<PrometheusQueryData<PrometheusVectorResult>>(
    "/api/v1/query",
    { query, timeout: `${(timeoutMs - 1_000) / 1_000}s` },
    timeoutMs
  );
  return data.result;
}

async function loadAlerts() {
  const data = await prometheusFetch<{
    alerts: Array<{
      labels: Record<string, string>;
      annotations: Record<string, string>;
      activeAt?: string;
    }>;
  }>("/api/v1/alerts", {});
  return data.alerts.map((alert) => ({
    name: alert.labels.alertname ?? "Alert",
    severity: alert.labels.severity ?? "warning",
    summary: alert.annotations.summary ?? alert.labels.alertname ?? "Active alert",
    activeAt: alert.activeAt ?? null
  }));
}

async function loadTargets() {
  const results = await queryVector("up");
  return results
    .map((result) => ({ job: result.metric.job ?? result.metric.instance ?? "unknown", up: Number(result.value[1]) === 1 }))
    .sort((left, right) => left.job.localeCompare(right.job));
}

async function loadSlowRoutes(range: ObservabilityRange) {
  const window = range;
  const results = await queryVector(
    `1000 * topk(8, histogram_quantile(0.75, sum by (le, route, device) (increase(math_woods_web_vital_duration_seconds_bucket{name="LCP"}[${window}]))))`,
    RANGE_CONFIG[range].timeoutMs
  );
  return results.flatMap((result) => {
    const lcpMs = Number(result.value[1]);
    if (!Number.isFinite(lcpMs)) return [];
    return [{
      route: result.metric.route ?? "/",
      device: result.metric.device ?? "unknown",
      lcpMs
    }];
  }).sort((left, right) => right.lcpMs - left.lcpMs);
}

async function loadWebVitalQuality(range: ObservabilityRange) {
  const totalQuery = `sum by (name, device) (increase(math_woods_web_vital_reports_total[${range}]))`;
  const poorQuery = `sum by (name, device) (increase(math_woods_web_vital_reports_total{rating="poor"}[${range}]))`;
  const timeoutMs = RANGE_CONFIG[range].timeoutMs;
  const [totals, poor] = await Promise.all([queryVector(totalQuery, timeoutMs), queryVector(poorQuery, timeoutMs)]);
  const poorByKey = new Map(poor.map((item) => [
    `${item.metric.name}:${item.metric.device}`,
    Number(item.value[1])
  ]));
  return totals.flatMap((item) => {
    const reports = Number(item.value[1]);
    if (!Number.isFinite(reports) || reports <= 0) return [];
    const name = item.metric.name ?? "unknown";
    const device = item.metric.device ?? "unknown";
    const poorReports = poorByKey.get(`${name}:${device}`) ?? 0;
    return [{ name, device, reports, poorPercent: 100 * poorReports / reports }];
  }).sort((left, right) => left.name.localeCompare(right.name) || left.device.localeCompare(right.device));
}

export async function loadObservabilityDashboard(range: ObservabilityRange): Promise<ObservabilityDashboard> {
  const unavailableSections: string[] = [];
  let message: string | undefined;
  // A slow query must not hide unrelated charts or turn unknown alerts into "no alerts".
  async function section<T>(key: string, load: () => Promise<T[]>) {
    try {
      return await load();
    } catch (error) {
      unavailableSections.push(key);
      message ??= error instanceof Error ? error.message : "Performance history is unavailable.";
      return [];
    }
  }
  const [chartPoints, alerts, targets, slowRoutes, webVitalQuality] = await Promise.all([
    Promise.all(CHART_QUERIES.map((chart) => section(chart.key, () => queryRange(chart.query, range)))),
    section("alerts", loadAlerts),
    section("targets", loadTargets),
    section("slowRoutes", () => loadSlowRoutes(range)),
    section("webVitalQuality", () => loadWebVitalQuality(range))
  ]);
  return {
    available: unavailableSections.length < CHART_QUERIES.length + 4,
    unavailableSections,
    message,
    charts: CHART_QUERIES.map(({ query: _query, ...chart }, index) => ({
      ...chart,
      points: chartPoints[index] ?? []
    })),
    alerts,
    targets,
    slowRoutes,
    webVitalQuality
  };
}

// One range request for contiguous complete days, separate bounded requests
// for today and DST changes. A monitoring gap is not a day with zero traffic.
export async function loadDailyPageLoads(days: { start: number; end: number }[]) {
  const values = days.map((): number | null => null);
  const runs: { first: number; last: number; seconds: number }[] = [];
  days.forEach(({ start, end }, i) => {
    const seconds = end - start;
    if (seconds < 60) return;
    const run = runs.at(-1);
    if (run && run.seconds === seconds && days[run.last].start === end) run.last = i;
    else runs.push({ first: i, last: i, seconds });
  });
  await Promise.allSettled(runs.map(async ({ first, last, seconds }) => {
    const data = await prometheusFetch<PrometheusQueryData<PrometheusMatrixResult>>(
      "/api/v1/query_range",
      {
        // Scraped every 15s (deploy/prometheus/prometheus.yml). Suppress days
        // truncated by retention or outages, including the oldest partial day.
        query: `sum(increase(math_woods_web_vital_reports_total{name="FCP"}[${seconds}s]))` +
          ` and (sum(sum_over_time(up{job="math-woods-app"}[${seconds}s])) >= ${Math.ceil(seconds / 15 * 0.95)})`,
        start: String(days[last].end), end: String(days[first].end), step: String(seconds), timeout: "2s"
      }, 3000
    );
    for (const [timestamp, raw] of data.result[0]?.values ?? []) {
      const index = days.findIndex(day => day.end === timestamp);
      const value = Number(raw);
      if (index >= first && index <= last && Number.isFinite(value) && value >= 0) values[index] = Math.round(value);
    }
  }));
  return values;
}
