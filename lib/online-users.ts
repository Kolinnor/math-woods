import "server-only";

import { prisma } from "@/lib/db";

export const ONLINE_WINDOW_MS = 10 * 60 * 1000;

export function visibleOnlineUsers(now: Date) {
  return {
    deletedAt: null,
    hideOnlineFromNonFriends: false,
    sessions: {
      some: {
        lastSeenAt: { gte: new Date(now.getTime() - ONLINE_WINDOW_MS) },
        expiresAt: { gt: now }
      }
    }
  };
}

export async function countOnlineUsers() {
  return prisma.user.count({ where: visibleOnlineUsers(new Date()) });
}
