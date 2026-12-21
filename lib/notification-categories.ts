import { NotificationType, Prisma } from "@prisma/client";

export type NotificationCategory = "action" | "community";

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = ["action", "community"];

/**
 * Notifications that ask the recipient for a quick answer or follow-up.
 * They live under the bell; every other type goes to the "Community" menu.
 */
export const ACTION_NOTIFICATION_TYPES: NotificationType[] = [
  // Decisions waiting on the recipient
  NotificationType.PROBLEM_EDIT_PROPOSED,
  NotificationType.CONCEPT_EDIT_PROPOSED,
  NotificationType.VERIFICATION_REQUESTED,
  NotificationType.FRIEND_REQUEST,
  NotificationType.TRUSTED_USER_CANDIDATE,
  NotificationType.SITE_IMPROVEMENT_COMPLETED,
  // Conversations to answer
  NotificationType.DISCUSSION_POSTED,
  NotificationType.FORUM_REPLIED,
  NotificationType.VERIFICATION_MESSAGE,
  NotificationType.ANNOUNCEMENT_COMMENTED,
  // Content of the recipient that needs rework
  NotificationType.PROBLEM_EDIT_REJECTED,
  NotificationType.CONCEPT_EDIT_REJECTED,
  NotificationType.SOLUTION_REPORTED,
  NotificationType.VERIFICATION_REJECTED,
  // Pending tasks and reminders
  NotificationType.DAILY_CONCEPT_REVIEW,
  NotificationType.CONTRIBUTION_REQUEST_REMINDER,
  NotificationType.SITE_IMPROVEMENT_REMINDER,
  NotificationType.SITE_ERROR_REPORTED
];

// Status changes (e.g. a problem moved to "needs work") are stored as edit
// notifications; their English title tells them apart from ordinary edits.
export const STATUS_CHANGE_NOTIFICATION_TITLES: Partial<Record<NotificationType, string>> = {
  [NotificationType.PROBLEM_EDITED]: "Problem status changed",
  [NotificationType.CONCEPT_EDITED]: "Concept status changed"
};

const statusChangeClauses: Prisma.NotificationWhereInput[] = Object.entries(STATUS_CHANGE_NOTIFICATION_TITLES)
  .map(([type, title]) => ({ type: type as NotificationType, title }));

export function notificationCategory(notification: { type: NotificationType; title: string }): NotificationCategory {
  if (ACTION_NOTIFICATION_TYPES.includes(notification.type)) return "action";
  if (STATUS_CHANGE_NOTIFICATION_TITLES[notification.type] === notification.title) return "action";
  return "community";
}

export function notificationCategoryWhere(category: NotificationCategory): Prisma.NotificationWhereInput {
  const actionWhere: Prisma.NotificationWhereInput = {
    OR: [{ type: { in: ACTION_NOTIFICATION_TYPES } }, ...statusChangeClauses]
  };
  return category === "action" ? actionWhere : { NOT: actionWhere };
}

export function parseNotificationCategory(value: unknown): NotificationCategory {
  return value === "community" ? "community" : "action";
}
