import { AttemptStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { dailyProblemDefaultImageUrl } from "@/lib/daily-problem-schedule";
import { selectDailyFlashback } from "@/lib/daily-problem-flashback";
import { parseContentLanguage } from "@/lib/languages";
import { tipImageObjectPosition } from "@/lib/tip-images";

/** An earlier problem of the day, in the reader's language, that they neither solved, liked nor wrote. */
export async function loadDailyProblemFlashback(userId: number, todayDateKey: string, preferredLanguage: string) {
  const language = parseContentLanguage(preferredLanguage);
  const [schedules, attempts, favorites] = await Promise.all([
    prisma.dailyProblemSchedule.findMany({
      where: { dateKey: { lt: todayDateKey } },
      select: {
        dateKey: true,
        imageUrl: true,
        imagePositionX: true,
        imagePositionY: true,
        problem: { select: { translationGroupId: true } }
      }
    }),
    prisma.problemAttempt.findMany({
      where: { userId },
      select: { status: true, problem: { select: { translationGroupId: true } } }
    }),
    prisma.problemFavorite.findMany({
      where: { userId },
      select: { problem: { select: { translationGroupId: true } } }
    })
  ]);
  const scheduledGroups = [...new Set(schedules.map((schedule) => schedule.problem.translationGroupId))];
  if (!scheduledGroups.length) return null;
  const translations = await prisma.problem.findMany({
    where: { translationGroupId: { in: scheduledGroups }, status: "PUBLISHED", listed: true, isExercise: false },
    include: { author: true }
  });
  const excludedGroups = new Set([
    ...attempts.filter((attempt) => attempt.status === AttemptStatus.SOLVED).map((attempt) => attempt.problem.translationGroupId),
    ...favorites.map((favorite) => favorite.problem.translationGroupId),
    ...translations.filter((problem) => problem.authorId === userId).map((problem) => problem.translationGroupId)
  ]);
  const readable = new Map(
    translations
      .filter((problem) => parseContentLanguage(problem.language) === language)
      .map((problem) => [problem.translationGroupId, problem])
  );
  const choice = selectDailyFlashback(
    schedules
      .filter((schedule) => readable.has(schedule.problem.translationGroupId))
      .map((schedule) => ({ ...schedule, translationGroupId: schedule.problem.translationGroupId })),
    {
      todayDateKey,
      seed: `${userId}:${todayDateKey}:flashback`,
      excludedGroups,
      attemptedGroups: new Set(attempts.map((attempt) => attempt.problem.translationGroupId))
    }
  );
  if (!choice) return null;
  const solvers = await prisma.problemAttempt.findMany({
    where: { status: AttemptStatus.SOLVED, problem: { translationGroupId: choice.translationGroupId } },
    distinct: ["userId"],
    orderBy: { updatedAt: "desc" },
    select: { user: true }
  });
  return {
    problem: readable.get(choice.translationGroupId)!,
    dateKey: choice.dateKey,
    imageUrl: choice.imageUrl || dailyProblemDefaultImageUrl(choice.dateKey),
    imagePosition: tipImageObjectPosition(choice.imagePositionX, choice.imagePositionY),
    solvers
  };
}
