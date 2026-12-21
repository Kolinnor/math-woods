import { NotificationType } from "@prisma/client";
import { canAccessForum } from "./forum-policy.ts";

export function restrictedForumNotificationTypes(user: { role: string } | null) {
  return canAccessForum(user) ? [] : [NotificationType.FORUM_REPLIED, NotificationType.FORUM_TOPIC_CREATED];
}

// Retired permanently. Keep the enum values readable for older database rows.
export const RETIRED_LIBRARY_NOTIFICATION_TYPES: NotificationType[] = [
  NotificationType.LIBRARY_ENTRY_SUBMITTED,
  NotificationType.LIBRARY_ENTRY_PUBLISHED,
  NotificationType.LIBRARY_ENTRY_CHANGES_REQUESTED
];

// Stay active all day: opening them does not mark them read. The next daily reminder replaces them.
export const ALL_DAY_NOTIFICATION_TYPES: NotificationType[] = [NotificationType.DAILY_CONTENT_TASK];

export function isRetiredLibraryNotification(type: NotificationType) {
  return RETIRED_LIBRARY_NOTIFICATION_TYPES.includes(type);
}
