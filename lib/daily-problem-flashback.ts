import { prisma } from "@/lib/db";
import { dailyProblemDefaultImageUrl } from "@/lib/daily-problem-schedule";
import { parseContentLanguage } from "@/lib/languages";
import { tipImageObjectPosition } from "@/lib/tip-images";

type Flashback = {
  id: number;
  translationGroupId: string;
  dateKey: string;
  imageUrl: string | null;
  imagePositionX: number;
  imagePositionY: number;
};

// Rank eligible editions in PostgreSQL. Only the winning card leaves the database.
// All translations share the same history, exclusions and daily tie-breaker.
export async function loadDailyProblemFlashback(userId: number, today: string, preferredLanguage: string) {
  const language = parseContentLanguage(preferredLanguage);
  const [choice] = await prisma.$queryRaw<Flashback[]>`
    SELECT p.id, p."translationGroupId", s."dateKey", s."imageUrl", s."imagePositionX", s."imagePositionY"
    FROM "DailyProblemSchedule" s
    JOIN "Problem" source ON source.id = s."problemId"
    JOIN "Problem" p ON p."translationGroupId" = source."translationGroupId" AND p.language = ${language}
    WHERE s."dateKey" < ${today}
      AND p.status = 'PUBLISHED' AND p.listed AND NOT p."isExercise" AND NOT p."isConjecture"
      AND p."qualityStatus" = 'REVIEWED' AND NOT p."needsReviewAfterEdit"
      AND NOT EXISTS (
        SELECT 1 FROM "Problem" sibling
        LEFT JOIN "ProblemFavorite" f ON f."problemId" = sibling.id AND f."userId" = ${userId}
        LEFT JOIN "ProblemAttempt" a ON a."problemId" = sibling.id AND a."userId" = ${userId}
        WHERE sibling."translationGroupId" = p."translationGroupId"
          AND (sibling."authorId" = ${userId} OR f."userId" IS NOT NULL OR a.status = 'SOLVED')
      )
      AND NOT EXISTS (
        SELECT 1 FROM "ProblemRecommendationExposure" e
        WHERE e."userId" = ${userId} AND e."translationGroupId" = p."translationGroupId"
          AND e."dismissedAt" IS NOT NULL
      )
    ORDER BY EXISTS (
      SELECT 1 FROM "ProblemAttempt" a JOIN "Problem" attempted ON attempted.id = a."problemId"
      WHERE a."userId" = ${userId} AND attempted."translationGroupId" = p."translationGroupId"
    ), hashtext(${`${userId}:${today}:`} || p."translationGroupId"), p.id, s."dateKey" DESC
    LIMIT 1
  `;
  if (!choice) return null;
  const person = { id: true, username: true, displayName: true, avatarUrl: true, avatarBackground: true } as const;
  const [problem, solvers] = await Promise.all([
    prisma.problem.findUnique({
      where: { id: choice.id, language, status: "PUBLISHED", listed: true, qualityStatus: "REVIEWED" },
      select: { slug: true, title: true, domain: true, difficulty: true, language: true, author: { select: person } }
    }),
    prisma.problemAttempt.findMany({
      where: { status: "SOLVED", problem: { translationGroupId: choice.translationGroupId } },
      distinct: ["userId"], orderBy: { updatedAt: "desc" }, select: { user: { select: person } }
    })
  ]);
  if (!problem) return null;
  return {
    problem, solvers,
    imageUrl: choice.imageUrl || dailyProblemDefaultImageUrl(choice.dateKey),
    imagePosition: tipImageObjectPosition(choice.imagePositionX, choice.imagePositionY)
  };
}
