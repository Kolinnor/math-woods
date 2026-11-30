import { foldSearchText } from "./search-text.ts";

export const FORUM_CATEGORIES = ["MATH", "SITE", "COMMUNITY"] as const;
export type ForumCategory = typeof FORUM_CATEGORIES[number];
export const FORUM_PAGE_SIZE = 25;
export const FORUM_TITLE_LIMIT = 160;
export const FORUM_BODY_LIMIT = 20000;
export const FORUM_ROLES = ["MODERATOR", "ADMIN", "OWNER"] as const;

export function canAccessForum(user: { role: string } | null | undefined) {
  return Boolean(user && FORUM_ROLES.some(role => role === user.role));
}
export function canModerateForum(user: { role: string }) {
  return user.role === "ADMIN" || user.role === "OWNER";
}
export function canEditForumPost(user: { id: number; role: string }, post: { authorId: number | null }) {
  return canAccessForum(user) && (user.id === post.authorId || canModerateForum(user));
}
export function forumFollowingAfterParticipation(previous: boolean | null | undefined) {
  return previous ?? true;
}
export function forumSearchText(text: string) { return foldSearchText(text); }
export function forumPage(value: unknown) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, 10000) : 1;
}
export function forumId(value: unknown) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
}
export function forumPath(id: number, postNumber?: number) {
  return `/forum/${id}${postNumber ? `?page=${Math.ceil(postNumber / FORUM_PAGE_SIZE)}#post-${postNumber}` : ""}`;
}
export function forumNotificationCopy(count: number, title: string, locale: "fr" | "en") {
  return locale === "fr"
    ? { title: `${count} nouvelle${count > 1 ? "s" : ""} réponse${count > 1 ? "s" : ""} sur le forum`, body: title }
    : { title: `${count} new ${count === 1 ? "reply" : "replies"} in the forum`, body: title };
}
