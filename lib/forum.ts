import { NotificationType, Prisma, Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canAccessForum, FORUM_PAGE_SIZE, forumPath, forumSearchText } from "./forum-policy";

export const forumUserSelect = { id: true, username: true, profileSlug: true, displayName: true, avatarUrl: true, avatarBackground: true } as const;

export async function requireForumUser() {
  const user = await requireUser();
  if (!canAccessForum(user)) notFound();
  return user;
}

export async function findForumTopics(userId: number, options: { query: string; category: string; language: string; view: string; page: number; hidden: boolean }) {
  const where: Prisma.Sql[] = [options.hidden ? Prisma.sql`t."hiddenAt" IS NOT NULL` : Prisma.sql`t."hiddenAt" IS NULL`];
  if (options.category) where.push(Prisma.sql`t.category::text = ${options.category}`);
  if (options.language) where.push(Prisma.sql`t.language = ${options.language}`);
  if (options.view === "followed") where.push(Prisma.sql`m.following = true`);
  if (options.view === "unanswered") where.push(Prisma.sql`t."replyCount" = 0`);
  if (options.view === "unread") where.push(Prisma.sql`EXISTS (SELECT 1 FROM "ForumPost" p WHERE p."topicId"=t.id AND p."hiddenAt" IS NULL AND p.number > COALESCE(m."lastReadNumber",0))`);
  for (const word of forumSearchText(options.query).trim().split(/\s+/).filter(Boolean).slice(0, 10)) {
    where.push(Prisma.sql`(position(${word} in t."searchTitle") > 0 OR EXISTS (SELECT 1 FROM "ForumPost" p WHERE p."topicId"=t.id AND p."hiddenAt" IS NULL AND position(${word} in p."searchText") > 0))`);
  }
  const ids = await prisma.$queryRaw<{ id: number }[]>(Prisma.sql`
    SELECT t.id FROM "ForumTopic" t LEFT JOIN "ForumMembership" m ON m."topicId"=t.id AND m."userId"=${userId}
    WHERE ${Prisma.join(where, " AND ")} ORDER BY t."lastActivityAt" DESC, t.id DESC
    LIMIT ${FORUM_PAGE_SIZE + 1} OFFSET ${(options.page - 1) * FORUM_PAGE_SIZE}`);
  const topics = await prisma.forumTopic.findMany({
    where: { id: { in: ids.slice(0, FORUM_PAGE_SIZE).map(item => item.id) }, hiddenAt: options.hidden ? { not: null } : null },
    include: { author: { select: forumUserSelect }, memberships: { where: { userId }, select: { lastReadNumber: true } },
      posts: { where: { hiddenAt: null }, orderBy: { number: "desc" }, take: 1, select: { number: true } } },
    orderBy: [{ lastActivityAt: "desc" }, { id: "desc" }]
  });
  return { topics, hasNext: ids.length > FORUM_PAGE_SIZE };
}

// Called under the topic's transaction lock, also used by follow/read/moderation actions.
export async function refreshForumNotifications(tx: Prisma.TransactionClient, topicId: number, actorId?: number) {
  const topic = await tx.forumTopic.findUniqueOrThrow({ where: { id: topicId } });
  const aggregationKey = `forum:${topicId}`;
  if (topic.hiddenAt) {
    await tx.notification.deleteMany({ where: { type: NotificationType.FORUM_REPLIED, aggregationKey } });
    return;
  }
  const followers = await tx.forumMembership.findMany({
    where: { topicId, following: true, user: { deletedAt: null, role: { in: [Role.MODERATOR, Role.ADMIN, Role.OWNER] } } },
    include: { user: { select: { notificationPreferences: { where: { type: NotificationType.FORUM_REPLIED }, select: { enabled: true } } } } }
  });
  for (const follower of followers) {
    const count = await tx.forumPost.count({ where: { topicId, hiddenAt: null, number: { gt: Math.max(1, follower.lastReadNumber) }, authorId: { not: follower.userId } } });
    const key = { userId: follower.userId, type: NotificationType.FORUM_REPLIED, aggregationKey };
    if (!count || follower.user.notificationPreferences[0]?.enabled === false) {
      await tx.notification.updateMany({ where: { ...key, readAt: null }, data: { readAt: new Date() } });
      continue;
    }
    // Reading/moderating can update a pending item, but cannot resurrect a cleared notification.
    const existing = await tx.notification.findUnique({ where: { userId_type_aggregationKey: key } });
    if (actorId === undefined || actorId === follower.userId) {
      if (existing && !existing.readAt) await tx.notification.update({ where: { id: existing.id }, data: { title: String(count), body: topic.title } });
      continue;
    }
    const data = { title: String(count), body: topic.title, href: forumPath(topicId), actorId, readAt: null, dismissedFromMenuAt: null, createdAt: new Date() };
    await tx.notification.upsert({ where: { userId_type_aggregationKey: key }, create: { ...key, ...data }, update: data });
  }
}
