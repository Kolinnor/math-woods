import { executeRedisCommand } from "@/lib/rate-limit";

const key = "kofi:rejected-test";

async function diagnostic(parts: string[]) {
  const url = process.env.RATE_LIMIT_REDIS_URL?.trim();
  if (!url) return null;
  // Diagnostics must never block the verification flow if Valkey is unavailable.
  return executeRedisCommand(url, parts).catch(() => null);
}

export async function recordRejectedTest(hasToken: boolean) {
  await diagnostic(["SET", key, hasToken ? "mismatch" : "missing", "EX", "900"]);
}

export async function clearRejectedTest() {
  await diagnostic(["DEL", key]);
}

export async function rejectedTest() {
  const result = await diagnostic(["GET", key]);
  return result === "mismatch" || result === "missing" ? result : null;
}
