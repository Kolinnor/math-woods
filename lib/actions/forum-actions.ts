"use server";

import { NotificationType, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { renderMarkdown } from "@/lib/markdown";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { assertRateLimit, isRateLimitError } from "@/lib/rate-limit";
import { acquireTransactionLock } from "@/lib/transaction-lock";
import { notifyNewForumTopic, refreshForumNotifications, requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { canEditForumPost, canModerateForum, FORUM_BODY_LIMIT, FORUM_CATEGORIES, FORUM_TITLE_LIMIT, forumFollowingAfterParticipation, forumId, forumPath, forumSearchText, type ForumCategory } from "@/lib/forum-policy";

export type ForumActionState = { error: string; href?: string; saved?: boolean };
type User = Awaited<ReturnType<typeof requireForumUser>>;
class ForumError extends Error {}
function fail(code: "invalid" | "conflict" | "unavailable" | "forbidden" | "closedHint"): never { throw new ForumError(code); }
function text(data: FormData, name: string, limit: number) {
  const value = data.get(name);
  if (typeof value !== "string" || !value.trim() || value.length > limit) fail("invalid");
  return value.trim();
}
function metadata(data: FormData) {
  const title = text(data, "title", FORUM_TITLE_LIMIT);
  const category = data.get("category") as ForumCategory;
  const language = data.get("language");
  if (!FORUM_CATEGORIES.includes(category) || (language !== "fr" && language !== "en")) fail("invalid");
  return { title, searchTitle: forumSearchText(title), category, language };
}
function submissionKey(data: FormData, userId: number) {
  const token = data.get("submissionKey");
  if (typeof token !== "string" || !/^[a-zA-Z0-9-]{16,100}$/.test(token)) fail("invalid");
  return `${userId}:${token}`;
}
async function mutate(kind: string, callback: (user: User) => Promise<string | void>): Promise<ForumActionState> {
  const user = await requireForumUser();
  const copy = forumCopy[await getInterfaceLocale()];
  let href: string | void;
  try {
    await assertRateLimit(`forum:${kind}:${user.id}`, kind === "create" ? 5 : 30, 60_000);
    href = await callback(user);
  } catch (error) {
    if (error instanceof ForumError) return { error: copy[error.message as "invalid"] };
    if (isRateLimitError(error)) return { error: copy.rateLimit };
    console.error("Forum action failed", kind, error);
    return { error: copy.error };
  }
  revalidatePath("/forum", "layout");
  revalidatePath("/", "layout");
  return { error: "", saved: true, ...(href ? { href } : {}) };
}
async function inTopic<T>(id: number, user: User, callback: (tx: Prisma.TransactionClient, topic: NonNullable<Awaited<ReturnType<typeof prisma.forumTopic.findUnique>>>) => Promise<T>) {
  if (!forumId(id)) fail("unavailable");
  return prisma.$transaction(async tx => {
    await acquireTransactionLock(tx, `forum:topic:${id}`);
    const topic = await tx.forumTopic.findUnique({ where: { id } });
    if (!topic || (topic.hiddenAt && !canModerateForum(user))) fail("unavailable");
    return callback(tx, topic);
  }, { timeout: 15000 });
}

export async function createForumTopicAction(_state: ForumActionState, data: FormData) {
  return mutate("create", async user => {
    const details = metadata(data);
    const bodyMarkdown = text(data, "bodyMarkdown", FORUM_BODY_LIMIT);
    const key = submissionKey(data, user.id);
    const bodyHtml = await renderMarkdown(bodyMarkdown);
    const topicId = await prisma.$transaction(async tx => {
      await acquireTransactionLock(tx, `forum:create:${user.id}`);
      const existing = await tx.forumPost.findUnique({ where: { submissionKey: key } });
      if (existing) return existing.topicId;
      const topic = await tx.forumTopic.create({ data: {
        ...details, authorId: user.id,
        posts: { create: { number: 1, authorId: user.id, bodyMarkdown, bodyHtml, searchText: forumSearchText(bodyMarkdown), submissionKey: key } },
        memberships: { create: { userId: user.id, following: true, lastReadNumber: 1 } }
      } });
      await notifyNewForumTopic(tx, topic, user.id);
      return topic.id;
    });
    return forumPath(topicId);
  });
}

export async function replyForumAction(topicId: number, _state: ForumActionState, data: FormData) {
  return mutate("reply", async user => {
    const bodyMarkdown = text(data, "bodyMarkdown", FORUM_BODY_LIMIT);
    const bodyHtml = await renderMarkdown(bodyMarkdown);
    const key = submissionKey(data, user.id);
    return inTopic(topicId, user, async (tx, topic) => {
      const existing = await tx.forumPost.findUnique({ where: { submissionKey: key } });
      if (existing) {
        if (existing.topicId !== topicId) fail("invalid");
        return forumPath(topicId, existing.number);
      }
      if (topic.closedAt || topic.hiddenAt) fail("closedHint");
      const rawParent = data.get("parentId");
      const parentId = rawParent ? forumId(rawParent) : null;
      if (rawParent && !parentId) fail("invalid");
      if (parentId && !await tx.forumPost.findFirst({ where: { id: parentId, topicId, hiddenAt: null } })) fail("unavailable");
      const number = topic.lastPostNumber + 1;
      await tx.forumPost.create({ data: { topicId, number, parentId, authorId: user.id, bodyMarkdown, bodyHtml, searchText: forumSearchText(bodyMarkdown), submissionKey: key } });
      await tx.forumTopic.update({ where: { id: topicId }, data: { lastPostNumber: number, replyCount: { increment: 1 }, lastActivityAt: new Date() } });
      const prior = await tx.forumMembership.findUnique({ where: { topicId_userId: { topicId, userId: user.id } } });
      await tx.forumMembership.upsert({ where: { topicId_userId: { topicId, userId: user.id } },
        create: { topicId, userId: user.id, following: true }, update: { following: forumFollowingAfterParticipation(prior?.following) } });
      await refreshForumNotifications(tx, topicId, user.id);
      return forumPath(topicId, number);
    });
  });
}

export async function editForumPostAction(topicId: number, postId: number, _state: ForumActionState, data: FormData) {
  return mutate("edit", async user => {
    const bodyMarkdown = text(data, "bodyMarkdown", FORUM_BODY_LIMIT);
    const bodyHtml = await renderMarkdown(bodyMarkdown);
    return inTopic(topicId, user, async (tx, topic) => {
      const post = await tx.forumPost.findFirst({ where: { id: postId, topicId } });
      if (!post || post.hiddenAt) fail("unavailable");
      if (!canEditForumPost(user, post)) fail("forbidden");
      if (topic.closedAt && !canModerateForum(user)) fail("closedHint");
      if (Number(data.get("version")) !== post.version) fail("conflict");
      const details = post.number === 1 ? metadata(data) : null;
      await tx.forumRevision.create({ data: { postId, actorId: user.id, action: "edit", previous: { bodyMarkdown: post.bodyMarkdown, ...(details ? { title: topic.title, category: topic.category, language: topic.language } : {}) } } });
      await tx.forumPost.update({ where: { id: postId }, data: { bodyMarkdown, bodyHtml, searchText: forumSearchText(bodyMarkdown), editedAt: new Date(), version: { increment: 1 } } });
      if (details) await tx.forumTopic.update({ where: { id: topicId }, data: details });
      await refreshForumNotifications(tx, topicId);
      return forumPath(topicId, post.number);
    });
  });
}

export async function followForumAction(topicId: number, _state: ForumActionState, data: FormData) {
  return mutate("follow", user => inTopic(topicId, user, async tx => {
    const following = data.get("following") === "true";
    await tx.forumMembership.upsert({ where: { topicId_userId: { topicId, userId: user.id } }, create: { topicId, userId: user.id, following }, update: { following } });
    if (!following) await tx.notification.updateMany({ where: { userId: user.id, type: NotificationType.FORUM_REPLIED, aggregationKey: `forum:${topicId}`, readAt: null }, data: { readAt: new Date() } });
  }));
}

export async function likeForumAction(topicId: number, postId: number, _state: ForumActionState, data: FormData) {
  return mutate("like", user => inTopic(topicId, user, async tx => {
    if (!await tx.forumPost.findFirst({ where: { id: postId, topicId, hiddenAt: null } })) fail("unavailable");
    if (data.get("liked") === "true") await tx.forumLike.upsert({ where: { postId_userId: { postId, userId: user.id } }, create: { postId, userId: user.id }, update: {} });
    else await tx.forumLike.deleteMany({ where: { postId, userId: user.id } });
  }));
}

export async function reportForumAction(topicId: number, postId: number, _state: ForumActionState, data: FormData) {
  return mutate("report", user => inTopic(topicId, user, async tx => {
    const reason = text(data, "reason", 2000);
    if (!await tx.forumPost.findFirst({ where: { id: postId, topicId, hiddenAt: null } })) fail("unavailable");
    await tx.forumReport.upsert({ where: { postId_userId: { postId, userId: user.id } },
      create: { postId, userId: user.id, reason }, update: { reason, resolvedAt: null } });
  }));
}

export async function moderateForumAction(topicId: number, _state: ForumActionState, data: FormData) {
  return mutate("moderate", user => inTopic(topicId, user, async (tx, topic) => {
    if (!canModerateForum(user)) fail("forbidden");
    const operation = data.get("operation");
    const first = await tx.forumPost.findUniqueOrThrow({ where: { topicId_number: { topicId, number: 1 } } });
    let post = first;
    if (operation === "hide-post" || operation === "restore-post") {
      const postId = forumId(data.get("postId"));
      const found = postId && await tx.forumPost.findFirst({ where: { id: postId, topicId } });
      if (!found || found.number === 1) fail("invalid");
      post = found;
      const hiddenAt = operation === "hide-post" ? new Date() : null;
      await tx.forumPost.update({ where: { id: post.id }, data: { hiddenAt, version: { increment: 1 } } });
      const replyCount = await tx.forumPost.count({ where: { topicId, hiddenAt: null, number: { gt: 1 } } });
      await tx.forumTopic.update({ where: { id: topicId }, data: { replyCount } });
    } else if (operation === "close" || operation === "reopen") {
      await tx.forumTopic.update({ where: { id: topicId }, data: { closedAt: operation === "close" ? new Date() : null } });
    } else if (operation === "hide-topic" || operation === "restore-topic") {
      await tx.forumTopic.update({ where: { id: topicId }, data: { hiddenAt: operation === "hide-topic" ? new Date() : null } });
    } else if (operation === "resolve") {
      const reportId = forumId(data.get("reportId"));
      if (!reportId) fail("invalid");
      await tx.forumReport.updateMany({ where: { id: reportId, post: { topicId } }, data: { resolvedAt: new Date() } });
    } else fail("invalid");
    await tx.forumRevision.create({ data: { postId: post.id, actorId: user.id, action: operation, previous: { hiddenAt: post.hiddenAt?.toISOString() ?? null, topicHiddenAt: topic.hiddenAt?.toISOString() ?? null, closedAt: topic.closedAt?.toISOString() ?? null } } });
    await refreshForumNotifications(tx, topicId);
  }));
}

export async function markForumReadAction(topicId: number, number: number) {
  const user = await requireForumUser();
  if (!forumId(number)) return;
  await inTopic(topicId, user, async (tx, topic) => {
    if (number > topic.lastPostNumber) return;
    await tx.notification.updateMany({
      where: { userId: user.id, type: NotificationType.FORUM_TOPIC_CREATED, aggregationKey: `forum:${topicId}`, readAt: null },
      data: { readAt: new Date() }
    });
    const where = { topicId_userId: { topicId, userId: user.id } };
    const member = await tx.forumMembership.findUnique({ where });
    if (member && member.lastReadNumber >= number) return;
    await tx.forumMembership.upsert({ where, create: { topicId, userId: user.id, lastReadNumber: number }, update: { lastReadNumber: number } });
    await refreshForumNotifications(tx, topicId);
  });
}
