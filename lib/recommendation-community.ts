import { prisma } from "@/lib/db";

type Counts = { likes: number; viewers: number };
type CommunityCounts = ReadonlyMap<string, Counts>;
const CACHE_MS = 60 * 60 * 1000;

// Cache only aggregate totals. Each person counts once per
// problem across translations, even if they both opened it and attempted it.
async function loadCommunityCounts(): Promise<CommunityCounts> {
  const rows = await prisma.$queryRaw<Array<Counts & { groupId: string }>>`
    WITH interactions AS (
      SELECT p."translationGroupId", f."userId", true AS liked
      FROM "ProblemFavorite" f JOIN "Problem" p ON p.id = f."problemId"
      UNION ALL
      SELECT e."translationGroupId", e."userId", false
      FROM "ProblemRecommendationExposure" e WHERE e."exposureCount" > 0
      UNION ALL
      SELECT p."translationGroupId", a."userId", false
      FROM "ProblemAttempt" a JOIN "Problem" p ON p.id = a."problemId"
    )
    SELECT i."translationGroupId" AS "groupId",
      (COUNT(DISTINCT i."userId") FILTER (WHERE i.liked))::int AS likes,
      (COUNT(DISTINCT i."userId") FILTER (WHERE NOT i.liked))::int AS viewers
    FROM interactions i JOIN "User" u ON u.id = i."userId"
    WHERE u."deletedAt" IS NULL AND NOT EXISTS (
      SELECT 1 FROM "Problem" own
      WHERE own."translationGroupId" = i."translationGroupId" AND own."authorId" = i."userId"
    )
    GROUP BY i."translationGroupId"
  `;
  return new Map(rows.map(({ groupId, likes, viewers }) => [groupId, { likes, viewers }]));
}

// Next can load the home and browser routes in separate bundles in the same process.
const shared = globalThis as typeof globalThis & {
  recommendationCounts?: { until: number; pending: Promise<CommunityCounts> };
};

export function recommendationCommunityCounts(): Promise<CommunityCounts> {
  const now = Date.now();
  if (shared.recommendationCounts && now < shared.recommendationCounts.until) {
    return shared.recommendationCounts.pending;
  }
  const pending = loadCommunityCounts().catch(error => {
    if (shared.recommendationCounts?.pending === pending) delete shared.recommendationCounts;
    throw error;
  });
  shared.recommendationCounts = { until: now + CACHE_MS, pending };
  return pending;
}
