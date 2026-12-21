export const UNREVIEWED_REMINDER_COOKIE = "math-woods-unreviewed-reminder";
/** A problem must have waited more than this long without review before its author is reminded. */
export const UNREVIEWED_REMINDER_MIN_AGE_MS = 24 * 60 * 60 * 1000;

function dayNumber(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

/**
 * Picks the problem to mention today, or null when there is none or the reminder was
 * already dismissed today. With several waiting problems, one is shown per day in turn.
 */
export function selectUnreviewedReminder<T extends { id: number; createdAt: Date }>(
  problems: T[],
  options: { now: Date; todayDateKey: string; dismissedOn?: string | null }
): T | null {
  if (options.dismissedOn === options.todayDateKey) return null;
  const waiting = problems
    .filter((problem) => options.now.getTime() - problem.createdAt.getTime() > UNREVIEWED_REMINDER_MIN_AGE_MS)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);
  if (!waiting.length) return null;
  return waiting[dayNumber(options.todayDateKey) % waiting.length];
}
