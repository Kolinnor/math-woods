import { NotificationType, Prisma, type PrismaClient, Role } from "@prisma/client";
import { dailyProblemDateKey } from "./daily-problem-schedule.ts";
import { contributionTaskKeys, contributionTaskProgress } from "./contribution-task-items.ts";
import { CONTRIBUTION_TASK_KEYS, contributionTaskListHref, parseContributionTaskKey, type ContributionTaskKey } from "./contribution-tasks.ts";

const type = NotificationType.DAILY_CONTENT_TASK;
const roles = [Role.MODERATOR, Role.ADMIN, Role.OWNER];

async function nextTask(tx: Prisma.TransactionClient) {
  const previous = await tx.dailyContentTask.findFirst({ orderBy: { dateKey: "desc" }, select: { task: true } });
  const last = parseContributionTaskKey(previous?.task);
  const keys = CONTRIBUTION_TASK_KEYS;
  const start = last ? keys.indexOf(last) + 1 : 0;
  for (let i = 0; i < keys.length; i++) {
    const task = keys[(start + i) % keys.length];
    const initialItems = await contributionTaskKeys(tx, task);
    if (initialItems.length) return { task, initialItems };
  }
  return null;
}

export async function sendDailyContentTask(db: PrismaClient, now = new Date()) {
  const dateKey = dailyProblemDateKey(now);
  return db.$transaction(async tx => {
    if (await tx.dailyContentTask.findUnique({ where: { dateKey }, select: { dateKey: true } })) return 0;
    const selection = await nextTask(tx);
    if (!selection) return 0;
    // Claim the day and notify in one transaction. Clearing the inbox cannot undo this claim.
    const claimed = await tx.dailyContentTask.createMany({
      data: [{ dateKey, ...selection, createdAt: now }], skipDuplicates: true
    });
    if (!claimed.count) return 0;
    const { task } = selection;
    await tx.dailyContentTask.updateMany({
      where: { dateKey: { lt: dateKey }, initialItems: { isEmpty: false } }, data: { initialItems: [] }
    });
    await tx.notification.updateMany({ where: { type, readAt: null }, data: { readAt: now } });
    const recipients = await tx.user.findMany({
      where: { role: { in: roles }, deletedAt: null, notificationPreferences: { none: { type, enabled: false } } },
      select: { id: true }
    });
    const result = await tx.notification.createMany({
      data: recipients.map(({ id }) => ({
        userId: id, type, aggregationKey: `daily-content:${dateKey}`,
        title: task, body: String(selection.initialItems.length), href: contributionTaskListHref(task), createdAt: now
      })),
      skipDuplicates: true
    });
    return result.count;
  });
}

// Translation tasks count groups, the others count individual pages. New pages
// added during the day must not reduce the community's progress.
export async function dailyContentProgress(db: Prisma.TransactionClient, now = new Date()) {
  const day = await db.dailyContentTask.findFirst({
    where: { createdAt: { gte: new Date(now.getTime() - 26 * 3600_000), lte: now } },
    orderBy: { dateKey: "desc" },
    select: { dateKey: true, task: true }
  });
  const task = parseContributionTaskKey(day?.task);
  return day && task ? contributionTaskProgress(db, day.dateKey, task) : null;
}

export async function muteDailyContentTask(db: PrismaClient, userId: number) {
  await db.$transaction([
    db.notificationPreference.upsert({
      where: { userId_type: { userId, type } },
      create: { userId, type, enabled: false }, update: { enabled: false }
    }),
    db.notification.updateMany({ where: { userId, type, readAt: null }, data: { readAt: new Date() } })
  ]);
}
