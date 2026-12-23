"use server";

import {
  NotificationType,
  SiteImprovementCompletionReviewStatus,
  TrustedUserRecommendationStatus
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { muteDailyContentTask } from "@/lib/daily-content-task";
import { canUseModerationTools } from "@/lib/permissions";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { EXPLORATIONS_ENABLED } from "@/lib/feature-flags";
import { assertRateLimit } from "@/lib/rate-limit";
import { canAccessForum } from "@/lib/forum-policy";
import { ARTICLE_NOTIFICATION_TYPES, restrictedArticleNotificationTypes } from "@/lib/notification-policy";

const configurableNotificationTypes = [
  NotificationType.PROBLEM_LIKED,
  NotificationType.FORUM_REPLIED,
  NotificationType.FORUM_TOPIC_CREATED,
  NotificationType.PROBLEM_ATTEMPTED,
  NotificationType.PROBLEM_SOLVED,
  NotificationType.PROBLEM_REVIEWED,
  NotificationType.PROBLEM_EDITED,
  NotificationType.PROOF_ADDED,
  NotificationType.HINT_ADDED,
  NotificationType.GUIDED_EXERCISE_ADDED,
  NotificationType.SOLUTION_EDITED,
  NotificationType.LIBRARY_ENTRY_EDITED,
  NotificationType.SOLUTION_VOTED,
  NotificationType.SOLUTION_REPORTED,
  NotificationType.DISCUSSION_POSTED,
  NotificationType.ACHIEVEMENT_UNLOCKED,
  NotificationType.VERIFICATION_REQUESTED,
  NotificationType.VERIFICATION_MESSAGE,
  NotificationType.VERIFICATION_APPROVED,
  NotificationType.VERIFICATION_REJECTED,
  NotificationType.SITE_ERROR_REPORTED,
  NotificationType.USER_REGISTERED,
  NotificationType.PROBLEM_CREATED,
  NotificationType.PROBLEM_DELETED,
  NotificationType.PROBLEM_ATTRIBUTION_TRANSFERRED,
  NotificationType.CONCEPT_CREATED,
  NotificationType.CONCEPT_REVIEWED,
  NotificationType.CONCEPT_EDITED,
  NotificationType.CONTRIBUTION_REQUEST_CLAIMED,
  NotificationType.CONTRIBUTION_REQUEST_REMINDER,
  NotificationType.SITE_IMPROVEMENT_REMINDER,
  NotificationType.FRIEND_REQUEST,
  NotificationType.CHAT_MESSAGE,
  NotificationType.PROBLEM_CHALLENGE,
  NotificationType.PROBLEM_SHARED,
  NotificationType.CONCEPT_SHARED,
  NotificationType.PROBLEM_OF_THE_DAY,
  ...(EXPLORATIONS_ENABLED ? [NotificationType.EXPLORATION_PUBLISHED] : []),
  ...ARTICLE_NOTIFICATION_TYPES,
  NotificationType.DAILY_CONCEPT_REVIEW,
  NotificationType.DAILY_CONTENT_TASK,
  NotificationType.CONTEST_UPDATE
] as const;

export async function markNotificationReadAction(notificationId: number) {
  const user = await requireUser();
  await assertRateLimit(`notification-read:${user.id}`, 120, 60_000);

  await prisma.notification.updateMany({
    where: {
      id: notificationId,
      userId: user.id,
      readAt: null
    },
    data: { readAt: new Date() }
  });

  revalidatePath("/", "layout");
}

export async function clearNotificationsAction() {
  const user = await requireUser();
  await assertRateLimit(`notifications-clear-all:${user.id}`, 20, 60_000);

  await prisma.notification.deleteMany({
    where: {
      userId: user.id,
      type: { not: NotificationType.CHAT_MESSAGE },
      NOT: [
        { trustedUserReview: { is: { status: TrustedUserRecommendationStatus.PENDING } } },
        { siteImprovementReview: { is: { status: SiteImprovementCompletionReviewStatus.PENDING } } }
      ]
    }
  });

  revalidatePath("/", "layout");
  revalidatePath("/notifications");
}

export async function clearNotificationMenuAction() {
  const user = await requireUser();
  await assertRateLimit(`notifications-clear-menu:${user.id}`, 30, 60_000);
  const hiddenTypes: NotificationType[] = EXPLORATIONS_ENABLED
    ? [NotificationType.CHAT_MESSAGE]
    : [NotificationType.CHAT_MESSAGE, NotificationType.EXPLORATION_PUBLISHED];
  hiddenTypes.push(...restrictedArticleNotificationTypes(user));

  await prisma.notification.updateMany({
    where: {
      userId: user.id,
      readAt: null,
      dismissedFromMenuAt: null,
      type: { notIn: hiddenTypes }
    },
    data: { dismissedFromMenuAt: new Date() }
  });

  revalidatePath("/", "layout");
}

export async function muteDailyContentTaskAction() {
  const user = await requireUser();
  if (!canUseModerationTools(user)) return;
  await assertRateLimit("mute-daily-task:" + user.id, 12, 60_000);
  await muteDailyContentTask(prisma, user.id);
  revalidatePath("/", "layout");
}

export async function updateNotificationPreferencesAction(formData: FormData) {
  const user = await requireUser();
  await assertRateLimit(`notification-preferences:${user.id}`, 20, 60_000);
  const enabledTypes = new Set(formData.getAll("enabledTypes").map(String));
  const restricted = restrictedArticleNotificationTypes(user);

  await prisma.$transaction(
    configurableNotificationTypes.filter(type => !restricted.includes(type))
      .filter(type => type !== NotificationType.DAILY_CONTENT_TASK || canUseModerationTools(user))
      .filter(type => (type !== NotificationType.FORUM_REPLIED && type !== NotificationType.FORUM_TOPIC_CREATED) || canAccessForum(user)).map((type) =>
      prisma.notificationPreference.upsert({
        where: {
          userId_type: {
            userId: user.id,
            type
          }
        },
        update: { enabled: enabledTypes.has(type) },
        create: {
          userId: user.id,
          type,
          enabled: enabledTypes.has(type)
        }
      })
    )
  );

  revalidatePath("/settings");
  redirect("/settings?tab=notifications&updated=notifications");
}
