"use server";

import { notifyContentEdit } from "@/lib/content-edit-notifications";

import { notifyDiscussionFollowers } from "@/lib/discussion-follows";
import { resolveDiscussionReply } from "@/lib/discussion-replies";
import { saveDiscussionOnce } from "@/lib/discussion-submission";

import type { Route } from "next";
import { NotificationType, SourceType, TargetType, VoteType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkHintAchievements, checkProofAchievements } from "@/lib/achievements";
import { requireVerifiedUser } from "@/lib/auth";
import { CONTENT_LIMITS, requiredBoundedText } from "@/lib/content-limits";
import { acknowledgeCitationDraft } from "@/lib/citation-draft-receipt";
import { ContentValidationError, EditSummaryValidationError, editSummaryValidationMessage, parseEditSummary, type FormFeedbackState } from "@/lib/form-feedback";
import { prisma } from "@/lib/db";
import {
  assertTranslationWikiLinksPreserved,
  syncInternalLinks,
  TranslationWikiLinksPreservedError
} from "@/lib/internal-links";
import { createNotification, notifyProblemAuthor } from "@/lib/notifications";
import { canDeleteSolution, canEditProofComment, canEditSolution } from "@/lib/permissions";
import { assertRateLimit, isRateLimitError } from "@/lib/rate-limit";
import { contentLanguageViewHref } from "@/lib/translation-routing";
import { acquireTransactionLock } from "@/lib/transaction-lock";
import { displayNameForUser } from "@/lib/user-display";
import { editableContentLanguage, requireActiveContentLanguage } from "@/lib/languages";

async function renderMarkdownContent(markdown: string) {
  const { renderMarkdown } = await import("@/lib/markdown");
  return renderMarkdown(markdown);
}

export async function createProofAction(problemId: number, problemSlug: string, formData: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`proof:${user.id}`, 6, 60_000);
  const bodyMarkdown = String(formData.get("bodyMarkdown") ?? "").trim();
  if (!bodyMarkdown) throw new ContentValidationError("empty-solution");
  if (bodyMarkdown.length > CONTENT_LIMITS.markdown) throw new ContentValidationError("long-solution");
  const language = requireActiveContentLanguage(formData.get("language"));
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { slug: true, language: true }
  });
  if (!problem || problem.slug !== problemSlug) {
    throw new Error("Problem not found.");
  }

  const bodyHtml = await renderMarkdownContent(bodyMarkdown);
  await prisma.$transaction(async (tx) => {
    const proof = await tx.problemProof.create({
      data: {
        problemId,
        authorId: user.id,
        language,
        bodyMarkdown,
        bodyHtml
      }
    });
    await syncInternalLinks(SourceType.PROOF, proof.id, bodyMarkdown, tx, language);
  });

  revalidatePath(`/problems/${problemSlug}`);
  await checkProofAchievements(user.id);
  await notifyProblemAuthor({
    problemId,
    actorId: user.id,
    type: NotificationType.PROOF_ADDED,
    title: "New solution on your problem",
    body: `${displayNameForUser(user)} added a solution.`,
    href: `/problems/${problemSlug}`
  });
  redirect(contentLanguageViewHref("/problems", problemSlug, problem.language) as Route);
}

export async function createProofFormAction(
  problemId: number, problemSlug: string, locale: "fr" | "en", _state: FormFeedbackState, formData: FormData
): Promise<FormFeedbackState> {
  try {
    await createProofAction(problemId, problemSlug, formData);
    return { error: "" };
  } catch (error) {
    if (error instanceof ContentValidationError) {
      return { error: error.reason === "empty-solution"
        ? (locale === "fr" ? "Écrivez votre solution avant de la publier." : "Write your solution before publishing it.")
        : (locale === "fr" ? "La solution ne doit pas dépasser 60 000 caractères. Votre saisie est conservée." : "The solution must not exceed 60,000 characters. Your text has been preserved.") };
    }
    if (isRateLimitError(error)) return { error: locale === "fr"
      ? "Vous publiez trop rapidement. Patientez un instant puis réessayez ; votre saisie est conservée."
      : "You are posting too quickly. Wait a moment and try again; your text has been preserved." };
    throw error; // Keep authentication and successful-publication redirects intact.
  }
}

export async function translateProofAction(
  problemId: number,
  problemSlug: string,
  sourceProofId: number,
  formData: FormData
) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`proof:translate:${user.id}`, 6, 60_000);
  const bodyMarkdown = requiredBoundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.markdown, "Solution");

  const [problem, sourceProof] = await Promise.all([
    prisma.problem.findUnique({
      where: { id: problemId },
      select: { id: true, slug: true, title: true, language: true, translationGroupId: true }
    }),
    prisma.problemProof.findUnique({
      where: { id: sourceProofId },
      select: {
        id: true,
        problemId: true,
        authorId: true,
        language: true,
        translationGroupId: true,
        bodyMarkdown: true,
        createdAt: true,
        problem: { select: { translationGroupId: true } }
      }
    })
  ]);
  if (!problem || problem.slug !== problemSlug) throw new Error("Problem not found.");
  if (
    !sourceProof
    || sourceProof.problemId === problem.id
    || sourceProof.language === problem.language
    || sourceProof.problem.translationGroupId !== problem.translationGroupId
  ) {
    throw new Error("Source solution not found.");
  }

  const bodyHtml = await renderMarkdownContent(bodyMarkdown);
  let translatedProof;
  try {
    translatedProof = await prisma.$transaction(async (tx) => {
      await acquireTransactionLock(tx, `proof-translation:${sourceProof.translationGroupId}:${problem.id}`);
      const existingTranslation = await tx.problemProof.findUnique({
        where: {
          translationGroupId_problemId: {
            translationGroupId: sourceProof.translationGroupId,
            problemId: problem.id
          }
        },
        select: { id: true }
      });
      if (existingTranslation) throw new Error("This solution has already been translated for this problem.");

      await assertTranslationWikiLinksPreserved(
        sourceProof.bodyMarkdown,
        bodyMarkdown,
        sourceProof.language,
        problem.language,
        tx
      );
      const created = await tx.problemProof.create({
        data: {
          translationGroupId: sourceProof.translationGroupId,
          problemId: problem.id,
          authorId: sourceProof.authorId,
          translatedFromProofId: sourceProof.id,
          translatedById: sourceProof.authorId === user.id ? null : user.id,
          language: problem.language,
          bodyMarkdown,
          bodyHtml,
          createdAt: sourceProof.createdAt
        }
      });
      await syncInternalLinks(SourceType.PROOF, created.id, bodyMarkdown, tx, problem.language);
      return created;
    });
  } catch (error) {
    if (error instanceof TranslationWikiLinksPreservedError) {
      const returnHref = contentLanguageViewHref("/problems", problem.slug, problem.language);
      const separator = returnHref.includes("?") ? "&" : "?";
      redirect(
        `${returnHref}${separator}translateSolution=${sourceProof.id}&solutionTranslationError=links#translate-solution` as Route
      );
    }
    throw error;
  }

  if (sourceProof.authorId !== user.id) {
    await createNotification({
      userId: sourceProof.authorId,
      actorId: user.id,
      type: NotificationType.PROOF_ADDED,
      title: "Your solution was translated",
      body: `${displayNameForUser(user)} translated your solution to "${problem.title}".`,
      href: `/problems/${problem.slug}#solution-${translatedProof.id}`
    });
  }

  revalidatePath(`/problems/${problem.slug}`);
  revalidatePath("/users");
  revalidatePath(`/profile/${user.profileSlug}`);
  redirect(contentLanguageViewHref("/problems", problem.slug, problem.language) as Route);
}

export type SolutionHintActionState = {
  error: "required" | "too-long" | null;
};

export async function saveSolutionHintAction(
  problemId: number,
  proofId: number,
  _state: SolutionHintActionState,
  formData: FormData
): Promise<SolutionHintActionState> {
  const submittedBody = formData.get("bodyMarkdown");
  const bodyMarkdown = typeof submittedBody === "string" ? submittedBody.trim() : "";
  if (!bodyMarkdown) return { error: "required" };
  if (bodyMarkdown.length > CONTENT_LIMITS.discussionPost) return { error: "too-long" };

  const user = await requireVerifiedUser();
  await assertRateLimit(`solution-hint:${user.id}`, 12, 60_000);
  const bodyHtml = await renderMarkdownContent(bodyMarkdown);

  let createdHint = false;
  const problem = await prisma.$transaction(async (tx) => {
    await acquireTransactionLock(tx, `solution-hint:${proofId}`);
    const proof = await tx.problemProof.findFirst({
      where: {
        id: proofId,
        problemId,
        OR: [{ authorId: user.id }, { translatedById: user.id }]
      },
      select: {
        id: true,
        problem: { select: { id: true, slug: true, title: true, language: true, translationGroupId: true } }
      }
    });
    if (!proof) throw new Error("Solution not found.");

    const solvedAttempt = await tx.problemAttempt.findFirst({
      where: {
        userId: user.id,
        status: "SOLVED",
        problem: { translationGroupId: proof.problem.translationGroupId }
      },
      select: { id: true }
    });
    if (!solvedAttempt) throw new Error("Solve this problem before adding a hint for your solution.");

    const existingHint = await tx.problemHint.findUnique({ where: { proofId: proof.id } });
    createdHint = !existingHint;
    if (existingHint) {
      if (existingHint.authorId !== user.id && existingHint.translatedById !== user.id) {
        throw new Error("You cannot edit this hint.");
      }
      await tx.problemHint.update({
        where: { id: existingHint.id },
        data: { bodyMarkdown, bodyHtml }
      });
    } else {
      const lastHint = await tx.problemHint.findFirst({
        where: { problemId: proof.problem.id },
        orderBy: { position: "desc" },
        select: { position: true }
      });
      await tx.problemHint.create({
        data: {
          problemId: proof.problem.id,
          proofId: proof.id,
          authorId: user.id,
          bodyMarkdown,
          bodyHtml,
          position: (lastHint?.position ?? -1) + 1
        }
      });
    }
    return proof.problem;
  });

  await checkHintAchievements(user.id);
  if (createdHint) {
    await notifyProblemAuthor({
      problemId: problem.id,
      actorId: user.id,
      type: NotificationType.HINT_ADDED,
      title: "New hint on your problem",
      body: `${displayNameForUser(user)} added a hint to "${problem.title}".`,
      href: `/problems/${problem.slug}#problem-hints`
    });
  }
  revalidatePath(`/problems/${problem.slug}`);
  const problemHref = contentLanguageViewHref("/problems", problem.slug, problem.language);
  const separator = problemHref.includes("?") ? "&" : "?";
  redirect(`${problemHref}${separator}hint=saved&hintProof=${proofId}#solution-hint` as Route);
}

export async function updateProofAction(proofId: number, problemSlug: string, formData: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`proof:update:${user.id}`, 20, 60_000);
  const bodyMarkdown = String(formData.get("bodyMarkdown") ?? "").trim();
  if (!bodyMarkdown) throw new ContentValidationError("empty-solution");
  if (bodyMarkdown.length > CONTENT_LIMITS.markdown) throw new ContentValidationError("long-solution");
  const editSummary = parseEditSummary(formData.get("editSummary"));

  const proof = await prisma.problemProof.findUnique({
    where: { id: proofId },
    select: { authorId: true, translatedById: true, language: true, problem: { select: { slug: true, language: true, title: true } } }
  });
  if (!proof || proof.problem.slug !== problemSlug) {
    throw new Error("Solution not found.");
  }
  if (!canEditSolution(user, proof)) {
    throw new Error("You cannot edit this solution.");
  }
  const language = editableContentLanguage(formData.get("language"), proof.language);

  const bodyHtml = await renderMarkdownContent(bodyMarkdown);
  await prisma.$transaction(async (tx) => {
    await acquireTransactionLock(tx, `proof-edit:${proofId}`);
    const current = await tx.problemProof.findUnique({ where: { id: proofId } });
    if (!current || !canEditSolution(user, current)) throw new Error("You cannot edit this solution.");
    if (current.bodyMarkdown === bodyMarkdown && current.language === language) return;
    await tx.problemProof.update({
      where: { id: proofId },
      data: { bodyMarkdown, bodyHtml, language }
    });
    await tx.pageRevision.create({ data: {
      pageType: SourceType.PROOF,
      pageId: proofId,
      markdown: bodyMarkdown,
      editedById: user.id,
      editSummary: editSummary || null
    } });
    await syncInternalLinks(SourceType.PROOF, proofId, bodyMarkdown, tx, language);
    await notifyContentEdit(tx, {
      kind: "solution", actorId: user.id, actorName: displayNameForUser(user),
      creatorId: current.authorId, contentTitle: proof.problem.title,
      href: `/problems/${proof.problem.slug}/proofs/${proofId}/discussion?history=1#solution-edit-history`
    });
  });

  revalidatePath("/", "layout");
  revalidatePath(`/problems/${problemSlug}`);
  revalidatePath(`/problems/${problemSlug}/proofs/${proofId}/discussion`);
  await acknowledgeCitationDraft(formData);
  redirect(contentLanguageViewHref("/problems", problemSlug, proof.problem.language) as Route);
}

export async function updateProofFormAction(
  proofId: number, problemSlug: string, locale: "fr" | "en", _state: FormFeedbackState, formData: FormData
): Promise<FormFeedbackState> {
  try {
    await updateProofAction(proofId, problemSlug, formData);
    return { error: "" };
  } catch (error) {
    if (error instanceof EditSummaryValidationError) return { error: editSummaryValidationMessage(locale) };
    if (error instanceof ContentValidationError) return { error: error.reason === "empty-solution"
      ? (locale === "fr" ? "La solution ne peut pas être vide. Votre saisie est conservée." : "The solution cannot be empty. Your input has been preserved.")
      : (locale === "fr" ? "La solution ne doit pas dépasser 60 000 caractères. Votre saisie est conservée." : "The solution must not exceed 60,000 characters. Your input has been preserved.") };
    if (isRateLimitError(error)) return { error: locale === "fr"
      ? "Patientez un instant puis réessayez ; votre saisie est conservée."
      : "Wait a moment and try again; your input has been preserved." };
    throw error;
  }
}

export async function deleteProofAction(proofId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`proof:delete:${user.id}`, 10, 60_000);

  const proof = await prisma.problemProof.findUnique({
    where: { id: proofId },
    select: { authorId: true, translatedById: true, problem: { select: { slug: true, language: true } } }
  });
  if (!proof || proof.problem.slug !== problemSlug) {
    throw new Error("Solution not found.");
  }
  if (!canDeleteSolution(user, proof)) {
    throw new Error("You cannot delete this solution.");
  }

  await prisma.$transaction([
    prisma.vote.deleteMany({ where: { targetType: TargetType.PROOF, targetId: proofId } }),
    prisma.pageRevision.deleteMany({ where: { pageType: SourceType.PROOF, pageId: proofId } }),
    prisma.internalLink.deleteMany({ where: { sourceType: SourceType.PROOF, sourceId: proofId } }),
    prisma.problemProof.delete({ where: { id: proofId } })
  ]);

  revalidatePath(`/problems/${problemSlug}`);
  redirect(contentLanguageViewHref("/problems", problemSlug, proof.problem.language) as Route);
}

export async function voteProofAction(proofId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`vote:${user.id}`, 120, 60_000);
  const proof = await prisma.problemProof.findUnique({
    where: { id: proofId },
    select: { authorId: true, translatedById: true, problem: { select: { slug: true, title: true } } }
  });
  if (!proof || proof.problem.slug !== problemSlug) {
    throw new Error("Solution not found.");
  }
  if (proof.authorId === user.id || proof.translatedById === user.id) {
    revalidatePath(`/problems/${problemSlug}`);
    return;
  }

  const key = {
    userId: user.id,
    targetType: TargetType.PROOF,
    targetId: proofId
  };
  const existing = await prisma.vote.findUnique({
    where: { userId_targetType_targetId: key }
  });

  if (existing) {
    await prisma.vote.delete({ where: { userId_targetType_targetId: key } });
  } else {
    await prisma.vote.create({ data: { ...key, voteType: VoteType.UP } });
    await createNotification({
      userId: proof.authorId,
      actorId: user.id,
      type: NotificationType.SOLUTION_VOTED,
      title: "Your solution received a useful vote",
      body: `${displayNameForUser(user)} marked your solution to "${proof.problem.title}" as useful.`,
      href: `/problems/${problemSlug}`
    });
  }

  revalidatePath(`/problems/${problemSlug}`);
}

export async function createProofCommentAction(proofId: number, problemSlug: string, formData: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`proof-comment:${user.id}`, 12, 60_000);
  const bodyMarkdown = requiredBoundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.discussionPost, "Comment");
  const language = requireActiveContentLanguage(formData.get("language"));
  const proof = await prisma.problemProof.findFirst({
    where: { id: proofId, problem: { OR: [{ slug: problemSlug }, { slugRedirects: { some: { sourceSlug: problemSlug } } }] } },
    select: {
      authorId: true,
      translatedById: true,
      problem: { select: { slug: true, title: true } }
    }
  });
  if (!proof) {
    throw new Error("Solution not found.");
  }

  const renamed = problemSlug !== proof.problem.slug;
  problemSlug = proof.problem.slug;
  const parent = await resolveDiscussionReply({ kind: "proof", id: proofId }, formData.get("parentId"), user);
  const data = {
    parentId: parent?.id,
    proofId,
    authorId: user.id,
    language,
    bodyMarkdown,
    bodyHtml: await renderMarkdownContent(bodyMarkdown)
  };
  const create = (submissionKey?: string) => prisma.proofComment.create({
    data: { ...data, submissionKey }, select: { id: true }
  });
  const comment = formData.has("submissionKey")
    ? await saveDiscussionOnce({ kind: "proof", id: proofId }, user.id, formData, create)
    : { ...await create(), created: true };

  const discussionHref = `/problems/${problemSlug}/proofs/${proofId}/discussion`;
  if (comment.created) {
    await notifyDiscussionFollowers({
      target: { kind: "proof", id: proofId },
      replyToAuthorId: parent?.authorId,
      authorIds: [proof.authorId, proof.translatedById].filter((id): id is number => id !== null),
      actorId: user.id,
      actorName: displayNameForUser(user),
      contentTitle: proof.problem.title,
      href: `${discussionHref}#comment-${comment.id}`
    });
  }

  revalidatePath(`/problems/${problemSlug}`);
  revalidatePath(discussionHref);
  if (parent || formData.has("editorDraftReceipt")) await acknowledgeCitationDraft(formData);
  if (renamed) redirect(`${discussionHref}#comment-${comment.id}` as Route);
  return comment.id;
}

export async function updateProofCommentAction(commentId: number, problemSlug: string, formData: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`proof-comment:update:${user.id}`, 30, 60_000);
  const bodyMarkdown = requiredBoundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.discussionPost, "Comment");
  const comment = await prisma.proofComment.findFirst({
    where: { id: commentId, deletedAt: null, proof: { problem: { OR: [{ slug: problemSlug }, { slugRedirects: { some: { sourceSlug: problemSlug } } }] } } },
    select: { id: true, authorId: true, proofId: true, proof: { select: { problem: { select: { slug: true } } } } }
  });
  if (!comment) throw new Error("Comment not found.");
  await resolveDiscussionReply({ kind: "proof", id: comment.proofId }, null, user);
  if (!canEditProofComment(user, comment)) {
    throw new Error("You cannot edit this comment.");
  }

  await prisma.proofComment.update({
    where: { id: comment.id },
    data: {
      bodyMarkdown,
      bodyHtml: await renderMarkdownContent(bodyMarkdown),
      editedAt: new Date()
    }
  });
  if (formData.has("editorDraftReceipt")) await acknowledgeCitationDraft(formData);

  const canonicalSlug = comment.proof.problem.slug;
  const discussionHref = `/problems/${canonicalSlug}/proofs/${comment.proofId}/discussion`;
  revalidatePath(`/problems/${canonicalSlug}`);
  revalidatePath(discussionHref);
  if (canonicalSlug !== problemSlug) redirect(discussionHref as Route);
}

export async function deleteProofCommentAction(commentId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`proof-comment:delete:${user.id}`, 30, 60_000);
  const comment = await prisma.proofComment.findFirst({
    where: { id: commentId, deletedAt: null, proof: { problem: { OR: [{ slug: problemSlug }, { slugRedirects: { some: { sourceSlug: problemSlug } } }] } } },
    select: { id: true, authorId: true, proofId: true, proof: { select: { problem: { select: { slug: true } } } } }
  });
  if (!comment) throw new Error("Comment not found.");
  await resolveDiscussionReply({ kind: "proof", id: comment.proofId }, null, user);
  if (!canEditProofComment(user, comment)) {
    throw new Error("You cannot delete this comment.");
  }

  await prisma.proofComment.update({
    where: { id: comment.id },
    data: { deletedAt: new Date() }
  });

  const canonicalSlug = comment.proof.problem.slug;
  const discussionHref = `/problems/${canonicalSlug}/proofs/${comment.proofId}/discussion`;
  revalidatePath(`/problems/${canonicalSlug}`);
  revalidatePath(discussionHref);
  if (canonicalSlug !== problemSlug) redirect(discussionHref as Route);
}
