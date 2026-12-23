import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parseContentLanguage } from "@/lib/languages";
import { FINAL_ONLY_DIFFICULTY, RECOMMENDABLE_PROBLEM_WHERE } from "@/lib/problem-recommendation-eligibility";
import { recommendationCommunityCounts } from "@/lib/recommendation-community";
import {
  RECOMMENDATION_MODEL_VERSION,
  type RecommendationSelectionReason,
  buildRecommendationProfile,
  composeProblemRecommendations,
  excludedRecommendationGroupIds,
  changeRecommendationDifficulty,
  type RecommendationDifficultyChange,
  recommendationDifficultyAdjustment,
  scoreProblemRecommendation,
  type RecommendationAttempt,
  type RecommendationAttemptStatus,
  type RecommendationFavorite,
  type RecommendationMathLevel
} from "@/lib/recommendations";
import {
  activeRecommendationBatchFilter, isArchiveRecommendation, pausedRecommendationGroups,
  recommendationBatchExpiry, RECOMMENDATION_BATCH_SIZE
} from "@/lib/recommendation-rotation";
import { dailyProblemDateKey } from "@/lib/daily-problem-schedule";

const rankingFields = {
  id: true, translationGroupId: true, difficulty: true, isConjecture: true,
  domain: true, qualityStatus: true, isExercise: true, createdAt: true,
  domains: { orderBy: { position: "asc" }, select: { domain: true, mscCode: true, spoiler: true } }
} satisfies Prisma.ProblemSelect;

const displayFields = {
  id: true, title: true, slug: true, language: true, bodyHtml: true, bodyMarkdown: true,
  author: { select: { username: true, displayName: true, avatarUrl: true, avatarBackground: true } }
} satisfies Prisma.ProblemSelect;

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
    solvedAt: Date | null;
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
      updatedAt: attempt.solvedAt ?? attempt.updatedAt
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
  options: { batchId?: string; refreshKey?: string; preview?: boolean; change?: RecommendationDifficultyChange } = {}) {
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
      recommendationDifficultyOffset: true,
      recommendationPreferenceVersion: true,
      mathematicalDomains: true,
      problems: {
        select: { translationGroupId: true }
      },
      attempts: {
        select: {
          status: true,
          solvedAt: true,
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
  const authored = new Set(user.problems.map(item => item.translationGroupId));
  const learningAttempts = attempts.filter(item => !authored.has(item.translationGroupId));
  const profile = buildRecommendationProfile(
    {
      mathLevel: user.mathLevel as RecommendationMathLevel | null,
      mathematicalDomains: user.mathematicalDomains,
      attempts: learningAttempts,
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
  const dateKey = dailyProblemDateKey(now);
  const scope = {
    userId, language: recommendationLanguage, modelVersion: RECOMMENDATION_MODEL_VERSION,
    preferenceVersion: user.recommendationPreferenceVersion
  };
  const recent = options.preview ? [] : await prisma.recommendationBatch.findMany({
    where: { userId, language: recommendationLanguage }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 3
  });
  const requestedBatchId = typeof options.batchId === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(options.batchId) ? options.batchId : undefined;
  const active = recent.filter(item => item.modelVersion === scope.modelVersion
    && item.preferenceVersion === scope.preferenceVersion && recommendationBatchExpiry(item.createdAt) > now.getTime());
  const requested = !options.preview && requestedBatchId
    ? active.find(item => item.id === requestedBatchId) ?? await prisma.recommendationBatch.findFirst({
        where: { ...scope, id: requestedBatchId, ...activeRecommendationBatchFilter(now) }
      })
    : null;
  let batch = requested ?? active[0] ?? null;
  // A stale tab or retried action cannot apply the same preference step twice.
  const change = requested && options.refreshKey ? options.change : undefined;
  const refresh = Boolean(options.refreshKey && (!requestedBatchId || requested) && (!options.change || change));
  const offset = change
    ? changeRecommendationDifficulty(user.recommendationDifficultyOffset, change, profile.targetDifficulty)
    : user.recommendationDifficultyOffset;
  if (change) scope.preferenceVersion++;
  const adaptation = recommendationDifficultyAdjustment(
    profile.targetDifficulty, user.recommendationEvents, dateKey, learningAttempts, offset
  );
  const adaptedProfile = {
    ...profile,
    targetDifficulty: adaptation.adjustedTargetDifficulty
  };

  // The unique (translationGroupId, language) constraint gives one row per problem.
  const eligible = {
    status: "PUBLISHED", listed: true, language: recommendationLanguage,
    authorId: { not: user.id }, translationGroupId: { notIn: excludedGroups },
    ...RECOMMENDABLE_PROBLEM_WHERE
  } satisfies Prisma.ProblemWhereInput;
  // Recheck the five slots first. A valid selection needs neither a catalogue scan
  // nor community statistics. A gap still goes through the usual refill logic.
  const savedRows = !refresh && batch?.problemIds.length === RECOMMENDATION_BATCH_SIZE
    ? await prisma.problem.findMany({
        where: { ...eligible, id: { in: batch.problemIds } }, select: { ...rankingFields, ...displayFields }
      })
    : [];
  // A difficulty edit may turn an earlier suggestion into a final-only problem.
  const complete = savedRows.length === RECOMMENDATION_BATCH_SIZE && savedRows.every(row =>
    (row.difficulty ?? 0) < FINAL_ONLY_DIFFICULTY || row.id === batch?.problemIds.at(-1));
  const [problems, community] = complete ? [savedRows, null] as const : await Promise.all([
    prisma.problem.findMany({ where: eligible, select: rankingFields }),
    recommendationCommunityCounts()
  ]);
  const scoredCandidates = problems
    .map((problem) => {
      const counts = community?.get(problem.translationGroupId);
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
          lastOpenedAt: exposure?.lastOpenedAt,
          communityLikeCount: counts?.likes ?? 0,
          communityViewCount: counts?.viewers ?? 0
        },
        { mathLevel: user.mathLevel as RecommendationMathLevel | null, now }
      );
      return score ? {
        archiveEligible: isArchiveRecommendation({ ...problem, likeCount: counts?.likes ?? 0 }, adaptation.adjustedTargetDifficulty, now),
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

  const paused = pausedRecommendationGroups(user.recommendationEvents, dateKey);
  const freshCandidates = scoredCandidates.filter(candidate => !paused.has(candidate.problem.translationGroupId));
  const batchSize = options.preview ? limit : RECOMMENDATION_BATCH_SIZE;
  // Two tabs renewing the same expired batch must agree, even across midnight.
  const renewal = refresh && batch ? `manual:${options.refreshKey}` : `after:${recent[0]?.id ?? "first"}`;
  const requestKey = `${userId}:${recommendationLanguage}:v${scope.modelVersion}:p${scope.preferenceVersion}:${renewal}`;
  const avoidIds = new Set([...recent.flatMap(item => item.problemIds), ...(batch?.problemIds ?? [])]);
  const composed = () => composeProblemRecommendations(freshCandidates, batchSize,
    adaptation.adjustedTargetDifficulty, profile.domains, { seed: requestKey, avoidIds, targets: adaptation.targets });
  let selected: Array<typeof scoredCandidates[number] & { selectionReason: RecommendationSelectionReason }>;
  if (options.preview) {
    selected = composed();
  } else {
    if (!batch || refresh) {
      const next = composed();
      const hasNew = !batch || next.some(item => !batch!.problemIds.includes(item.problem.id));
      const data = {
        id: randomUUID(), ...scope, dateKey, requestKey,
        problemIds: next.map(item => item.problem.id), selectionReasons: next.map(item => item.selectionReason)
      };
      if (change) {
        // Either the account preference and its first selection both change, or neither does.
        batch = await prisma.$transaction(async tx => {
          const updated = await tx.user.updateMany({
            where: { id: userId, recommendationPreferenceVersion: user.recommendationPreferenceVersion },
            data: {
              recommendationDifficultyOffset: offset,
              recommendationPreferenceVersion: scope.preferenceVersion
            }
          });
          if (!updated.count) {
            // A simultaneous retry with the same request key already committed its batch.
            return tx.recommendationBatch.findUniqueOrThrow({ where: { requestKey } });
          }
          return tx.recommendationBatch.create({ data });
        });
      } else if (!batch || hasNew) {
        await prisma.recommendationBatch.createMany({ skipDuplicates: true, data });
        batch = await prisma.recommendationBatch.findUniqueOrThrow({ where: { requestKey } });
      }
    }
    // A saved batch keeps its identity and its surviving slots, even on a history navigation.
    const byId = new Map(scoredCandidates.map(item => [item.problem.id, item]));
    const restore = (saved: NonNullable<typeof batch>) => saved.problemIds.map((id, index) => {
      const candidate = byId.get(id);
      if (!candidate || ((candidate.problem.difficulty ?? 0) >= FINAL_ONLY_DIFFICULTY
        && index !== saved.problemIds.length - 1)) return null;
      const reason = saved.selectionReasons[index] as RecommendationSelectionReason;
      const selectionReason = !complete && reason === "archive" && !candidate.archiveEligible ? "ranked" : reason;
      return { ...candidate, selectionReason };
    });
    const saved = batch!;
    const slots = restore(saved);
    selected = slots.filter(item => item !== null);
    if (selected.length < batchSize) {
      // Only new suggestions are subject to the temporary pause. Never rotate the other four.
      const remaining = freshCandidates.filter(item => !saved.problemIds.includes(item.problem.id));
      const repaired = composeProblemRecommendations(remaining, batchSize,
        adaptation.adjustedTargetDifficulty, profile.domains,
        { seed: saved.requestKey, avoidIds, targets: adaptation.targets, slots });
      if (repaired.length > selected.length) {
        selected = repaired;
        // Both home and the reader may fill the same gap. Keep the winning selection for impressions.
        const { count } = await prisma.recommendationBatch.updateMany({
          where: { ...scope, id: saved.id, problemIds: { equals: saved.problemIds } },
          data: { problemIds: selected.map(item => item.problem.id),
            selectionReasons: selected.map(item => item.selectionReason) }
        });
        if (!count) {
          const winner = await prisma.recommendationBatch.findFirstOrThrow({ where: { ...scope, id: saved.id } });
          selected = restore(winner).filter(item => item !== null);
        }
      }
    }
  }
  const chosen = selected.slice(0, limit);
  const details = complete ? savedRows : await prisma.problem.findMany({
    where: { ...eligible, id: { in: chosen.map(item => item.problem.id) } }, select: displayFields
  });
  const byId = new Map(details.map(row => [row.id, row]));
  const recommendations = chosen.flatMap(({ problem, attemptStatus: _attemptStatus, archiveEligible: _archiveEligible, ...score }) => {
    const detail = byId.get(problem.id);
    if (!detail) return [];
    return [{
      problem: {
        id: detail.id,
        slug: detail.slug,
        title: detail.title,
        bodyHtml: detail.bodyHtml,
        bodyMarkdown: detail.bodyMarkdown,
        language: detail.language,
        author: detail.author,
        translationGroupId: problem.translationGroupId,
        difficulty: problem.difficulty,
        domains: problem.domains,
        visibleDomains: problem.visibleDomains,
        qualityStatus: problem.qualityStatus,
        isExercise: problem.isExercise
      },
      ...score
    }];
  });

  return {
    generatedAt: now.toISOString(),
    batchId: batch?.id ?? null,
    expiresAt: batch ? recommendationBatchExpiry(batch.createdAt) : null,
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
