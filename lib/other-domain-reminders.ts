import { NotificationType, Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { contributionTaskRemaining } from "@/lib/contribution-task-items";
import { CONTRIBUTION_TASK_KEYS } from "@/lib/contribution-tasks";
import { dailyContentTaskCopy, dailyContentTaskHref, pickDailyContentTask } from "@/lib/daily-content-task-copy";
import { prisma } from "@/lib/db";
import { OTHER_DOMAIN_SORTING_HREF, otherDomainConceptWhere, otherDomainProblemWhere } from "@/lib/other-domain";

const TRUSTED_ROLES = [Role.MODERATOR, Role.ADMIN, Role.OWNER];

function parisDateKey(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function dayNumber(dateKey: string) {
  return Math.round(Date.parse(`${dateKey}T12:00:00Z`) / 86_400_000);
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function countsText(problems: number, concepts: number) {
  return [problems ? plural(problems, "problem") : "", concepts ? plural(concepts, "concept") : ""].filter(Boolean).join(" and ");
}

/** English copy stored in the notification; French is derived in lib/notification-copy.ts. */
export function otherDomainReminderCopy(problems: number, concepts: number) {
  const total = problems + concepts;
  return {
    title: `${plural(total, "contribution")} classified as “Other”`,
    body: `You have ${countsText(problems, concepts)} classified as “Other”. Choose their domains.`
  };
}

async function usersWithNotificationsEnabled(userIds: number[], type: NotificationType) {
  if (!userIds.length) return new Set<number>();
  const users = await prisma.user.findMany({
    where: { id: { in: userIds }, deletedAt: null, notificationPreferences: { none: { type, enabled: false } } },
    select: { id: true }
  });
  return new Set(users.map((user) => user.id));
}

/**
 * Daily: each contributor with problems or concepts classified as "Other" is asked to sort them,
 * and every trusted user receives one content task of the day (a different one each day, among
 * those with work left), linking to the full list of its pages. A notification stays until it is
 * opened; the next day, the unread previous one is replaced by the new one.
 */
export async function sendDailyContentReminders(now = new Date()) {
  const dateKey = parisDateKey(now);
  const [problemsByAuthor, conceptsByCreator] = await Promise.all([
    prisma.problem.groupBy({ by: ["authorId"], where: otherDomainProblemWhere(), _count: { _all: true } }),
    prisma.concept.groupBy({ by: ["createdById"], where: otherDomainConceptWhere(), _count: { _all: true } })
  ]);

  const perContributor = new Map<number, { problems: number; concepts: number }>();
  for (const row of problemsByAuthor) {
    perContributor.set(row.authorId, { problems: row._count._all, concepts: 0 });
  }
  for (const row of conceptsByCreator) {
    if (row.createdById === null) continue;
    const current = perContributor.get(row.createdById) ?? { problems: 0, concepts: 0 };
    perContributor.set(row.createdById, { ...current, concepts: row._count._all });
  }
  const totalProblems = problemsByAuthor.reduce((sum, row) => sum + row._count._all, 0);
  const totalConcepts = conceptsByCreator.reduce((sum, row) => sum + row._count._all, 0);

  const contributors = await usersWithNotificationsEnabled([...perContributor.keys()], NotificationType.OTHER_DOMAIN_REMINDER);
  const contributorData = [...perContributor].flatMap(([userId, counts]) =>
    contributors.has(userId)
      ? [{
          userId,
          type: NotificationType.OTHER_DOMAIN_REMINDER,
          aggregationKey: `other-domain:${dateKey}`,
          ...otherDomainReminderCopy(counts.problems, counts.concepts),
          href: OTHER_DOMAIN_SORTING_HREF
        }]
      : []
  );

  const remaining = await contributionTaskRemaining();
  const task = pickDailyContentTask(remaining, CONTRIBUTION_TASK_KEYS, dayNumber(dateKey));
  const trusted = task
    ? await prisma.user.findMany({
        where: {
          role: { in: TRUSTED_ROLES },
          deletedAt: null,
          notificationPreferences: { none: { type: NotificationType.DAILY_CONTENT_TASK, enabled: false } }
        },
        select: { id: true }
      })
    : [];
  const reviewData = task
    ? trusted.map((user) => ({
        userId: user.id,
        type: NotificationType.DAILY_CONTENT_TASK,
        aggregationKey: `daily-content-task:${dateKey}`,
        ...dailyContentTaskCopy(task, remaining.get(task) ?? 0, "en"),
        href: dailyContentTaskHref(task)
      }))
    : [];

  const data = [...contributorData, ...reviewData];
  await prisma.notification.updateMany({
    where: {
      type: { in: [NotificationType.OTHER_DOMAIN_REMINDER, NotificationType.DAILY_CONTENT_TASK] },
      readAt: null,
      NOT: { aggregationKey: { in: [`other-domain:${dateKey}`, `daily-content-task:${dateKey}`] } }
    },
    data: { readAt: now }
  });
  if (!data.length) return { contributors: 0, trusted: 0, task, problems: totalProblems, concepts: totalConcepts };
  // The unique (userId, type, aggregationKey) makes a second run on the same day a no-op.
  const result = await prisma.notification.createMany({ data, skipDuplicates: true });
  if (result.count) revalidatePath("/", "layout");
  return { contributors: contributorData.length, trusted: reviewData.length, task, problems: totalProblems, concepts: totalConcepts, created: result.count };
}
