import { addDaysToDateKey } from "./daily-problem-schedule.ts";

export const RECOMMENDATION_BATCH_SIZE = 5;
export const RECOMMENDATION_ARCHIVE_AGE_DAYS = 60;
export const RECOMMENDATION_SHOWN_DAYS_BEFORE_PAUSE = 3;
export const RECOMMENDATION_PAUSE_DAYS = 7;
/** A saved selection is kept for this long, so reloading the page often shows something new. */
export const RECOMMENDATION_ROTATION_HOURS = 2;

export function recommendationRotationWindow(now: Date) {
  const length = RECOMMENDATION_ROTATION_HOURS * 60 * 60 * 1000;
  const index = Math.floor(now.getTime() / length);
  return { index, start: new Date(index * length) };
}

export function recommendationVariation(seed: string, id: number) {
  let hash = 2166136261;
  for (const char of `${seed}:${id}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

export function isArchiveRecommendation(problem: {
  createdAt: Date; qualityStatus: string; difficulty: number | null; likeCount: number;
}, target: number, now: Date) {
  return problem.qualityStatus === "REVIEWED" && problem.likeCount >= 1
    && problem.createdAt.getTime() <= now.getTime() - RECOMMENDATION_ARCHIVE_AGE_DAYS * 86400000
    && problem.difficulty !== null && Math.abs(problem.difficulty - target) <= 15;
}

/** Impressions never change the difficulty profile. Opens reset an ignored-display streak. */
export function pausedRecommendationGroups(events: Array<{
  translationGroupId?: string | null; eventType: string; dateKey: string;
}>, today: string) {
  const groups = new Map<string, Map<string, Set<string>>>();
  for (const event of events) {
    if (!event.translationGroupId || event.dateKey > today || !["SHOWN", "OPENED"].includes(event.eventType)) continue;
    const days = groups.get(event.translationGroupId) ?? new Map<string, Set<string>>();
    const types = days.get(event.dateKey) ?? new Set<string>();
    types.add(event.eventType); days.set(event.dateKey, types); groups.set(event.translationGroupId, days);
  }
  const paused = new Set<string>();
  for (const [group, days] of groups) {
    let count = 0, until = "";
    for (const [date, types] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
      if (types.has("OPENED")) { count = 0; until = ""; continue; }
      if (until && date < until) continue;
      if (++count === RECOMMENDATION_SHOWN_DAYS_BEFORE_PAUSE) {
        until = addDaysToDateKey(date, RECOMMENDATION_PAUSE_DAYS); count = 0;
      }
    }
    if (until > today) paused.add(group);
  }
  return paused;
}
