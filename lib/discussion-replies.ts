import { prisma } from "@/lib/db";
import type { DiscussionTarget } from "@/lib/discussion-follow-policy";
import { canEditProblem, canViewArchivedProblem, type PermissionUser } from "@/lib/permissions";
import { canViewProblem } from "@/lib/problem-visibility";
import { canViewProblemSolutions } from "@/lib/problem-solution-visibility";

const accessFields = {
  authorId: true, qualityStatus: true, status: true, translationGroupId: true, verificationMode: true
} as const;

/** Validate access and resolve the message strictly within the given discussion. */
export async function resolveDiscussionReply(target: DiscussionTarget, value: FormDataEntryValue | null, user: PermissionUser) {
  if (!["problem", "concept", "proof"].includes(target.kind) || !Number.isSafeInteger(target.id) || target.id <= 0) {
    throw new Error("Discussion not found.");
  }
  // The same restrictions apply to a new message with no parent.
  if (target.kind !== "concept") {
    const proof = target.kind === "proof"
      ? await prisma.problemProof.findUnique({ where: { id: target.id }, select: { problem: { select: accessFields } } })
      : null;
    const problem = target.kind === "problem"
      ? await prisma.problem.findUnique({ where: { id: target.id }, select: accessFields }) : proof?.problem;
    if (!problem || !canViewProblem(user, problem) || (problem.status === "ARCHIVED" && !canViewArchivedProblem(user, problem))) {
      throw new Error("Discussion not found.");
    }
    if (target.kind === "proof") {
      const canEdit = canEditProblem(user, problem);
      const requiresVerification = problem.verificationMode !== "NONE";
      const solved = requiresVerification && !canEdit && await prisma.problemAttempt.findFirst({
        where: { userId: user.id, status: "SOLVED", problem: { translationGroupId: problem.translationGroupId } },
        select: { id: true }
      });
      if (!canViewProblemSolutions({
        requiresVerification,
        hasSolvedAttempt: Boolean(solved),
        canEditProblem: canEdit
      })) throw new Error("Discussion not found.");
    }
  }
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error("Invalid reply target.");
  }
  const id = Number(value);
  const select = { id: true, authorId: true };
  const parent = target.kind === "problem"
    ? await prisma.discussionPost.findFirst({ where: { id, deletedAt: null, thread: { problemId: target.id } }, select })
    : target.kind === "proof"
      ? await prisma.proofComment.findFirst({ where: { id, deletedAt: null, proofId: target.id }, select })
      : await prisma.conceptTalkPost.findFirst({ where: { id, deletedAt: null, conceptId: target.id }, select });
  if (!parent) throw new Error("Reply target is no longer available in this discussion.");
  return parent;
}
