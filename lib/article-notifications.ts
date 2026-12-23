import type { ExplorationArticle, Prisma } from "@prisma/client";
import { articleEventTypes, type ArticleEvent } from "./article-notification-copy.ts";
import { articleAudience, articleUrl } from "./articles.ts";
import { ARTICLE_NOTIFICATION_TYPES } from "./notification-policy.ts";

type Tx = Prisma.TransactionClient;
type Article = Pick<ExplorationArticle, "id" | "slug" | "language" | "title" | "authorId">;
export const articleNoticeFields = { id: true, slug: true, language: true, title: true, authorId: true } as const;

function prefix(id: number) {
  return "article:" + id + ":";
}

export async function clearArticleNotices(tx: Tx, id: number, event?: ArticleEvent, users?: number[]) {
  if (users && !users.length) return;
  await tx.notification.deleteMany({ where: {
    type: { in: ARTICLE_NOTIFICATION_TYPES },
    aggregationKey: event ? prefix(id) + event : { startsWith: prefix(id) },
    ...(users && { userId: { in: users } })
  } });
}

// Check both access and the individual preference in the recipient query.
// A saved article is private and is never treated as a subscription.
async function recipients(tx: Tx, event: ArticleEvent, ids: number[] | "audience", exclude: number[]) {
  if (ids !== "audience" && !ids.length) return [];
  return tx.user.findMany({
    where: {
      id: { ...(ids !== "audience" && { in: ids }), notIn: exclude },
      ...articleAudience,
      notificationPreferences: { none: { type: articleEventTypes[event], enabled: false } }
    }, select: { id: true }
  });
}

function target(article: Article, event: ArticleEvent, commentId?: number) {
  const path = "/explorations/" + article.slug;
  if (event === "invitation") return path + "/edit";
  if (event === "draft") return path + "/preview";
  if (event === "hidden") return "/explorations?scope=hidden";
  // A bounded cursor keeps a comment reachable even after 30 newer posts.
  return articleUrl(article) + (commentId ? "&before=" + (commentId + 1) + "#comment-" + commentId : "");
}

// All writers hold the article lock. Keep one alert per article and event,
// so a burst of edits never buries a separate correction or invitation.
export async function notifyArticle(
  tx: Tx, article: Article, actorId: number, event: Exclude<ArticleEvent, "like">,
  ids: number[] | "audience", options: { exclude?: number[]; commentId?: number; version?: number } = {}
) {
  const people = await recipients(tx, event, ids, [actorId, ...(options.exclude ?? [])]);
  if (!people.length) return [];
  const key = { type: articleEventTypes[event], aggregationKey: prefix(article.id) + event };
  const data = {
    actorId, title: event, href: event === "reopened"
      ? `/explorations/${article.slug}/history?version=${options.version}` : target(article, event, options.commentId),
    body: ["invitation", "draft", "hidden"].includes(event) ? "" : article.title,
    readAt: null, dismissedFromMenuAt: null, createdAt: new Date()
  };
  if (event === "publication" || event === "translation") {
    await tx.notification.createMany({
      data: people.map(({ id: userId }) => ({ ...key, ...data, userId })), skipDuplicates: true
    });
  } else {
    for (const { id: userId } of people) {
      const unique = { userId, ...key };
      await tx.notification.upsert({
        where: { userId_type_aggregationKey: unique }, create: { ...unique, ...data }, update: data
      });
    }
  }
  return people.map(person => person.id);
}

export async function notifyArticleSave(tx: Tx, article: Article, actorId: number, save: {
  editors: number[]; previousEditors: number[]; writers: Set<number>;
  publish: boolean; firstPublication: boolean; originalAuthorId?: number; changedByEditor: boolean;
}) {
  if (actorId !== article.authorId) {
    if (save.changedByEditor) await notifyArticle(tx, article, actorId, save.publish ? "edit" : "draft", [article.authorId]);
    return;
  }
  const removed = save.previousEditors.filter(id => !save.editors.includes(id));
  await clearArticleNotices(tx, article.id, "invitation", removed);
  const added = save.editors.filter(id => !save.previousEditors.includes(id));
  const notified = await notifyArticle(tx, article, actorId, "invitation", added);
  if (!save.publish) return;

  await clearArticleNotices(tx, article.id, "draft");
  if (save.firstPublication && !save.originalAuthorId) {
    await notifyArticle(tx, article, actorId, "publication", "audience", { exclude: notified });
    return;
  }
  if (save.firstPublication && save.originalAuthorId) {
    const translated = await notifyArticle(tx, article, actorId, "translation", [save.originalAuthorId], { exclude: notified });
    notified.push(...translated);
  }
  const credited = save.editors.filter(id => save.writers.has(id));
  await notifyArticle(tx, article, actorId, "contribution", credited, { exclude: notified });
}

export async function updateArticleLikeNotice(tx: Tx, article: Article, actorId: number, liked: boolean) {
  const key = { userId: article.authorId, type: articleEventTypes.like, aggregationKey: prefix(article.id) + "like" };
  const where = { userId_type_aggregationKey: key };
  const existing = await tx.notification.findUnique({ where, select: { reactionActorIds: true, readAt: true } });
  if (!liked) {
    if (!existing?.reactionActorIds.includes(actorId)) return;
    const remaining = existing.reactionActorIds.filter(id => id !== actorId);
    if (!remaining.length) await tx.notification.delete({ where });
    else await tx.notification.update({ where, data: { actorId: remaining.at(-1), reactionActorIds: remaining } });
    return;
  }
  if (!(await recipients(tx, "like", [article.authorId], [actorId])).length) return;
  const previous = existing && !existing.readAt ? existing.reactionActorIds : [];
  const data = {
    actorId, title: "like", body: article.title, href: articleUrl(article),
    reactionActorIds: [...new Set([...previous, actorId])],
    createdAt: new Date(), readAt: null, dismissedFromMenuAt: null
  };
  await tx.notification.upsert({ where, create: { ...key, ...data }, update: data });
}
