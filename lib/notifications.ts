import { NotificationType, Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { problemEditNotificationRecipientIds } from "@/lib/problem-edit-notifications";
import { isRetiredLibraryNotification } from "@/lib/notification-policy";

const OWNER_NOTIFICATION_USERNAME = "ancient-tree";

type NotificationInput = {
  userId: number;
  actorId?: number | null;
  type: NotificationType;
  title: string;
  body: string;
  href: string;
};

type OwnerActivityNotificationType =
  | typeof NotificationType.PROBLEM_CREATED
  | typeof NotificationType.CONCEPT_CREATED
  | typeof NotificationType.CONCEPT_EDITED;

type OwnerActivityNotificationInput = {
  actor: {
    id: number;
  };
  type: OwnerActivityNotificationType;
  title: string;
  body: string;
  href: string;
};

export async function createNotification(input: NotificationInput) {
  if (isRetiredLibraryNotification(input.type)) return null;
  if (input.actorId && input.actorId === input.userId) return null;

  const preference = await prisma.notificationPreference.findUnique({
    where: {
      userId_type: {
        userId: input.userId,
        type: input.type
      }
    },
    select: { enabled: true }
  });

  if (preference?.enabled === false) return null;

  const notification = await prisma.notification.create({
    data: {
      userId: input.userId,
      actorId: input.actorId ?? null,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href
    }
  });

  revalidatePath("/", "layout");
  return notification;
}

export async function notifyContentReviewed({
  kind,
  authorId,
  reviewer,
  contentTitle,
  href
}: {
  kind: "problem" | "concept";
  authorId: number | null;
  reviewer: { id: number; name: string };
  contentTitle: string;
  href: string;
}) {
  if (!authorId) return null;
  // The stored English title is the marker used to localize the notification.
  return createNotification({
    userId: authorId,
    actorId: reviewer.id,
    type: NotificationType.CONTENT_REVIEWED,
    title: kind === "problem" ? "Your problem was reviewed" : "Your concept was reviewed",
    body: `${reviewer.name} reviewed your ${kind} "${contentTitle}".`,
    href
  });
}

export async function notifyProblemAuthor({
  problemId,
  actorId,
  type,
  title,
  body,
  href
}: {
  problemId: number;
  actorId: number;
  type: NotificationType;
  title: string;
  body: string;
  href: string;
}) {
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { authorId: true }
  });

  if (!problem) return null;

  return createNotification({
    userId: problem.authorId,
    actorId,
    type,
    title,
    body,
    href
  });
}

export async function notifyProblemEditSubscribers({
  problemId,
  actorId,
  title,
  body,
  href
}: {
  problemId: number;
  actorId: number;
  title: string;
  body: string;
  href: string;
}) {
  const [problem, participants] = await Promise.all([
    prisma.problem.findUnique({
      where: { id: problemId },
      select: { authorId: true }
    }),
    prisma.discussionPost.findMany({
      where: {
        deletedAt: null,
        thread: { problemId }
      },
      distinct: ["authorId"],
      select: { authorId: true }
    })
  ]);

  if (!problem) return [];

  const recipientIds = problemEditNotificationRecipientIds({
    authorId: problem.authorId,
    participantIds: participants.map((participant) => participant.authorId),
    actorId
  });

  return Promise.all(
    recipientIds.map((userId) =>
      createNotification({
        userId,
        actorId,
        type: NotificationType.PROBLEM_EDITED,
        title,
        body,
        href
      })
    )
  );
}

export async function notifyAdminsOfProblemEditProposal({
  actorId,
  actorName,
  problemTitle,
  proposalId
}: {
  actorId: number;
  actorName: string;
  problemTitle: string;
  proposalId: number;
}) {
  const admins = await prisma.user.findMany({
    where: {
      role: { in: [Role.ADMIN, Role.OWNER] },
      deletedAt: null,
      id: { not: actorId }
    },
    select: { id: true }
  });

  return Promise.all(
    admins.map(({ id: userId }) =>
      createNotification({
        userId,
        actorId,
        type: NotificationType.PROBLEM_EDIT_PROPOSED,
        title: "Problem edit proposed",
        body: `${actorName} proposed changes to "${problemTitle}".`,
        href: `/moderation/problem-edits/${proposalId}`
      })
    )
  );
}

export async function notifyAdminsOfConceptEditProposal({
  actorId,
  actorName,
  conceptTitle,
  proposalId
}: {
  actorId: number;
  actorName: string;
  conceptTitle: string;
  proposalId: number;
}) {
  const admins = await prisma.user.findMany({
    where: {
      role: { in: [Role.ADMIN, Role.OWNER] },
      deletedAt: null,
      id: { not: actorId }
    },
    select: { id: true }
  });

  return Promise.all(
    admins.map(({ id: userId }) =>
      createNotification({
        userId,
        actorId,
        type: NotificationType.CONCEPT_EDIT_PROPOSED,
        title: "Concept edit proposed",
        body: `${actorName} proposed changes to "${conceptTitle}".`,
        href: `/moderation/concept-edits/${proposalId}`
      })
    )
  );
}

export async function notifyAdminsOfProblemDeletion({
  actorId,
  actorName,
  problemTitle,
  problemSlug
}: {
  actorId: number;
  actorName: string;
  problemTitle: string;
  problemSlug: string;
}) {
  const admins = await prisma.user.findMany({
    where: {
      role: { in: [Role.ADMIN, Role.OWNER] },
      deletedAt: null,
      id: { not: actorId }
    },
    select: { id: true }
  });

  return Promise.all(
    admins.map(({ id: userId }) =>
      createNotification({
        userId,
        actorId,
        type: NotificationType.PROBLEM_DELETED,
        title: "Problem deleted",
        body: `${actorName} deleted "${problemTitle}".`,
        href: `/problems/${problemSlug}/history`
      })
    )
  );
}

export async function notifyConceptAuthor({
  conceptId,
  actorId,
  title,
  body,
  href
}: {
  conceptId: number;
  actorId: number;
  title: string;
  body: string;
  href: string;
}) {
  const [concept, owner] = await Promise.all([
    prisma.concept.findUnique({
      where: { id: conceptId },
      select: { createdById: true }
    }),
    prisma.user.findFirst({
      where: {
        username: OWNER_NOTIFICATION_USERNAME,
        role: Role.OWNER
      },
      select: { id: true }
    })
  ]);

  if (!concept?.createdById) return null;
  if (owner?.id === concept.createdById) return null;

  return createNotification({
    userId: concept.createdById,
    actorId,
    type: NotificationType.CONCEPT_EDITED,
    title,
    body,
    href
  });
}

export async function notifyOwnerOfSiteActivity(input: OwnerActivityNotificationInput) {
  const owner = await prisma.user.findFirst({
    where: {
      username: OWNER_NOTIFICATION_USERNAME,
      role: Role.OWNER
    },
    select: { id: true }
  });

  if (!owner) return null;

  return createNotification({
    userId: owner.id,
    actorId: input.actor.id,
    type: input.type,
    title: input.title,
    body: input.body,
    href: input.href
  });
}

export async function notifyContributionRequestClaimed({
  actorId,
  actorName,
  requesterId,
  requestBody,
  requestKind
}: {
  actorId: number;
  actorName: string;
  requesterId: number | null;
  requestBody: string;
  requestKind: "PROBLEM" | "CONCEPT";
}) {
  const owner = await prisma.user.findFirst({
    where: {
      username: OWNER_NOTIFICATION_USERNAME,
      role: Role.OWNER
    },
    select: { id: true }
  });
  const recipientIds = new Set<number>();

  if (requesterId) recipientIds.add(requesterId);
  if (owner) recipientIds.add(owner.id);

  const shortBody = requestBody.length > 140 ? `${requestBody.slice(0, 137).trimEnd()}...` : requestBody;
  const kindLabel = requestKind === "PROBLEM" ? "problem" : "concept";

  return Promise.all(
    [...recipientIds].map((userId) =>
      createNotification({
        userId,
        actorId,
        type: NotificationType.CONTRIBUTION_REQUEST_CLAIMED,
        title: "Contribution request claimed",
        body: `${actorName} started working on a ${kindLabel} request: "${shortBody}"`,
        href: "/contributing#requests"
      })
    )
  );
}
