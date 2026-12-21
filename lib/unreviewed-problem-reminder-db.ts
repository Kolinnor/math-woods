import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { dailyProblemDateKey } from "@/lib/daily-problem-schedule";
import { selectUnreviewedReminder, UNREVIEWED_REMINDER_COOKIE } from "@/lib/unreviewed-problem-reminder";

/** The author's published problem that has waited longest for a review, rotating daily. */
export async function loadUnreviewedProblemReminder(userId: number, now = new Date()) {
  const problems = await prisma.problem.findMany({
    where: { authorId: userId, status: "PUBLISHED", qualityStatus: "UNREVIEWED" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    distinct: ["translationGroupId"],
    select: { id: true, slug: true, title: true, createdAt: true }
  });
  return selectUnreviewedReminder(problems, {
    now,
    todayDateKey: dailyProblemDateKey(now),
    dismissedOn: (await cookies()).get(UNREVIEWED_REMINDER_COOKIE)?.value
  });
}
