import { NotificationType, type PrismaClient } from "@prisma/client";
import { acquireTransactionLock } from "./transaction-lock";
import { dailyProblemDateKey } from "./daily-problem-schedule";

/** Likes and their notification commit together; translations share one lock. */
export async function toggleProblemFavoriteWithNotification(db: PrismaClient, userId: number, problemId: number, now = new Date()) {
  return db.$transaction(async tx => {
    const problem = await tx.problem.findUnique({
      where: { id: problemId },
      select: { authorId: true, translationGroupId: true, title: true, slug: true, status: true, listed: true }
    });
    if (!problem || problem.authorId === userId) return [];
    await acquireTransactionLock(tx, "problem-favorites:" + problem.translationGroupId);
    const translations = await tx.problem.findMany({
      where: { translationGroupId: problem.translationGroupId }, select: { id: true, slug: true }
    });
    const problemIds = translations.map(item => item.id);
    const where = { userId, problemId: { in: problemIds } };
    if (await tx.problemFavorite.findFirst({ where, select: { problemId: true } })) {
      await tx.problemFavorite.deleteMany({ where });
      // Notifications describe past reactions, not the current total of favorites.
      // Retain today's actor receipt so toggling cannot repeatedly notify the author.
      return translations;
    }
    await tx.problemFavorite.createMany({ data: problemIds.map(id => ({ userId, problemId: id })), skipDuplicates: true });
    if (problem.status !== "PUBLISHED" || !problem.listed) return translations;
    const type = NotificationType.PROBLEM_LIKED;
    const preference = await tx.notificationPreference.findUnique({
      where: { userId_type: { userId: problem.authorId, type } }, select: { enabled: true }
    });
    if (preference?.enabled === false) return translations;
    const aggregationKey = "problem-likes:" + problem.translationGroupId + ":" + dailyProblemDateKey(now);
    const key = { userId: problem.authorId, type, aggregationKey };
    const existing = await tx.notification.findUnique({ where: { userId_type_aggregationKey: key } });
    if (existing?.reactionActorIds.includes(userId)) return translations;
    const reactionActorIds = [...(existing?.reactionActorIds ?? []), userId];
    const data = {
      actorId: userId, reactionActorIds, title: String(reactionActorIds.length), body: problem.title,
      href: "/problems/" + problem.slug, readAt: null, dismissedFromMenuAt: null, createdAt: now
    };
    await tx.notification.upsert({ where: { userId_type_aggregationKey: key }, create: { ...key, ...data }, update: data });
    return translations;
  });
}
