import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { parseContentLanguage } from "@/lib/languages";
import { RECOMMENDABLE_PROBLEM_WHERE } from "@/lib/problem-recommendation-eligibility";
import { selectExactContentTranslation } from "@/lib/translation-routing";
import {
  RECOMMENDATION_MODEL_VERSION,
  type RecommendationSelectionReason,
  buildRecommendationProfile,
  composeProblemRecommendations,
  excludedRecommendationGroupIds,
  recommendationDifficultyAdjustment,
  scoreProblemRecommendation,
  type RecommendationAttempt,
  type RecommendationAttemptStatus,
  type RecommendationFavorite,
  type RecommendationMathLevel
} from "@/lib/recommendations";
import { isArchiveRecommendation, pausedRecommendationGroups, RECOMMENDATION_BATCH_SIZE } from "@/lib/recommendation-rotation";
import { dailyProblemDateKey } from "@/lib/daily-problem-schedule";

const STATUS_PRIORITY: Record<RecommendationAttemptStatus, number> = {
  STARTED: 1,
  REVIEW_LATER: 2,
  BLOCKED: 3,
  SOLVED: 4
};

function problemDomains(problem: { domain: string; domains: Array<{ domain: string }> }) {
  return [...new Set([problem.domain, ...problem.domains.map((item) => item.domain)])];
}

function dedupeAttempts(
  attempts: Array<{
    status: RecommendationAttemptStatus;
    updatedAt: Date;
    problem: {
      translationGroupId: string;
      difficulty: number | null;
      domain: string;
      domains: Array<{ domain: string }>;
    };
  }>
) {
  const byGroup = new Map<string, RecommendationAttempt>();
  for (const attempt of attempts) {
    const candidate: RecommendationAttempt = {
      translationGroupId: attempt.problem.translationGroupId,
      difficulty: attempt.problem.difficulty,
      domains: problemDomains(attempt.problem),
      status: attempt.status,
      updatedAt: attempt.updatedAt
    };
    const existing = byGroup.get(candidate.translationGroupId);
    if (
      !existing ||
      STATUS_PRIORITY[candidate.status] > STATUS_PRIORITY[existing.status] ||
      (STATUS_PRIORITY[candidate.status] === STATUS_PRIORITY[existing.status] && candidate.updatedAt > existing.updatedAt)
    ) {
      byGroup.set(candidate.translationGroupId, candidate);
    }
  }
  return [...byGroup.values()];
}

function dedupeFavorites(
  favorites: Array<{
    createdAt: Date;
    problem: { translationGroupId: string; domain: string; domains: Array<{ domain: string }> };
  }>
) {
  const byGroup = new Map<string, RecommendationFavorite>();
  for (const favorite of favorites) {
    const candidate: RecommendationFavorite = {
      translationGroupId: favorite.problem.translationGroupId,
      domains: problemDomains(favorite.problem),
      createdAt: favorite.createdAt
    };
    const existing = byGroup.get(candidate.translationGroupId);
    if (!existing || candidate.createdAt > existing.createdAt) byGroup.set(candidate.translationGroupId, candidate);
  }
  return [...byGroup.values()];
}

export async function recommendationsForUser(userId: number, requestedLimit = 5, preferredLanguage = "en",
  options: { batchId?: string; refreshKey?: string; preview?: boolean } = {}) {
  const limit = Math.min(50, Math.max(1, Math.trunc(requestedLimit) || 20));
  const recommendationLanguage = parseContentLanguage(preferredLanguage);
  const now = new Date();
  const eventCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      displayName: true,
      mathLevel: true,
      mathematicalDomains: true,
      problems: {
        select: { translationGroupId: true }
      },
      attempts: {
        select: {
          status: true,
          updatedAt: true,
          problem: {
            select: {
              translationGroupId: true,
              difficulty: true,
              domain: true,
              domains: { select: { domain: true } }
            }
          }
        }
      },
      favorites: {
        select: {
          createdAt: true,
          problem: {
            select: {
              translationGroupId: true,
              domain: true,
              domains: { select: { domain: true } }
            }
          }
        }
      },
      problemReactions: {
        select: {
          difficultyReaction: true,
          preferenceReaction: true,
          updatedAt: true,
          problem: {
            select: {
              difficulty: true,
              domain: true,
              domains: { select: { domain: true } }
            }
          }
        }
      },
      recommendationExposures: {
        select: {
          translationGroupId: true,
          exposureCount: true,
          lastOpenedAt: true,
          dismissedAt: true,
          dismissalReason: true,
          updatedAt: true,
          problem: { select: { difficulty: true, domain: true } }
        }
      },
      recommendationEvents: {
        where: { createdAt: { gte: eventCutoff } },
        select: { eventType: true, dateKey: true, translationGroupId: true }
      }
    }
  });
  if (!user) return null;

  const attempts = dedupeAttempts(user.attempts);
  const favorites = dedupeFavorites(user.favorites);
  const attemptByGroup = new Map(attempts.map((attempt) => [attempt.translationGroupId, attempt]));
  const favoriteGroups = new Set(favorites.map((favorite) => favorite.translationGroupId));
  const exposureByGroup = new Map(
    user.recommendationExposures.map((exposure) => [exposure.translationGroupId, exposure])
  );
  const attemptedGroups = attempts.map(attempt => attempt.translationGroupId);
  const excludedGroups = excludedRecommendationGroupIds(
    attemptedGroups,
    user.problems.map((problem) => problem.translationGroupId),
    user.recommendationExposures
      .filter((exposure) => exposure.dismissedAt !== null)
      .map((exposure) => exposure.translationGroupId)
  );
  const profile = buildRecommendationProfile(
    {
      mathLevel: user.mathLevel as RecommendationMathLevel | null,
      mathematicalDomains: user.mathematicalDomains,
      attempts,
      favorites,
      reactions: user.problemReactions.map((reaction) => ({
        difficulty: reaction.problem.difficulty,
        domains: problemDomains(reaction.problem),
        difficultyReaction: reaction.difficultyReaction,
        preferenceReaction: reaction.preferenceReaction,
        updatedAt: reaction.updatedAt
      })),
      dismissals: user.recommendationExposures
        .filter((exposure) => exposure.dismissalReason !== null)
        .map((exposure) => ({
          difficulty: exposure.problem.difficulty,
          domains: [exposure.problem.domain],
          reason: exposure.dismissalReason!,
          updatedAt: exposure.updatedAt
        }))
    },
    now
  );
  const adaptation = recommendationDifficultyAdjustment(
    profile.targetDifficulty,
    user.recommendationEvents,
    dailyProblemDateKey(now)
  );
  const adaptedProfile = {
    ...profile,
    targetDifficulty: adaptation.adjustedTargetDifficulty
  };

  const problems = await prisma.problem.findMany({
    where: {
      status: "PUBLISHED",
      listed: true,
      language: recommendationLanguage,
      authorId: { not: user.id },
      translationGroupId: { notIn: excludedGroups },
      ...RECOMMENDABLE_PROBLEM_WHERE
    },
    select: {
      id: true,
      slug: true,
      title: true,
      bodyHtml: true,
      bodyMarkdown: true,
      language: true,
      translationGroupId: true,
      translatedFromProblemId: true,
      difficulty: true,
      isConjecture: true,
      domain: true,
      domains: { orderBy: { position: "asc" }, select: { domain: true, mscCode: true, spoiler: true } },
      qualityStatus: true,
      isExercise: true,
      createdAt: true,
      author: {
        select: {
          username: true,
          displayName: true,
          avatarUrl: true,
          avatarBackground: true
        }
      }
    }
  });

  const archiveGroups = problems.filter(problem => problem.qualityStatus === "REVIEWED"
    && problem.createdAt.getTime() <= now.getTime() - 60 * 86400000).map(problem => problem.translationGroupId);
  const likes = archiveGroups.length ? await prisma.problemFavorite.findMany({
    where: { problem: { translationGroupId: { in: archiveGroups } }, user: { deletedAt: null } },
    select: { userId: true, problem: { select: { translationGroupId: true, authorId: true } } }
  }) : [];
  const likesByGroup = new Map<string, Set<number>>();
  for (const like of likes) {
    if (like.userId === like.problem.authorId) continue;
    const users = likesByGroup.get(like.problem.translationGroupId) ?? new Set<number>();
    users.add(like.userId); likesByGroup.set(like.problem.translationGroupId, users);
  }
  const candidatesByGroup = new Map<string, typeof problems>();
  for (const problem of problems) {
    candidatesByGroup.set(problem.translationGroupId, [
      ...(candidatesByGroup.get(problem.translationGroupId) ?? []),
      problem
    ]);
  }

  const scoredCandidates = [...candidatesByGroup.values()]
    .map((translations) => {
      const problem = selectExactContentTranslation(
        translations.map((item) => ({
          ...item,
          isSource: item.translatedFromProblemId === null
        })),
        recommendationLanguage
      );
      if (!problem) return null;
      const attempt = attemptByGroup.get(problem.translationGroupId);
      const exposure = exposureByGroup.get(problem.translationGroupId);
      const score = scoreProblemRecommendation(
        adaptedProfile,
        {
          id: problem.id,
          translationGroupId: problem.translationGroupId,
          difficulty: problem.difficulty,
          isConjecture: problem.isConjecture,
          domains: problemDomains(problem),
          qualityStatus: problem.qualityStatus,
          isExercise: problem.isExercise,
          createdAt: problem.createdAt,
          attemptStatus: attempt?.status,
          attemptUpdatedAt: attempt?.updatedAt,
          favorite: favoriteGroups.has(problem.translationGroupId),
          exposureCount: exposure?.exposureCount,
          lastOpenedAt: exposure?.lastOpenedAt
        },
        { mathLevel: user.mathLevel as RecommendationMathLevel | null, now }
      );
      return score ? {
        archiveEligible: isArchiveRecommendation({ ...problem, likeCount: likesByGroup.get(problem.translationGroupId)?.size ?? 0 }, adaptation.adjustedTargetDifficulty, now),
        problem: {
          ...problem,
          domains: problemDomains(problem),
          visibleDomains: problem.domains.length
            ? problem.domains.filter(domain => !domain.spoiler).map(domain => domain.mscCode)
            : [problem.domain]
        },
        attemptStatus: attempt?.status,
        ...score
      } : null;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const dateKey = dailyProblemDateKey(now);
  const paused = pausedRecommendationGroups(user.recommendationEvents, dateKey);
  const freshCandidates = scoredCandidates.filter(candidate => !paused.has(candidate.problem.translationGroupId));
  const scope = { userId, language: recommendationLanguage, dateKey, modelVersion: RECOMMENDATION_MODEL_VERSION };
  const recent = options.preview ? [] : await prisma.recommendationBatch.findMany({
    where: { userId, language: recommendationLanguage }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 3
  });
  const requestedBatchId = typeof options.batchId === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(options.batchId) ? options.batchId : undefined;
  let batch = !options.preview && requestedBatchId ? await prisma.recommendationBatch.findFirst({
    where: { ...scope, id: requestedBatchId }
  }) : null;
  batch ??= recent.find(item => item.dateKey === dateKey && item.modelVersion === RECOMMENDATION_MODEL_VERSION) ?? null;
  const batchSize = options.preview ? limit : RECOMMENDATION_BATCH_SIZE;
  const requestKey = `${userId}:${recommendationLanguage}:${dateKey}:v${RECOMMENDATION_MODEL_VERSION}:${options.refreshKey ?? "daily"}`;
  const composed = () => composeProblemRecommendations(freshCandidates, batchSize,
    adaptation.adjustedTargetDifficulty, profile.domains, {
      seed: requestKey, avoidIds: new Set([...recent.flatMap(item => item.problemIds), ...(batch?.problemIds ?? [])])
    });
  let selected: Array<typeof scoredCandidates[number] & { selectionReason: RecommendationSelectionReason }>;
  if (options.preview) {
    selected = composed();
  } else {
    if (!batch || options.refreshKey) {
      const next = composed();
      // When the pool is exhausted, keep the current selection and explain that there is nothing new.
      const hasNew = !batch || next.some(item => !batch!.problemIds.includes(item.problem.id));
      if (!batch || hasNew) {
        await prisma.recommendationBatch.createMany({
          skipDuplicates: true,
          data: { id: randomUUID(), ...scope, requestKey, problemIds: next.map(item => item.problem.id),
            selectionReasons: next.map(item => item.selectionReason) }
        });
        batch = await prisma.recommendationBatch.findUniqueOrThrow({ where: { requestKey } });
      }
    }
    // Re-check the current candidate set: deleted, unpublished, solved or dismissed problems cannot resurface.
    const byId = new Map(scoredCandidates.map(item => [item.problem.id, item]));
    selected = batch!.problemIds.flatMap((id, index) => {
      const candidate = byId.get(id);
      if (!candidate) return [];
      const reason = batch!.selectionReasons[index] as RecommendationSelectionReason;
      return [{ ...candidate, selectionReason: reason === "archive" && !candidate.archiveEligible ? "ranked" : reason }];
    });
  }
  const recommendations = selected.slice(0, limit).map(({ problem, attemptStatus: _attemptStatus, archiveEligible: _archiveEligible, ...score }) => ({
      problem: {
        id: problem.id,
        slug: problem.slug,
        title: problem.title,
        bodyHtml: problem.bodyHtml,
        bodyMarkdown: problem.bodyMarkdown,
        language: problem.language,
        translationGroupId: problem.translationGroupId,
        difficulty: problem.difficulty,
        domains: problem.domains,
        visibleDomains: problem.visibleDomains,
        qualityStatus: problem.qualityStatus,
        isExercise: problem.isExercise,
        author: problem.author
      },
      ...score
    }));

  return {
    generatedAt: now.toISOString(),
    batchId: batch?.id ?? null,
    dateKey,
    language: recommendationLanguage,
    user: { id: user.id, username: user.username, displayName: user.displayName },
    profile,
    adaptation,
    recommendations
  };
}

export async function recommendationShadowForUser(userId: number, requestedLimit = 20, language = "en") {
  return recommendationsForUser(userId, requestedLimit, language, { preview: true });
}
