import "server-only";

import { prisma } from "@/lib/db";

export const ONLINE_WINDOW_MS = 10 * 60 * 1000;
export const RECENTLY_ACTIVE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Users with a live session seen in the last few minutes. */
export async function onlineUserIds() {
  const now = new Date();
  const onlineSince = new Date(now.getTime() - ONLINE_WINDOW_MS);
  const onlineSessions = await prisma.session.findMany({
    where: {
      lastSeenAt: { gte: onlineSince },
      expiresAt: { gt: now }
    },
    distinct: ["userId"],
    select: { userId: true }
  });
  return new Set(onlineSessions.map((session) => session.userId));
}

export async function countOnlineUsers() {
  return (await onlineUserIds()).size;
}

/** Distinct users signed in during the last 24 hours, including those who logged out since. */
export async function countRecentlyActiveUsers() {
  return prisma.user.count({
    where: {
      deletedAt: null,
      lastActiveAt: { gte: new Date(Date.now() - RECENTLY_ACTIVE_WINDOW_MS) }
    }
  });
}
