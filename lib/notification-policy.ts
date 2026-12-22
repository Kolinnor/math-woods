import { NotificationType } from "@prisma/client";
import { canAccessArticles } from "./articles.ts";
import type { PermissionUser } from "./permissions.ts";
import { canAccessForum } from "./forum-policy.ts";

export function restrictedForumNotificationTypes(user: { role: string } | null) {
  return canAccessForum(user) ? [] : [NotificationType.FORUM_REPLIED, NotificationType.FORUM_TOPIC_CREATED];
}

// These types belong to the article reader, independently of the legacy quiz flag.
export const ARTICLE_NOTIFICATION_TYPES: NotificationType[] = [
  NotificationType.ARTICLE_PUBLISHED,
  NotificationType.ARTICLE_COLLABORATION,
  NotificationType.ARTICLE_COMMENTED,
  NotificationType.ARTICLE_REVIEWED,
  NotificationType.ARTICLE_LIKED
];

export function restrictedArticleNotificationTypes(user: PermissionUser | null) {
  return canAccessArticles(user) ? [] : ARTICLE_NOTIFICATION_TYPES;
}

// Retired permanently. Keep the enum values readable for older database rows.
export const RETIRED_LIBRARY_NOTIFICATION_TYPES: NotificationType[] = [
  NotificationType.LIBRARY_ENTRY_SUBMITTED,
  NotificationType.LIBRARY_ENTRY_PUBLISHED,
  NotificationType.LIBRARY_ENTRY_CHANGES_REQUESTED
];

export function isRetiredLibraryNotification(type: NotificationType) {
  return RETIRED_LIBRARY_NOTIFICATION_TYPES.includes(type);
}
