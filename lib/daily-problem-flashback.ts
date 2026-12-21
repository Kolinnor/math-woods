import { recommendationVariation } from "./recommendation-rotation.ts";

export type DailyFlashbackEntry = {
  dateKey: string;
  translationGroupId: string;
};

/**
 * Picks an earlier problem of the day for a reader who already solved today's one.
 * Solved, liked and authored problems are skipped; untouched problems come first.
 * The choice is stable for one reader during one day.
 */
export function selectDailyFlashback<T extends DailyFlashbackEntry>(
  entries: T[],
  options: {
    todayDateKey: string;
    seed: string;
    excludedGroups: ReadonlySet<string>;
    attemptedGroups?: ReadonlySet<string>;
  }
): T | null {
  const byGroup = new Map<string, T>();
  for (const entry of entries) {
    if (entry.dateKey >= options.todayDateKey || options.excludedGroups.has(entry.translationGroupId)) continue;
    const existing = byGroup.get(entry.translationGroupId);
    // Keep the most recent date on which this problem was featured.
    if (!existing || entry.dateKey > existing.dateKey) byGroup.set(entry.translationGroupId, entry);
  }
  const candidates = [...byGroup.values()];
  if (!candidates.length) return null;
  const untouched = candidates.filter((entry) => !options.attemptedGroups?.has(entry.translationGroupId));
  const pool = untouched.length ? untouched : candidates;
  const rank = (entry: T) => recommendationVariation(options.seed, [...entry.translationGroupId]
    .reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 0));
  return pool.reduce((best, entry) => (rank(entry) > rank(best) ? entry : best));
}
