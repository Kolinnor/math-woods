import type { DiscussionTarget } from "@/lib/discussion-follow-policy";
import { prisma } from "@/lib/db";

// Only the request which inserted the message should notify followers.
export async function saveDiscussionOnce(
  target: DiscussionTarget,
  authorId: number,
  data: FormData,
  create: (key: string) => Promise<{ id: number }>
) {
  const token = data.get("submissionKey");
  if (typeof token !== "string" || !/^[a-zA-Z0-9-]{16,100}$/.test(token)) {
    throw new Error("Invalid discussion submission.");
  }
  const submissionKey = `${authorId}:${target.id}:${token}`;
  try {
    const message = await create(submissionKey);
    return { id: message.id, created: true };
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
    const where = { submissionKey };
    const select = { id: true, bodyMarkdown: true, parentId: true, deletedAt: true };
    const existing = target.kind === "problem" ? await prisma.discussionPost.findUnique({ where, select })
      : target.kind === "proof" ? await prisma.proofComment.findUnique({ where, select })
      : await prisma.conceptTalkPost.findUnique({ where, select });
    if (!existing || existing.deletedAt || existing.bodyMarkdown !== String(data.get("bodyMarkdown")).trim()
      || existing.parentId !== (Number(data.get("parentId")) || null)) throw error;
    return { id: existing.id, created: false };
  }
}
