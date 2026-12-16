"use server";

import { revalidatePath } from "next/cache";
import { checkUsefulPostAchievements } from "@/lib/achievements";
import { requireVerifiedUser } from "@/lib/auth";
import { CONTENT_LIMITS, requiredBoundedText } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import type { DiscussionTarget } from "@/lib/discussion-follow-policy";
import { messageTypes } from "@/lib/discussion-messages";
import { resolveDiscussionReply } from "@/lib/discussion-replies";
import { assertRateLimit } from "@/lib/rate-limit";
import { acquireTransactionLock } from "@/lib/transaction-lock";

export async function setMessageVoteAction(target: DiscussionTarget, id: number, active: boolean) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`vote:${user.id}`, 120, 60_000);
  const post = await resolveDiscussionReply(target, String(id), user);
  if (!post || typeof active !== "boolean") throw new Error("Invalid vote.");
  const where = { targetType: messageTypes[target.kind], targetId: post.id };
  const vote = { ...where, userId: user.id };
  if (active) {
    const { count } = await prisma.vote.createMany({ data: [vote], skipDuplicates: true });
    if (count && target.kind === "problem") await checkUsefulPostAchievements(post.authorId);
  } else {
    await prisma.vote.deleteMany({ where: vote });
  }
  // Discussion routes are dynamic. Returning the count keeps this action local to the button.
  return prisma.vote.count({ where });
}

export async function reportMessageAction(target: DiscussionTarget, id: number, form: FormData) {
  const user = await requireVerifiedUser();
  const reason = requiredBoundedText(form.get("reason"), CONTENT_LIMITS.longNote, "Report reason");
  await assertRateLimit(`report:${user.id}`, 10, 60_000);
  const post = await resolveDiscussionReply(target, String(id), user);
  if (!post || user.id === post.authorId) throw new Error("Invalid report.");
  const key = { reporterId: user.id, targetType: messageTypes[target.kind], targetId: post.id };
  await prisma.$transaction(async tx => {
    await acquireTransactionLock(tx, `report:${key.targetType}:${post.id}:${user.id}`);
    const open = await tx.report.findFirst({ where: { ...key, status: "OPEN" }, select: { id: true } });
    if (open) await tx.report.update({ where: { id: open.id }, data: { reason } });
    else await tx.report.create({ data: { ...key, reason } });
  });
  revalidatePath("/moderation");
}
