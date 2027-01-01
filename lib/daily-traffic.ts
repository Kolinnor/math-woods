import { prisma } from "@/lib/db";
import { DAILY_PROBLEM_TIME_ZONE } from "@/lib/daily-problem-schedule";
import { loadDailyPageLoads } from "@/lib/observability-dashboard";

// Copy completed Paris days before the raw Prometheus series expire. Never
// archive a partial day, invent a zero for a gap or replace an existing total.
export async function archivePageTraffic() {
  const zone = DAILY_PROBLEM_TIME_ZONE;
  const missing = await prisma.$queryRaw<{ day: string; start: number; end: number }[]>`
    WITH calendar AS (
      SELECT (now() AT TIME ZONE ${zone})::date - n AS day FROM generate_series(1, 33) n
    )
    SELECT day::text, extract(epoch FROM day::timestamp AT TIME ZONE ${zone})::float8 AS start,
      extract(epoch FROM (day + 1)::timestamp AT TIME ZONE ${zone})::float8 AS end
    FROM calendar c
    WHERE NOT EXISTS (SELECT 1 FROM "DailyPageTraffic" t WHERE t.day = c.day::text)
      AND (day + 1)::timestamp AT TIME ZONE ${zone} < now() - interval '2 minutes'
    ORDER BY c.day DESC
  `;
  if (!missing.length) return;
  const counts = await loadDailyPageLoads(missing);
  const data = missing.flatMap(({ day }, i) => {
    const pageLoads = counts[i];
    return pageLoads === null ? [] : [{ day, pageLoads }];
  });
  if (data.length) await prisma.dailyPageTraffic.createMany({ data, skipDuplicates: true });
}

const worker = globalThis as typeof globalThis & { trafficArchiveTimer?: NodeJS.Timeout };

export function startTrafficArchive() {
  if (worker.trafficArchiveTimer || !process.env.OBSERVABILITY_PROMETHEUS_URL) return;
  const run = () => {
    void archivePageTraffic().catch(() => console.warn("Could not archive daily traffic. Will retry."));
  };
  worker.trafficArchiveTimer = setInterval(run, 6 * 60 * 60 * 1000);
  worker.trafficArchiveTimer.unref();
  run();
}
