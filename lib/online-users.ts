import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

const ONLINE_WINDOW_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Restricted presence is visible only to confirmed friends. A block in
// either direction takes precedence, including for the 24-hour count.
function visibleMembers(viewerId?: number): Prisma.UserWhereInput {
  if (!viewerId) return { deletedAt: null, hideOnlineFromNonFriends: false };
  return {
    deletedAt: null,
    friendRequestsSent: { none: { addresseeId: viewerId, status: "BLOCKED" } },
    friendRequestsReceived: { none: { requesterId: viewerId, status: "BLOCKED" } },
    OR: [
      { hideOnlineFromNonFriends: false },
      { friendRequestsSent: { some: { addresseeId: viewerId, status: "ACCEPTED" } } },
      { friendRequestsReceived: { some: { requesterId: viewerId, status: "ACCEPTED" } } }
    ]
  };
}

export function onlineSessionFilter(now: Date) {
  return {
    lastSeenAt: { gte: new Date(now.getTime() - ONLINE_WINDOW_MS) },
    expiresAt: { gt: now }
  };
}

export function visibleOnlineUsers(now: Date, viewerId?: number) {
  return {
    ...visibleMembers(viewerId),
    sessions: { some: onlineSessionFilter(now) }
  };
}

export async function directoryPresence(viewerId: number | undefined, onlineOnly: boolean) {
  const now = new Date();
  const lastSeenAt = { gte: new Date(now.getTime() - DAY_MS) };
  const where = visibleOnlineUsers(now, viewerId);
  const [online, activeCount] = await Promise.all([
    onlineOnly ? prisma.user.findMany({ where, select: { id: true } }) : prisma.user.count({ where }),
    prisma.user.count({
      where: {
        AND: visibleMembers(viewerId),
        OR: [
          { sessions: { some: { lastSeenAt } } },
          { recentSessionActivity: { is: { lastSeenAt } } }
        ]
      }
    })
  ]);
  return {
    onlineCount: typeof online === "number" ? online : online.length,
    onlineIds: typeof online === "number" ? null : new Set(online.map(member => member.id)),
    activeCount
  };
}
