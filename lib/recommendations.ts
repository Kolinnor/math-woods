import { FINAL_ONLY_DIFFICULTY, isProblemRecommendationEligible } from "./problem-recommendation-eligibility.ts";

import { RECOMMENDATION_BATCH_SIZE, recommendationVariation } from "./recommendation-rotation.ts";

export const RECOMMENDATION_MODEL_VERSION = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

export type RecommendationMathLevel =
  | "BEGINNER_PRE_UNIVERSITY"
  | "EARLY_UNDERGRAD"
  | "UNDERGRAD"
  | "ADVANCED_UNDERGRAD"
  | "GRADUATE_CONTEST"
  | "RESEARCH";

export type RecommendationAttemptStatus = "STARTED" | "BLOCKED" | "SOLVED" | "REVIEW_LATER";
export type RecommendationQualityStatus = "UNREVIEWED" | "REVIEWED" | "NEEDS_WORK";
export type RecommendationActivityEventType =
  | "SHOWN"
  | "OPENED"
  | "STARTED"
  | "SOLVED"
  | "BLOCKED"
  | "TOO_HARD"
  | "TOO_EASY";

export type RecommendationActivityEvent = {
  eventType: RecommendationActivityEventType;
  translationGroupId?: string | null;
  dateKey: string;
};

export type RecommendationAttempt = {
  translationGroupId: string;
  difficulty: number | null;
  domains: string[];
  status: RecommendationAttemptStatus;
  updatedAt: Date;
};

export type RecommendationFavorite = {
  translationGroupId: string;
  domains: string[];
  createdAt: Date;
};

export type RecommendationReaction = {
  difficulty: number | null;
  domains: string[];
  difficultyReaction: "TOO_HARD" | "TOO_EASY" | "FEELS_RIGHT" | null;
  preferenceReaction: "MORE_LIKE_THIS" | "LESS_LIKE_THIS" | null;
  updatedAt: Date;
};

export type RecommendationDismissal = {
  difficulty: number | null;
  domains: string[];
  reason: "TOO_HARD" | "TOO_EASY" | "LESS_LIKE_THIS" | "ALREADY_KNOWN" | "NOT_INTERESTED_IN_DOMAIN";
  updatedAt: Date;
};

export type RecommendationProfileInput = {
  mathLevel: RecommendationMathLevel | null;
  mathematicalDomains: string[];
  attempts: RecommendationAttempt[];
  favorites: RecommendationFavorite[];
  reactions?: RecommendationReaction[];
  dismissals?: RecommendationDismissal[];
};

export type RecommendationDomainSignal = {
  affinity: number;
  confidence: number;
  evidence: number;
  selectedByUser: boolean;
};

export type RecommendationProfile = {
  modelVersion: number;
  targetDifficulty: number;
  difficultyConfidence: number;
  declaredDifficulty: number;
  evidenceCount: number;
  domains: Record<string, RecommendationDomainSignal>;
};

export type RecommendationCandidate = {
  id: number;
  translationGroupId: string;
  difficulty: number | null;
  isConjecture: boolean;
  domains: string[];
  qualityStatus: RecommendationQualityStatus;
  isExercise: boolean;
  createdAt: Date;
  attemptStatus?: RecommendationAttemptStatus | null;
  attemptUpdatedAt?: Date | null;
  favorite?: boolean;
  exposureCount?: number;
  lastOpenedAt?: Date | null;
  /** Distinct other members who liked the problem. */
  communityLikeCount?: number;
  /** Distinct members who opened or worked on the problem. */
  communityViewCount?: number;
};

export type RecommendationScorePart = {
  code: string;
  label: string;
  points: number;
};

export type ProblemRecommendationScore = {
  score: number;
  confidence: number;
  parts: RecommendationScorePart[];
};

export type RecommendationSelectionReason = "fit" | "confidence" | "explore" | "archive" | "challenge" | "ranked";

export type RecommendationSelectionCandidate = {
  archiveEligible?: boolean;
  problem: {
    id: number;
    difficulty: number | null;
    domains: string[];
  };
  score: number;
  confidence: number;
  attemptStatus?: RecommendationAttemptStatus | null;
};

const DECLARED_DIFFICULTY: Record<RecommendationMathLevel, number> = {
  BEGINNER_PRE_UNIVERSITY: 6,
  EARLY_UNDERGRAD: 18,
  UNDERGRAD: 38,
  ADVANCED_UNDERGRAD: 60,
  GRADUATE_CONTEST: 80,
  RESEARCH: 95
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function dateKeyDayNumber(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });

export type RecommendationDifficultyChange = "easier" | "harder" | "automatic";

export function changeRecommendationDifficulty(offset: number, change: RecommendationDifficultyChange, base: number) {
  if (change === "automatic") return 0;
  const current = clamp(base + offset, 1, 89);
  return clamp(current + (change === "easier" ? -12 : 12), 1, 89) - base;
}

/** Passive reading is not a failure. Only widen the relevant end of the range. */
export function recommendationDifficultyAdjustment(
  baseTargetDifficulty: number,
  events: RecommendationActivityEvent[],
  todayDateKey: string,
  attempts: RecommendationAttempt[] = [],
  offset = 0
) {
  const today = dateKeyDayNumber(todayDateKey);
  const active = new Map(attempts.map(attempt => [attempt.translationGroupId, attempt.status]));
  const difficultDays = new Map<string, number>();
  for (const event of events) {
    if (event.eventType !== "STARTED" && event.eventType !== "TOO_HARD" && event.eventType !== "BLOCKED") continue;
    const age = today - dateKeyDayNumber(event.dateKey);
    if (age < 0 || age >= 21) continue;
    const status = event.translationGroupId ? active.get(event.translationGroupId) : undefined;
    if (status === "SOLVED") continue;
    if (event.eventType === "STARTED" && (age < 3 || status !== "STARTED")) continue;
    const pressure = (event.eventType === "STARTED" ? 3 : 5) * Math.min(1, (21 - age) / 14);
    difficultDays.set(event.dateKey, Math.max(difficultDays.get(event.dateKey) ?? 0, pressure));
  }
  const lower = Math.min(12, Math.round([...difficultDays.values()].reduce((sum, x) => sum + x, 0)));

  // Count distinct recent successes across the whole catalogue, including ordinary searches.
  let strongSolves = 0;
  for (const attempt of attempts) {
    if (attempt.status !== "SOLVED" || attempt.difficulty === null || attempt.difficulty < baseTargetDifficulty + 6) continue;
    const age = today - dateKeyDayNumber(parisDate.format(attempt.updatedAt));
    if (age >= 0 && age < 28) strongSolves += Math.min(1, (28 - age) / 14);
  }
  return difficultyRange(baseTargetDifficulty, offset, lower, strongSolves);
}

function difficultyRange(base: number, offset = 0, lower = 0, strongSolves = 0) {
  const center = clamp(base + offset, 1, 89);
  // Leave room for the fourth target (+6). Apply the preference after this cap so
  // even a reader with an estimate of 89 gets easier problems on the first click.
  const regular = clamp(Math.min(base, FINAL_ONLY_DIFFICULTY - 1 - 6) + offset, 1, FINAL_ONLY_DIFFICULTY - 1);
  const upper = Math.min(12, Math.round(5 * strongSolves));
  const targets = [
    Math.max(1, regular - 13 - lower),
    Math.max(1, regular - 6 - Math.floor(Math.max(0, lower - 3) / 2)),
    regular,
    Math.min(FINAL_ONLY_DIFFICULTY - 1, regular + 6 + Math.round(4 * Math.min(2, Math.max(0, strongSolves - 1)))),
    Math.min(89, center + 13 + upper)
  ];
  return { adjustedTargetDifficulty: center, offset, targets };
}

/** Assign the archive and discovery to suitable places on the same difficulty scale.
 * On a repair, surviving slots are fixed, including their order among ties. */
export function composeProblemRecommendations<T extends RecommendationSelectionCandidate>(
  candidates: T[], requestedLimit: number, center: number,
  domains: RecommendationProfile["domains"], options: {
    seed?: string;
    avoidIds?: Set<number>;
    targets?: number[];
    slots?: readonly ((T & { selectionReason: RecommendationSelectionReason }) | null)[];
  } = {}
): Array<T & { selectionReason: RecommendationSelectionReason }> {
  type Selected = T & { selectionReason: RecommendationSelectionReason };
  const limit = Math.max(0, Math.trunc(requestedLimit));
  const size = Math.min(limit, RECOMMENDATION_BATCH_SIZE);
  const targets = options.targets ?? difficultyRange(center).targets;
  const slots: (Selected | null)[] = Array.from({ length: size }, (_, i) => options.slots?.[i] ?? null);
  // A short batch may expand on reload. Keep its challenge at the end.
  for (let i = 0; i < size - 1; i++) {
    if ((slots[i]?.problem.difficulty ?? 0) < FINAL_ONLY_DIFFICULTY) continue;
    slots[size - 1] ??= slots[i];
    slots[i] = null;
  }
  const used = new Set(slots.flatMap(item => item ? [item.problem.id] : []));
  const pool = candidates.flatMap(candidate => {
    const { id, difficulty } = candidate.problem;
    if (candidate.attemptStatus || difficulty === null || difficulty < 1 || difficulty >= 90 || used.has(id)) return [];
    const reference = difficulty < FINAL_ONLY_DIFFICULTY ? targets[2] : center;
    if (Math.abs(difficulty - reference) > 25) return [];
    const variation = options.seed ? 8 * recommendationVariation(options.seed, id) : 0;
    const rank = candidate.score + variation - (options.avoidIds?.has(id) ? 22 : 0);
    return [{ candidate, difficulty, rank }];
  }).sort((a, b) => b.rank - a.rank || b.candidate.confidence - a.candidate.confidence
    || a.candidate.problem.id - b.candidate.problem.id);

  function pick(indices: number[], reason: RecommendationSelectionReason, eligible: (item: T) => boolean) {
    let best: { index: number; score: number; item: T } | undefined;
    for (const index of indices) {
      if (index >= size || slots[index]) continue;
      const left = slots.slice(0, index).reverse().find(Boolean)?.problem.difficulty ?? 1;
      const right = slots.slice(index + 1).find(Boolean)?.problem.difficulty ?? 89;
      for (const { candidate, difficulty, rank } of pool) {
        if (index !== size - 1 && difficulty >= FINAL_ONLY_DIFFICULTY) continue;
        if (used.has(candidate.problem.id) || !eligible(candidate)) continue;
        const distance = Math.abs(difficulty - targets[index]);
        const score = rank - distance * (index === 2 ? 7 : 4)
          - (difficulty < left || difficulty > right ? 500 : 0);
        if (!best || score > best.score) best = { index, score, item: candidate };
      }
    }
    if (!best) return;
    used.add(best.item.problem.id);
    slots[best.index] = { ...best.item, selectionReason: reason };
  }

  const order = [2, 1, 3, 0, 4];
  if (size === 5 && !slots.some(item => item?.selectionReason === "archive")) {
    pick(order, "archive", candidate => Boolean(candidate.archiveEligible));
  }
  const mainDomains = new Set(pool[0]?.candidate.problem.domains);
  if (size >= 4 && !slots.some(item => item?.selectionReason === "explore")) {
    pick(order, "explore", candidate => Math.abs(candidate.problem.difficulty! - center) <= 15
      && candidate.problem.domains.some(domain => !mainDomains.has(domain) && (domains[domain]?.affinity ?? 0) < 0.35));
  }
  for (const index of order) {
    pick([index], index === 0 ? "confidence" : index === 4 ? "challenge" : "fit", () => true);
  }
  const selected = slots.filter((item): item is Selected => item !== null);
  if (!options.slots) {
    selected.sort((a, b) => a.problem.difficulty! - b.problem.difficulty!);
    for (const item of selected) {
      if (item.selectionReason === "explore" || item.selectionReason === "archive") continue;
      const gap = item.problem.difficulty! - center;
      item.selectionReason = gap <= -9 ? "confidence" : gap >= 9 ? "challenge" : "fit";
    }
  }
  // Never fill a short batch with extra challenges from the diagnostic ranking.
  if (selected.length < RECOMMENDATION_BATCH_SIZE) return selected;
  // Administrators can inspect more candidates after the actual five suggestions.
  for (const { candidate } of pool) {
    if (selected.length >= limit) break;
    if (used.has(candidate.problem.id)) continue;
    used.add(candidate.problem.id);
    selected.push({ ...candidate, selectionReason: "ranked" });
  }
  return selected;
}

export function excludedRecommendationGroupIds(
  solvedGroupIds: Iterable<string>,
  authoredGroupIds: Iterable<string>,
  dismissedGroupIds: Iterable<string> = []
) {
  return [...new Set([...solvedGroupIds, ...authoredGroupIds, ...dismissedGroupIds])];
}

function rounded(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function recencyWeight(date: Date, now: Date, halfLifeDays = 180) {
  const ageDays = Math.max(0, now.getTime() - date.getTime()) / DAY_MS;
  return 0.5 ** (ageDays / halfLifeDays);
}

function declaredDifficulty(mathLevel: RecommendationMathLevel | null) {
  return mathLevel ? DECLARED_DIFFICULTY[mathLevel] : 38;
}

function domainEvidenceForAttempt(status: RecommendationAttemptStatus) {
  if (status === "SOLVED") return 2.5;
  if (status === "STARTED") return 1;
  if (status === "BLOCKED") return 0.8;
  return 0.6;
}

export function buildRecommendationProfile(
  input: RecommendationProfileInput,
  now = new Date()
): RecommendationProfile {
  const declared = declaredDifficulty(input.mathLevel);
  const successes: { level: number; weight: number }[] = [];
  const signals: { difficulty: number; reaction: NonNullable<RecommendationReaction["difficultyReaction"]>; weight: number }[] = [];
  let evidenceCount = 0;

  const domainEvidence = new Map<string, number>();
  const domainNegativeEvidence = new Map<string, number>();
  const selectedDomains = new Set(input.mathematicalDomains);
  for (const domain of selectedDomains) domainEvidence.set(domain, 1.75);

  for (const attempt of input.attempts) {
    const recency = recencyWeight(attempt.updatedAt, now);
    const evidence = domainEvidenceForAttempt(attempt.status) * recency;
    evidenceCount += evidence;
    for (const domain of new Set(attempt.domains)) {
      domainEvidence.set(domain, (domainEvidence.get(domain) ?? 0) + evidence);
    }

    if (attempt.status === "SOLVED" && attempt.difficulty !== null && attempt.difficulty < 90) {
      successes.push({ level: attempt.difficulty + 2, weight: recency });
    }
  }

  for (const favorite of input.favorites) {
    const evidence = 1.25 * recencyWeight(favorite.createdAt, now);
    evidenceCount += evidence;
    for (const domain of new Set(favorite.domains)) {
      domainEvidence.set(domain, (domainEvidence.get(domain) ?? 0) + evidence);
    }
  }

  for (const reaction of input.reactions ?? []) {
    const recency = recencyWeight(reaction.updatedAt, now, 240);
    if (reaction.preferenceReaction) {
      const evidence = (reaction.preferenceReaction === "MORE_LIKE_THIS" ? 2 : -1.5) * recency;
      evidenceCount += Math.abs(evidence);
      for (const domain of new Set(reaction.domains)) {
        domainEvidence.set(domain, Math.max(0, (domainEvidence.get(domain) ?? 0) + evidence));
      }
    }
    if (reaction.difficulty !== null && reaction.difficultyReaction) {
      signals.push({ difficulty: reaction.difficulty, reaction: reaction.difficultyReaction, weight: recency });
      evidenceCount += 2.5 * recency;
    }
  }

  for (const dismissal of input.dismissals ?? []) {
    const recency = recencyWeight(dismissal.updatedAt, now, 240);
    const domainPenalty = dismissal.reason === "NOT_INTERESTED_IN_DOMAIN"
      ? 4
      : dismissal.reason === "LESS_LIKE_THIS"
        ? 1.5
        : 0;
    if (domainPenalty > 0) {
      const evidence = domainPenalty * recency;
      evidenceCount += evidence;
      for (const domain of new Set(dismissal.domains)) {
        if (!domainEvidence.has(domain)) domainEvidence.set(domain, 0);
        domainNegativeEvidence.set(domain, (domainNegativeEvidence.get(domain) ?? 0) + evidence);
      }
    }
    if (
      dismissal.difficulty !== null &&
      (dismissal.reason === "TOO_HARD" || dismissal.reason === "TOO_EASY")
    ) {
      signals.push({ difficulty: dismissal.difficulty, reaction: dismissal.reason, weight: recency });
      evidenceCount += 2.5 * recency;
    }
  }

  const domains = Object.fromEntries(
    [...domainEvidence.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([domain, evidence]) => {
        const selectedByUser = selectedDomains.has(domain);
        const behavioralEvidence = Math.max(0, evidence - (selectedByUser ? 1.75 : 0));
        const negativeEvidence = domainNegativeEvidence.get(domain) ?? 0;
        const positiveAffinity = (selectedByUser ? 0.35 : 0) + (1 - Math.exp(-behavioralEvidence / 4));
        return [
          domain,
          {
            affinity: rounded(clamp(positiveAffinity * Math.exp(-negativeEvidence / 2.5), 0, 1)),
            confidence: rounded(clamp(1 - Math.exp(-(evidence + negativeEvidence) / 5), 0, 0.95)),
            evidence: rounded(evidence - negativeEvidence),
            selectedByUser
          }
        ];
      })
  );

  // Eight recent, distinct successes can gradually replace the declared starting point.
  // Limit a solitary outlier and the influence of a run of easy exercises.
  const baseline = Math.min(declared, 89);
  const strongest = successes.sort((a, b) => b.level * b.weight - a.level * a.weight).slice(0, 8);
  const supported = Math.max(baseline, strongest[1]?.level ?? baseline);
  const progress = strongest.reduce((total, { level, weight }) =>
    total + (Math.min(level, supported + 12) - baseline) * weight / 8, 0);
  const estimate = baseline + Math.max(progress, input.mathLevel ? -6 : -24);
  let feedback = 0;
  for (const { difficulty, reaction, weight } of signals) {
    const gap = difficulty - estimate;
    // A one-sided judgment is not an observation of the user's level.
    const delta = reaction === "TOO_EASY" ? clamp(2 + gap / 8, 0.5, 4)
      : reaction === "TOO_HARD" ? -clamp(2 - gap / 8, 0.5, 4)
      : clamp(gap / 6, -2, 2);
    feedback += delta * weight;
  }
  const observedDifficultyEvidence = strongest.reduce((n, win) => n + 3 * win.weight, 0)
    + signals.reduce((n, signal) => n + 2.5 * signal.weight, 0);
  return {
    modelVersion: RECOMMENDATION_MODEL_VERSION,
    targetDifficulty: Math.round(clamp(estimate + clamp(feedback, -10, 10), 1, 89)),
    difficultyConfidence: rounded(
      clamp((input.mathLevel ? 0.3 : 0.05) + (1 - Math.exp(-observedDifficultyEvidence / 8)) * 0.65, 0.05, 0.95)
    ),
    declaredDifficulty: declared,
    evidenceCount: rounded(evidenceCount),
    domains
  };
}

function scorePart(code: string, label: string, points: number): RecommendationScorePart {
  return { code, label, points: Math.round(points) };
}

export const NEGLECTED_PROBLEM_MIN_AGE_DAYS = 30;

/** Older problems that someone liked but few people opened deserve a second chance. */
export function neglectedProblemParts(
  candidate: Pick<RecommendationCandidate, "createdAt" | "communityLikeCount" | "communityViewCount">,
  now: Date
): RecommendationScorePart[] {
  const views = candidate.communityViewCount ?? 0;
  const likes = candidate.communityLikeCount ?? 0;
  const ageDays = Math.max(0, now.getTime() - candidate.createdAt.getTime()) / DAY_MS;
  if (ageDays < NEGLECTED_PROBLEM_MIN_AGE_DAYS) return [];
  if (likes >= 1) {
    const rarity = 1 / (1 + views / 3);
    const age = Math.min(1, (ageDays - NEGLECTED_PROBLEM_MIN_AGE_DAYS) / 150);
    const points = Math.round(16 * rarity + 4 * age);
    return points > 0 ? [scorePart("neglected_gem", "Liked but rarely seen", points)] : [];
  }
  return views >= 12 ? [scorePart("widely_seen", "Already seen by many members", -Math.min(6, Math.round(views / 6)))] : [];
}

function isPreUniversity(level: RecommendationMathLevel | null) {
  return level === "BEGINNER_PRE_UNIVERSITY" || level === "EARLY_UNDERGRAD";
}

export function scoreProblemRecommendation(
  profile: RecommendationProfile,
  candidate: RecommendationCandidate,
  options: { mathLevel: RecommendationMathLevel | null; now?: Date }
): ProblemRecommendationScore | null {
  if (!isProblemRecommendationEligible(candidate) || candidate.attemptStatus === "SOLVED") return null;

  const now = options.now ?? new Date();
  const parts: RecommendationScorePart[] = [];

  if (candidate.difficulty === null) {
    parts.push(scorePart("difficulty_unknown", "Difficulty is not rated", -2));
  } else {
    const distance = Math.abs(candidate.difficulty - profile.targetDifficulty);
    parts.push(scorePart("difficulty_fit", "Difficulty fit", clamp(34 - distance * 0.72, -14, 34)));
  }

  const domainSignals = candidate.domains
    .map((domain) => ({ domain, signal: profile.domains[domain] }))
    .filter((item): item is { domain: string; signal: RecommendationDomainSignal } => Boolean(item.signal));
  const bestDomain = domainSignals.sort((left, right) => right.signal.affinity - left.signal.affinity)[0];
  if (bestDomain) {
    parts.push(scorePart("domain_relevance", `Relevant domain: ${bestDomain.domain}`, bestDomain.signal.affinity * 18));
  } else {
    parts.push(scorePart("domain_discovery", "Adds domain diversity", 5));
  }

  const qualityPoints =
    candidate.qualityStatus === "REVIEWED" ? 10 : candidate.qualityStatus === "NEEDS_WORK" ? -12 : 2;
  parts.push(scorePart("quality", `Quality status: ${candidate.qualityStatus.toLowerCase()}`, qualityPoints));

  if (candidate.attemptStatus === "STARTED") {
    const ageDays = candidate.attemptUpdatedAt
      ? Math.max(0, now.getTime() - candidate.attemptUpdatedAt.getTime()) / DAY_MS
      : 0;
    const resumePoints = ageDays < 2 ? 15 : ageDays < 5 ? 7 : ageDays < 10 ? -4 : -10;
    parts.push(scorePart("resume", "Continue a started problem", resumePoints));
  } else if (candidate.attemptStatus === "REVIEW_LATER") {
    parts.push(scorePart("review_later", "Saved to revisit", 11));
  } else if (candidate.attemptStatus === "BLOCKED") {
    const ageDays = candidate.attemptUpdatedAt
      ? Math.max(0, now.getTime() - candidate.attemptUpdatedAt.getTime()) / DAY_MS
      : 0;
    parts.push(
      ageDays < 14
        ? scorePart("recently_blocked", "Recently marked as blocked", -9)
        : scorePart("blocked_return", "Ready to revisit after a pause", 2)
    );
  }

  // Dismissals can create rows with zero opens. Undoing one is not a visit.
  if (candidate.exposureCount && candidate.lastOpenedAt) {
    const daysSinceLastOpen = Math.max(0, now.getTime() - candidate.lastOpenedAt.getTime()) / DAY_MS;
    const activeExposureCount = Math.min(6, candidate.exposureCount);
    const recency = 0.5 ** (daysSinceLastOpen / 14);
    const fatiguePoints = -Math.round(Math.max(0, activeExposureCount - 1) * 6 * recency);
    if (fatiguePoints < 0) {
      parts.push(scorePart("exposure_fatigue", "Repeatedly opened without solving", fatiguePoints));
    }
    parts.push(scorePart("already_seen", "Already opened", -Math.round(4 + 8 * 0.5 ** (daysSinceLastOpen / 45))));
  }
  if (candidate.favorite) parts.push(scorePart("favorite", "Already liked", -18));
  if (candidate.qualityStatus === "REVIEWED") parts.push(...neglectedProblemParts(candidate, now));
  if (candidate.isExercise && isPreUniversity(options.mathLevel)) {
    parts.push(scorePart("exercise_fit", "Practice exercise for the selected level", 5));
  }

  const ageDays = Math.max(0, now.getTime() - candidate.createdAt.getTime()) / DAY_MS;
  if (ageDays <= 30) parts.push(scorePart("freshness", "Recently published", 3));

  const score = parts.reduce((total, part) => total + part.points, 0);
  const hasKnownDifficulty = candidate.difficulty !== null ? 1 : 0;
  const domainConfidence = bestDomain?.signal.confidence ?? 0;
  const confidence = clamp(
    0.2 + profile.difficultyConfidence * 0.45 + hasKnownDifficulty * 0.15 + domainConfidence * 0.2,
    0.2,
    0.95
  );

  return { score, confidence: rounded(confidence), parts };
}
