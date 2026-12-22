"use server";

import { FriendshipStatus, NotificationType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, requireVerifiedUser } from "@/lib/auth";
import { deleteStoredChatImage } from "@/lib/chat-images";
import { directChatClearPlan } from "@/lib/chat-clear";
import { CONTENT_LIMITS, optionalBoundedText } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import { directChatPair, materializeFriendRequestIntro, sendDirectChatMessage } from "@/lib/direct-chat";
import { getChatImageStorageConfig } from "@/lib/image-storage";
import { clearFriendRequestNotifications } from "@/lib/notification-lifecycle";
import { createNotification } from "@/lib/notifications";
import { assertRateLimit } from "@/lib/rate-limit";
import { displayNameForUser } from "@/lib/user-display";
import { usernameLookupFilter } from "@/lib/usernames";

export async function setOnlineVisibilityAction(hidden: boolean) {
  const user = await requireUser();
  if (typeof hidden !== "boolean") throw new Error("Invalid visibility setting.");
  await assertRateLimit(`online-visibility:${user.id}`, 20, 60_000);
  await prisma.user.update({
    where: { id: user.id },
    data: { hideOnlineFromNonFriends: hidden }
  });
  revalidatePath("/users");
}

async function friendshipBetween(userId: number, otherUserId: number) {
  return prisma.friendship.findFirst({
    where: {
      OR: [
        { requesterId: userId, addresseeId: otherUserId },
        { requesterId: otherUserId, addresseeId: userId }
      ]
    }
  });
}

function notificationExcerpt(markdown: string) {
  const text = markdown.replace(/\s+/g, " ").replaceAll("\"", "'").trim();
  return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text;
}

function isNextRedirectError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT")
  );
}

async function notifyFriendRequestAccepted({
  requesterId,
  accepter
}: {
  requesterId: number;
  accepter: { id: number; username: string; displayName?: string | null };
}) {
  await createNotification({
    userId: requesterId,
    actorId: accepter.id,
    type: NotificationType.FRIEND_REQUEST,
    title: "Friend request accepted",
    body: `${displayNameForUser(accepter)} accepted your friend request.`,
    href: `/chat/${accepter.username}`
  });
}

export async function sendFriendRequestAction(username: string, formData?: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`friend-request:${user.id}`, 20, 60_000);
  // The message becomes the first chat message once the request is accepted.
  const introMessage = optionalBoundedText(
    formData?.get("introMessage"),
    CONTENT_LIMITS.discussionPost,
    "Message"
  );
  const target = await prisma.user.findFirst({
    where: { username: usernameLookupFilter(username) },
    select: { id: true, username: true, profileSlug: true, deletedAt: true }
  });

  if (!target || target.deletedAt) throw new Error("User not found.");
  if (target.id === user.id) throw new Error("You cannot add yourself as a friend.");

  const existing = await friendshipBetween(user.id, target.id);
  if (existing) {
    if (existing.status === FriendshipStatus.PENDING && existing.addresseeId === user.id) {
      await prisma.friendship.update({
        where: { id: existing.id },
        data: { status: FriendshipStatus.ACCEPTED }
      });
      await materializeFriendRequestIntro(existing);
      await clearFriendRequestNotifications(user.id, target.id);
      await notifyFriendRequestAccepted({
        requesterId: target.id,
        accepter: user
      });
      revalidatePath("/friends");
      revalidatePath("/", "layout");
      revalidatePath(`/profile/${target.profileSlug}`);
      redirect(`/chat/${target.username}` as never);
    }

    revalidatePath("/friends");
    revalidatePath("/", "layout");
    revalidatePath(`/profile/${target.profileSlug}`);
    return;
  }

  await prisma.friendship.create({
    data: {
      requesterId: user.id,
      addresseeId: target.id,
      introMessage
    }
  });

  await createNotification({
    userId: target.id,
    actorId: user.id,
    type: NotificationType.FRIEND_REQUEST,
    title: "New friend request",
    body: introMessage
      ? `${displayNameForUser(user)} sent you a friend request: "${notificationExcerpt(introMessage)}"`
      : `${displayNameForUser(user)} sent you a friend request.`,
    href: "/friends"
  });

  revalidatePath("/friends");
  revalidatePath("/", "layout");
  revalidatePath(`/profile/${target.profileSlug}`);
}

export async function acceptFriendRequestAction(friendshipId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`friend-accept:${user.id}`, 40, 60_000);
  const friendship = await prisma.friendship.findFirst({
    where: {
      id: friendshipId,
      addresseeId: user.id,
      status: FriendshipStatus.PENDING
    },
    include: { requester: { select: { id: true, username: true, profileSlug: true } } }
  });

  if (!friendship) throw new Error("Friend request not found.");

  await prisma.friendship.update({
    where: { id: friendship.id },
    data: { status: FriendshipStatus.ACCEPTED }
  });
  await materializeFriendRequestIntro(friendship);
  await clearFriendRequestNotifications(user.id, friendship.requesterId);

  await notifyFriendRequestAccepted({
    requesterId: friendship.requesterId,
    accepter: user
  });

  revalidatePath("/friends");
  revalidatePath("/", "layout");
  revalidatePath(`/profile/${friendship.requester.profileSlug}`);
  redirect(`/chat/${friendship.requester.username}` as never);
}

export async function declineFriendRequestAction(friendshipId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`friend-decline:${user.id}`, 40, 60_000);

  const friendship = await prisma.friendship.findFirst({
    where: {
      id: friendshipId,
      addresseeId: user.id,
      status: FriendshipStatus.PENDING
    },
    select: { id: true, requesterId: true }
  });

  if (friendship) {
    await prisma.friendship.delete({ where: { id: friendship.id } });
    await clearFriendRequestNotifications(user.id, friendship.requesterId);
  }

  revalidatePath("/friends");
  revalidatePath("/", "layout");
}

export async function cancelFriendRequestAction(friendshipId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`friend-cancel:${user.id}`, 40, 60_000);

  const friendship = await prisma.friendship.findFirst({
    where: {
      id: friendshipId,
      requesterId: user.id,
      status: FriendshipStatus.PENDING
    },
    include: { addressee: { select: { id: true, username: true, profileSlug: true } } }
  });

  if (!friendship) throw new Error("Friend request not found.");

  await prisma.friendship.delete({
    where: { id: friendship.id }
  });
  await clearFriendRequestNotifications(friendship.addresseeId, user.id);

  revalidatePath("/friends");
  revalidatePath("/", "layout");
  revalidatePath(`/profile/${friendship.addressee.profileSlug}`);
}

export async function removeFriendAction(friendshipId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`friend-remove:${user.id}`, 20, 60_000);

  await prisma.friendship.deleteMany({
    where: {
      id: friendshipId,
      status: { in: [FriendshipStatus.ACCEPTED, FriendshipStatus.PENDING] },
      OR: [{ requesterId: user.id }, { addresseeId: user.id }]
    }
  });

  revalidatePath("/friends");
  revalidatePath("/", "layout");
  redirect("/friends" as never);
}

export async function sendFriendRequestByUsernameAction(formData: FormData) {
  const username = String(formData.get("username") ?? "").trim();
  if (!username) throw new Error("Username is required.");
  await sendFriendRequestAction(username, formData);
  redirect("/friends" as never);
}

export async function sendFriendRequestByUsernameFormAction(
  _state: { ok: boolean; message: string | null },
  formData: FormData
) {
  const username = String(formData.get("username") ?? "").trim();
  if (!username) return { ok: false, message: "Enter a username." };

  try {
    await sendFriendRequestAction(username, formData);
    return { ok: true, message: "Friend request sent." };
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    const message = error instanceof Error ? error.message : "Could not send this friend request.";
    return { ok: false, message };
  }
}

export async function sendFriendRequestFormAction(
  username: string,
  _state: { ok: boolean; message: string | null },
  formData: FormData
) {
  try {
    await sendFriendRequestAction(username, formData);
    return { ok: true, message: "Friend request sent." };
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    const message = error instanceof Error ? error.message : "Could not send this friend request.";
    return { ok: false, message };
  }
}

/** Writes to someone who is not a friend yet: the message travels with a friend request. */
export async function sendMessageWithFriendRequestFormAction(
  username: string,
  _state: { ok: boolean; message: string | null },
  formData: FormData
) {
  if (!String(formData.get("introMessage") ?? "").trim()) {
    return { ok: false, message: "Write a message before sending it." };
  }
  try {
    await sendFriendRequestAction(username, formData);
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    const message = error instanceof Error ? error.message : "Could not send this message.";
    return { ok: false, message };
  }
  revalidatePath(`/chat/${username}`);
  redirect(`/chat/${username}` as never);
}

export type ChatMessageActionState = {
  error: string | null;
};

export async function createChatMessageAction(
  otherUsername: string,
  _state: ChatMessageActionState,
  formData: FormData
): Promise<ChatMessageActionState> {
  try {
    const user = await requireVerifiedUser();
    await assertRateLimit(`chat-message:${user.id}`, 30, 60_000);
    await sendDirectChatMessage(
      user,
      otherUsername,
      formData.get("bodyMarkdown"),
      formData.get("image"),
      formData.get("replyToId")
    );
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    return {
      error: error instanceof Error ? error.message : "Message could not be sent."
    };
  }

  revalidatePath("/friends");
  revalidatePath(`/chat/${otherUsername}`);
  redirect(`/chat/${otherUsername}` as never);
}

export async function deleteDirectChatAction(otherUsername: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`chat-delete:${user.id}`, 10, 60_000);

  const otherUser = await prisma.user.findFirst({
    where: { username: usernameLookupFilter(otherUsername) },
    select: { id: true, deletedAt: true }
  });
  if (!otherUser || otherUser.deletedAt || otherUser.id === user.id) {
    throw new Error("Chat not found.");
  }

  const pair = directChatPair(user.id, otherUser.id);
  const chat = await prisma.directChat.findUnique({
    where: { userAId_userBId: pair },
    select: { id: true, userAId: true, userBId: true, userACleared: true, userBCleared: true }
  });

  if (chat) {
    const clearedAt = new Date();
    const clearPlan = directChatClearPlan(chat, user.id, clearedAt);
    const messagesWithImages = await prisma.$transaction(async (tx) => {
      await tx.directChat.update({
        where: { id: chat.id },
        data: clearPlan.data
      });

      if (!clearPlan.purgeThrough) return [];

      const removableMessages = await tx.chatMessage.findMany({
        where: {
          directChatId: chat.id,
          createdAt: { lte: clearPlan.purgeThrough }
        },
        select: { id: true, imageKey: true }
      });
      if (removableMessages.length) {
        await tx.chatMessage.deleteMany({
          where: { id: { in: removableMessages.map((message) => message.id) } }
        });
      }
      return removableMessages.filter((message) => message.imageKey);
    });

    const config = getChatImageStorageConfig();
    if (config && messagesWithImages.length) {
      await Promise.all(
        messagesWithImages.map((message) =>
          message.imageKey ? deleteStoredChatImage(config, message.imageKey).catch(() => false) : null
        )
      );
    }
  }

  revalidatePath("/friends");
  revalidatePath(`/chat/${otherUsername}`);
  redirect(`/chat/${otherUsername}` as never);
}
