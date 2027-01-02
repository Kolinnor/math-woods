"use server";

import { toggleProblemFavoriteWithNotification } from "@/lib/problem-favorite-notifications";

import { assertProblemClassification, ProblemClassificationError } from "@/lib/problem-create-validation";
export type { ProblemCreateMissingField } from "@/lib/problem-create-validation";
import type { ProblemCreateMissingField } from "@/lib/problem-create-validation";
import { ConceptLinkReminderError } from "@/lib/problem-link-reminder";
import { submittedAdditionalConceptLinks } from "@/lib/additional-concept-links";

import { contentHistory, contentWithHistory, submittedContentHistory, historyFormData } from "@/lib/content-history";
import { EditSummaryValidationError, editSummaryValidationMessage, parseEditSummary } from "@/lib/form-feedback";
import { getInterfaceLocale } from "@/lib/i18n/server";

import { notifyDiscussionFollowers } from "@/lib/discussion-follows";
import { resolveDiscussionReply } from "@/lib/discussion-replies";
import { saveDiscussionOnce } from "@/lib/discussion-submission";

import type { Route } from "next";
import {
  AttemptStatus,
  ConceptStatus,
  NotificationType,
  PostType,
  ProblemStatus,
  RecommendationEventType,
  ProblemVerificationMode,
  Prisma,
  QualityStatus,
  MathDomain,
  SourceType,
  TargetType,
  VoteType
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { LIKE_PROMPT_COOKIE, LIKE_PROMPT_COOKIE_MAX_AGE_SECONDS, shouldPromptLikeAfterSolve } from "@/lib/problem-like-prompt";
import {
  checkHintAchievements,
  checkProblemSolvedByOthersAchievements,
  checkSolveAchievements
} from "@/lib/achievements";
import { requireVerifiedUser } from "@/lib/auth";
import { unlockDate } from "@/lib/attempts";
import { prisma } from "@/lib/db";
import { GUIDED_EXERCISE_TOGGLE_FIELD, GuidedExerciseValidationError, parseGuidedExerciseForm } from "@/lib/guided-exercises";
import { boundedText, CONTENT_LIMITS, optionalBoundedText, requiredBoundedText } from "@/lib/content-limits";
import { assertDailyContentCreationQuota } from "@/lib/content-creation-quota";
import { contentParticipantIds } from "@/lib/content-participants";
import { MAX_CONCEPT_EXERCISES } from "@/lib/concept-exercises";
import {
  buildConceptRevisionSnapshot,
  conceptRevisionSnapshotInclude,
  conceptRevisionSnapshotJson,
  type ConceptSnapshotSource
} from "@/lib/concept-revisions";
import {
  parseProblemTranslationTaskKey,
  problemTranslationTaskTargetLanguage
} from "@/lib/contribution-tasks";
import {
  assertTranslationWikiLinksPreserved,
  syncInternalLinks,
  TranslationWikiLinksPreservedError
} from "@/lib/internal-links";
import { canEditExploration } from "@/lib/explorations";
import {
  createNotification,
  insertNotification,
  notifyAdminsOfProblemDeletion,
  notifyAdminsOfProblemEditProposal,
  notifyConceptAuthor,
  notifyOwnerOfSiteActivity,
  notifyProblemAuthor,
  notifyProblemEditSubscribers
} from "@/lib/notifications";
import {
  editableContentLanguage,
  parseTranslationGroupId,
  requireActiveContentLanguage
} from "@/lib/languages";
import { problemCreationNotificationCopy } from "@/lib/problem-creation-notifications";
import { parseProblemDomains, syncProblemDomains } from "@/lib/problem-domains";
import { normalizeProblemOrigin } from "@/lib/problem-origin";
import { submittedProblemCitations, parseProblemCitations, mergeProblemCitations, translatedProblemCitations, preserveHiddenCitations, visibleProblemCitations } from "@/lib/problem-citations";
import { canRevealProblemCitations } from "@/lib/problem-citation-access";
import { syncProblemCitations, validateProblemCitations } from "@/lib/problem-citations-db";
import { acknowledgeCitationDraft } from "@/lib/citation-draft-receipt";
import { parseKnownProblemSourceId } from "@/lib/known-problem-sources";
import { linkSpecificProblem, parseProblemRelationGroups, syncProblemRelationGroups } from "@/lib/problem-relations";
import {
  PROBLEM_SNAPSHOT_FIELD_LABELS,
  buildProblemRevisionSnapshot,
  changedProblemSnapshotFields,
  mergeProblemRevisionSnapshots,
  parseProblemRevisionSnapshot,
  problemRevisionSnapshotJson,
  problemSnapshotRelationInput,
  problemSnapshotTagInput,
  type ProblemRevisionSnapshot
} from "@/lib/problem-revisions";
import {
  parseProblemVerificationMode,
  verificationMatches
} from "@/lib/problem-verification";
import { parseProblemDifficulty } from "@/lib/problems";
import { recalculateProblemDifficulty } from "@/lib/problem-difficulty-votes";
import { canonicalProblemHintPositions } from "@/lib/problem-hints";
import { parseProblemStyles } from "@/lib/problem-styles";
import { parseContributorQualityStatus } from "@/lib/quality";
import { assertRateLimit } from "@/lib/rate-limit";
import { recordRecommendationOutcomeIfRelevant } from "@/lib/recommendation-events";
import {
  canArchiveProblem,
  canDowngradeProblemQualityStatus,
  canEditDiscussionPost,
  canEditVerificationMessage,
  canEditProblem,
  canProposeProblemEdit,
  canJoinVerificationDiscussion,
  canReviewProblemVerification,
  canReviewProblem,
  canRollbackProblem,
  canSetProblemQualityStatus,
  canTransferProblemAttribution,
  canUseAdminTools
} from "@/lib/permissions";
import { canPublishProblemEditForProblem } from "@/lib/problem-edit-access";
import { contestIsOpen } from "@/lib/problem-contests";
import { ensureSlug } from "@/lib/slug";
import { syncProblemSpoilerTags, syncProblemTags } from "@/lib/tags";
import { contentLanguageViewHref } from "@/lib/translation-routing";
import { translationLinkOverrideRequested } from "@/lib/translation-link-warning";
import { problemTranslationSharedChanges } from "@/lib/translation-properties";
import {
  assertTranslationTitleChanged,
  sameTranslationTitleOverrideRequested,
  SameTranslationTitleError
} from "@/lib/translation-title-guard";
import { latestProblemTextRevisionIdFromRevisions } from "@/lib/translation-text-revisions";
import { availableContentSlug, renamedContentSlug } from "@/lib/content-slug";
import { displayNameForUser } from "@/lib/user-display";
import {
  parseSelectedTranslationIds,
  TRANSLATED_HINT_BODY_PREFIX,
  TRANSLATED_PROOF_BODY_PREFIX,
  TRANSLATED_PROOF_HINT_BODY_PREFIX,
  translationBodyFieldName
} from "@/lib/translation-companions";
import { acquireTransactionLock } from "@/lib/transaction-lock";
import { conceptLinkReminderAcknowledged, needsConceptLinkReminder } from "@/lib/problem-link-reminder";

export type ProblemEditActionState =
  | { status: "idle" }
  | { status: "invalid"; error: string }
  | {
      status: "conflict";
      currentVersion: number;
      editorName: string | null;
      editedAt: string | null;
      conflictingFields: string[];
    };

class ProblemEditConflictError extends Error {
  constructor(
    readonly currentVersion: number,
    readonly conflictingFields: string[] = []
  ) {
    super("This problem changed while you were editing it.");
  }
}

const problemRevisionSnapshotInclude = {
  libraryReferences: { orderBy: { position: "asc" as const } },
  domains: { orderBy: { position: "asc" as const } },
  tags: { include: { tag: { select: { name: true, slug: true } } } },
  spoilerTags: { include: { tag: { select: { name: true, slug: true } } } },
  relatedGroups: {
    orderBy: { position: "asc" as const },
    include: {
      relations: {
        orderBy: { position: "asc" as const },
        include: { targetProblem: { select: { slug: true } } }
      }
    }
  }
} satisfies Prisma.ProblemInclude;

async function problemSnapshotSource(tx: Prisma.TransactionClient, problemId: number) {
  const problem = await tx.problem.findUnique({
    where: { id: problemId },
    include: problemRevisionSnapshotInclude
  });
  if (!problem) throw new Error("Problem not found.");
  return problem;
}

async function ensureProblemSnapshotRevision(
  tx: Prisma.TransactionClient,
  problem: Awaited<ReturnType<typeof problemSnapshotSource>>
) {
  const snapshot = buildProblemRevisionSnapshot(problem);
  const matchingRevision = await tx.pageRevision.findFirst({
    where: {
      pageType: SourceType.PROBLEM,
      pageId: problem.id,
      problemVersion: problem.version
    },
    orderBy: { id: "desc" }
  });
  if (matchingRevision?.problemSnapshot) return;

  const latestRevision = await tx.pageRevision.findFirst({
    where: { pageType: SourceType.PROBLEM, pageId: problem.id },
    orderBy: { id: "desc" }
  });
  if (problem.version === 1 && latestRevision && latestRevision.problemVersion === null) {
    await tx.pageRevision.update({
      where: { id: latestRevision.id },
      data: {
        problemVersion: problem.version,
        problemSnapshot: problemRevisionSnapshotJson(snapshot)
      }
    });
    return;
  }

  await tx.pageRevision.create({
    data: {
      pageType: SourceType.PROBLEM,
      pageId: problem.id,
      markdown: problem.bodyMarkdown,
      problemVersion: problem.version,
      problemSnapshot: problemRevisionSnapshotJson(snapshot),
      editSummary: "Problem state captured"
    }
  });
}

async function renderMarkdownContent(markdown: string) {
  const { renderMarkdown } = await import("@/lib/markdown");
  return renderMarkdown(markdown);
}

async function pinLatestConceptSnapshot(
  tx: Prisma.TransactionClient,
  concept: ConceptSnapshotSource
) {
  const latestRevision = await tx.pageRevision.findFirst({
    where: { pageType: SourceType.CONCEPT, pageId: concept.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, conceptTitle: true, conceptKind: true, conceptSnapshot: true }
  });
  const snapshot = conceptRevisionSnapshotJson(buildConceptRevisionSnapshot(concept));

  if (!latestRevision) {
    await tx.pageRevision.create({
      data: {
        pageType: SourceType.CONCEPT,
        pageId: concept.id,
        markdown: concept.bodyMarkdown,
        conceptTitle: concept.title,
        conceptKind: concept.kind,
        conceptSnapshot: snapshot,
        editSummary: "Concept state captured"
      }
    });
    return;
  }

  if (
    latestRevision.conceptTitle === null ||
    latestRevision.conceptKind === null ||
    latestRevision.conceptSnapshot === null
  ) {
    await tx.pageRevision.update({
      where: { id: latestRevision.id },
      data: {
        ...(latestRevision.conceptTitle === null ? { conceptTitle: concept.title } : {}),
        ...(latestRevision.conceptKind === null ? { conceptKind: concept.kind } : {}),
        ...(latestRevision.conceptSnapshot === null ? { conceptSnapshot: snapshot } : {})
      }
    });
  }
}

async function linkNewExerciseToConceptFamily(
  tx: Prisma.TransactionClient,
  {
    conceptSlug,
    problem,
    userId
  }: {
    conceptSlug: string;
    problem: { id: number; isExercise: boolean; listed: boolean; status: ProblemStatus; title: string };
    userId: number;
  }
) {
  if (!conceptSlug || !problem.isExercise || !problem.listed || problem.status !== ProblemStatus.PUBLISHED) {
    return null;
  }

  const requestedConcept = await tx.concept.findUnique({
    where: { slug: conceptSlug },
    select: { id: true, translationGroupId: true }
  });
  if (!requestedConcept) return null;

  await acquireTransactionLock(tx, `concept-family:${requestedConcept.translationGroupId}`);
  const concepts = await tx.concept.findMany({
    where: {
      translationGroupId: requestedConcept.translationGroupId,
      status: { not: ConceptStatus.MISSING }
    },
    include: conceptRevisionSnapshotInclude
  });
  const target = concepts.find((concept) => concept.id === requestedConcept.id);
  if (!target || target.practiceExercises.length >= MAX_CONCEPT_EXERCISES) return null;

  const linkedSlugs: string[] = [];
  for (const concept of concepts) {
    if (
      concept.practiceExercises.length >= MAX_CONCEPT_EXERCISES ||
      concept.practiceExercises.some(({ problemId }) => problemId === problem.id)
    ) {
      continue;
    }

    await pinLatestConceptSnapshot(tx, concept);
    const position = concept.practiceExercises.reduce(
      (maximum, exercise) => Math.max(maximum, exercise.position),
      -1
    ) + 1;
    await tx.conceptExercise.create({
      data: { conceptId: concept.id, problemId: problem.id, position }
    });
    await tx.concept.update({
      where: { id: concept.id },
      data: { lastEditedById: userId }
    });
    const updated = await tx.concept.findUniqueOrThrow({
      where: { id: concept.id },
      include: conceptRevisionSnapshotInclude
    });
    await tx.pageRevision.create({
      data: {
        pageType: SourceType.CONCEPT,
        pageId: updated.id,
        markdown: updated.bodyMarkdown,
        conceptTitle: updated.title,
        conceptKind: updated.kind,
        conceptSnapshot: conceptRevisionSnapshotJson(buildConceptRevisionSnapshot(updated)),
        editedById: userId,
        editSummary: `Added exercise "${problem.title}"`
      }
    });
    linkedSlugs.push(updated.slug);
  }

  return linkedSlugs.includes(target.slug)
    ? { id: target.id, slug: target.slug, title: target.title, linkedSlugs }
    : null;
}

function intField(value: FormDataEntryValue | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

function mergedAttemptStatus(left: AttemptStatus, right: AttemptStatus) {
  const rank: Record<AttemptStatus, number> = {
    STARTED: 0,
    BLOCKED: 1,
    REVIEW_LATER: 2,
    SOLVED: 3
  };
  return rank[right] > rank[left] ? right : left;
}

function problemEditNotificationBody({
  actorName,
  title,
  changedFields,
  editSummary
}: {
  actorName: string;
  title: string;
  changedFields: string[];
  editSummary: string;
}) {
  const changed = changedFields.length ? ` Changed: ${changedFields.join(", ")}.` : "";
  const summary = editSummary && editSummary !== "Problem edited" ? ` Summary: ${editSummary}.` : "";
  return `${actorName} edited "${title}".${changed}${summary}`;
}

async function requireProblemHintEditor(problemId: number) {
  const user = await requireVerifiedUser();
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { id: true, authorId: true, slug: true, title: true, language: true, translationGroupId: true }
  });
  if (!problem) throw new Error("Problem not found.");
  if (!(await canPublishProblemEditForProblem(user, problem))) {
    throw new Error("You cannot edit hints for this problem directly.");
  }
  await assertRateLimit(`problem-hint:${user.id}`, 60, 60_000);
  return { problem, user };
}

async function revalidateProblemHintFamily(translationGroupId: string) {
  const problems = await prisma.problem.findMany({
    where: { translationGroupId },
    select: { slug: true }
  });
  for (const problem of problems) {
    revalidatePath(`/problems/${problem.slug}`);
    revalidatePath(`/problems/${problem.slug}/edit`);
  }
}

async function hintSolutionGroup(formData: FormData, problemGroupId: string) {
  const value = formData.get("solutionGroupId");
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !(await prisma.problemProof.findFirst({
    where: { translationGroupId: value, problem: { translationGroupId: problemGroupId } },
    select: { id: true }
  }))) throw new Error("Solution not found on this problem.");
  return value;
}

async function createProblemHint(
  problemId: number,
  formData: FormData
) {
  const { problem, user } = await requireProblemHintEditor(problemId);
  const bodyMarkdown = requiredBoundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.discussionPost, "Hint");
  const lastHint = await prisma.problemHint.findFirst({
    where: { problemId },
    orderBy: { position: "desc" },
    select: { position: true }
  });
  const sourceHintId = Number(formData.get("sourceHintId"));
  const nextPosition = (lastHint?.position ?? -1) + 1;
  let position = intField(formData.get("position") ?? String(nextPosition), nextPosition);
  let translationGroupId: string | undefined;
  let translatedSourceHint: { id: number; authorId: number | null; solutionGroupId: string | null } | null = null;
  if (Number.isInteger(sourceHintId) && sourceHintId > 0) {
    const sourceHint = await prisma.problemHint.findFirst({
      where: {
        id: sourceHintId,
        problem: { translationGroupId: problem.translationGroupId }
      },
      select: {
        id: true,
        position: true,
        translationGroupId: true,
        translatedFromHintId: true,
        solutionGroupId: true,
        authorId: true
      }
    });
    if (!sourceHint) throw new Error("Source hint not found.");
    const existingTranslation = await prisma.problemHint.findFirst({
      where: { problemId, translationGroupId: sourceHint.translationGroupId },
      select: { id: true }
    });
    if (existingTranslation) throw new Error("This hint already has a translation on this problem.");
    const familyHints = await prisma.problemHint.findMany({
      where: { translationGroupId: sourceHint.translationGroupId },
      select: {
        id: true,
        position: true,
        translationGroupId: true,
        translatedFromHintId: true
      }
    });
    position = canonicalProblemHintPositions(familyHints).get(sourceHint.translationGroupId) ?? sourceHint.position;
    translationGroupId = sourceHint.translationGroupId;
    translatedSourceHint = sourceHint;
  }

  await prisma.problemHint.create({
    data: {
      problemId,
      authorId: translatedSourceHint?.authorId ?? user.id,
      solutionGroupId: translatedSourceHint
        ? translatedSourceHint.solutionGroupId
        : await hintSolutionGroup(formData, problem.translationGroupId),
      bodyMarkdown,
      bodyHtml: await renderMarkdownContent(bodyMarkdown),
      position,
      ...(translationGroupId
        ? {
            translationGroupId,
            translatedFromHintId: translatedSourceHint?.id,
            translatedById: translatedSourceHint?.authorId === user.id ? null : user.id
          }
        : {})
    }
  });

  await revalidateProblemHintFamily(problem.translationGroupId);
  // A translated hint is not new content for the author: only original hints notify.
  if (!translatedSourceHint) {
    await notifyProblemAuthor({
      problemId,
      actorId: user.id,
      type: NotificationType.HINT_ADDED,
      title: "New hint on your problem",
      body: `${displayNameForUser(user)} added a hint to "${problem.title}".`,
      href: `/problems/${problem.slug}#problem-hints`
    });
  }
  return problem;
}

export async function createProblemHintAction(problemId: number, problemSlug: string, formData: FormData) {
  await createProblemHint(problemId, formData);
  redirect(`/problems/${problemSlug}/edit?hints=created` as Route);
}

export async function createProblemHintFromProblemAction(problemId: number, formData: FormData) {
  await createProblemHint(problemId, formData);
}

export async function updateProblemHintAction(hintId: number, problemSlug: string, formData: FormData) {
  const hint = await prisma.problemHint.findUnique({
    where: { id: hintId },
    select: { problemId: true, translationGroupId: true }
  });
  if (!hint) throw new Error("Hint not found.");
  const { problem } = await requireProblemHintEditor(hint.problemId);
  const bodyMarkdown = requiredBoundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.discussionPost, "Hint");

  const bodyHtml = await renderMarkdownContent(bodyMarkdown);
  const position = intField(formData.get("position"), 0);
  const solutionGroupId = formData.has("solutionGroupId")
    ? await hintSolutionGroup(formData, problem.translationGroupId)
    : undefined;
  await prisma.$transaction(async (tx) => {
    // A solution author's personal hint always belongs to that solution,
    // including when it has been translated separately.
    if (solutionGroupId !== undefined && await tx.problemHint.findFirst({
      where: { translationGroupId: hint.translationGroupId, proofId: { not: null } },
      select: { id: true }
    })) throw new Error("A solution hint cannot be reassigned.");
    await tx.problemHint.update({
      where: { id: hintId },
      data: { bodyMarkdown, bodyHtml }
    });
    await tx.problemHint.updateMany({
      where: { translationGroupId: hint.translationGroupId },
      data: { position, solutionGroupId }
    });
  });

  await revalidateProblemHintFamily(problem.translationGroupId);
  redirect(`/problems/${problemSlug}/edit?hints=updated` as Route);
}

export async function deleteProblemHintAction(hintId: number, problemSlug: string) {
  const hint = await prisma.problemHint.findUnique({
    where: { id: hintId },
    select: { problemId: true }
  });
  if (!hint) throw new Error("Hint not found.");
  const { problem } = await requireProblemHintEditor(hint.problemId);
  await prisma.problemHint.delete({ where: { id: hintId } });

  await revalidateProblemHintFamily(problem.translationGroupId);
  redirect(`/problems/${problemSlug}/edit?hints=deleted` as Route);
}

export async function createProblemAction(formData: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:create:${user.id}`, 5, 60_000);
  const title = boundedText(formData.get("title"), CONTENT_LIMITS.problemTitle, "Title") || "Untitled problem";
  const language = requireActiveContentLanguage(formData.get("language"));
  const translationGroupId = parseTranslationGroupId(formData.get("translationGroupId"));
  // A parsed translation group is checked against its source below before any write.
  if (!translationGroupId) assertProblemClassification(formData);
  const translationSourceSlug = ensureSlug(String(formData.get("translationSourceSlug") ?? ""), "");
  const contributionTask = parseProblemTranslationTaskKey(formData.get("contributionTask"));
  const allowMissingTranslationLinks = translationLinkOverrideRequested(formData);
  const allowSameTranslationTitle = sameTranslationTitleOverrideRequested(formData);
  const bodyMarkdown =
    boundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.markdown, "Statement") || "Statement to be written.";
  const history = submittedContentHistory(formData, undefined, true);
  const { additionalConceptSlugs, additionalConceptNotations } = submittedAdditionalConceptLinks(formData);
  const difficulty = parseProblemDifficulty(formData.get("difficulty"));
  const domains = parseProblemDomains(formData.getAll("domains"), formData.get("domain"), formData.getAll("domainSpoilers"));
  const domain = domains.find((item) => !item.spoiler)?.domain ?? MathDomain.OTHER;
  const origin = normalizeProblemOrigin(boundedText(formData.get("origin"), CONTENT_LIMITS.shortText, "Origin"));
  const originChapter = optionalBoundedText(formData.get("originChapter"), CONTENT_LIMITS.shortText, "Origin chapter");
  const originPage = optionalBoundedText(formData.get("originPage"), CONTENT_LIMITS.shortText, "Origin page");
  const originNote = optionalBoundedText(formData.get("originNote"), CONTENT_LIMITS.longNote, "Origin note");
  const requestedKnownSourceId = canUseAdminTools(user)
    ? parseKnownProblemSourceId(formData.get("knownSourceId"))
    : null;
  const submittedCitations = submittedProblemCitations(formData);
  const listed = formData.get("listed") === "on";
  const isExercise = formData.get("isExercise") === "on";
  const showRelatedProblems = formData.get("showRelatedProblems") === "on";
  const verificationMode = parseProblemVerificationMode(formData.get("verificationMode"));
  const verificationPrompt = optionalBoundedText(
    formData.get("verificationPrompt"),
    CONTENT_LIMITS.mediumText,
    "Verification prompt"
  );
  const verificationAnswer = optionalBoundedText(
    formData.get("verificationAnswer"),
    CONTENT_LIMITS.mediumText,
    "Verification answer"
  );
  const addToExplorationSlug = ensureSlug(
    String(formData.get("addToExplorationSlug") ?? formData.get("addToPlaylistSlug") ?? ""),
    ""
  );
  const parentProblemSlug = ensureSlug(String(formData.get("parentProblemSlug") ?? ""), "");
  const linkConceptSlug = translationGroupId
    ? ""
    : ensureSlug(String(formData.get("linkConceptSlug") ?? ""), "");
  const contestSlug = ensureSlug(String(formData.get("contestSlug") ?? ""), "");
  const qualityStatus = QualityStatus.UNREVIEWED;
  const styles = parseProblemStyles(formData.getAll("styles"));
  const isConjecture = formData.get("isConjecture") === "on";
  const relatedProblemGroups = boundedText(
    formData.get("relatedProblemGroups"),
    CONTENT_LIMITS.relationGroups,
    "Related problem groups"
  );
  const translatedHintIds = parseSelectedTranslationIds(formData.getAll("translateHintIds"));
  const translatedProofIds = parseSelectedTranslationIds(formData.getAll("translateProofIds"));
  const translatedProofHintIds = parseSelectedTranslationIds(formData.getAll("translateProofHintIds"));
  const translatedHintBodies = new Map(
    await Promise.all(
      translatedHintIds.map(async (sourceId) => {
        const markdown = requiredBoundedText(
          formData.get(translationBodyFieldName(TRANSLATED_HINT_BODY_PREFIX, sourceId)),
          CONTENT_LIMITS.discussionPost,
          "Translated hint"
        );
        return [sourceId, { markdown, html: await renderMarkdownContent(markdown) }] as const;
      })
    )
  );
  const translatedProofBodies = new Map(
    await Promise.all(
      translatedProofIds.map(async (sourceId) => {
        const markdown = requiredBoundedText(
          formData.get(translationBodyFieldName(TRANSLATED_PROOF_BODY_PREFIX, sourceId)),
          CONTENT_LIMITS.markdown,
          "Translated solution"
        );
        return [sourceId, { markdown, html: await renderMarkdownContent(markdown) }] as const;
      })
    )
  );
  const translatedProofHintBodies = new Map(
    await Promise.all(
      translatedProofHintIds.map(async (sourceId) => {
        const markdown = requiredBoundedText(
          formData.get(translationBodyFieldName(TRANSLATED_PROOF_HINT_BODY_PREFIX, sourceId)),
          CONTENT_LIMITS.discussionPost,
          "Translated solution hint"
        );
        return [sourceId, { markdown, html: await renderMarkdownContent(markdown) }] as const;
      })
    )
  );

  if (verificationMode === ProblemVerificationMode.SELF_CHECK && !verificationAnswer) {
    throw new Error("Short answer verification requires an expected answer.");
  }

  const translationSourceIdentity =
    translationGroupId && translationSourceSlug
      ? await prisma.problem.findFirst({
          where: { slug: translationSourceSlug, translationGroupId },
          select: { title: true }
        })
      : null;
  if (translationGroupId && !translationSourceIdentity) {
    throw new Error("The selected problem translation source does not belong to this translation group.");
  }
  if (translationSourceIdentity) {
    assertTranslationTitleChanged(translationSourceIdentity.title, title, allowSameTranslationTitle);
  }

  if (!translationSourceIdentity && needsConceptLinkReminder(bodyMarkdown, conceptLinkReminderAcknowledged(formData), {
    additionalConceptSlugs,
    linkedConcept: Boolean(linkConceptSlug)
  })) throw new ConceptLinkReminderError();

  const bodyHtml = await renderMarkdownContent(bodyMarkdown);
  // Guided mode is chosen once, when an original problem is created; translations inherit it.
  const guidedExerciseDraft =
    !translationGroupId && formData.get(GUIDED_EXERCISE_TOGGLE_FIELD) === "on"
      ? await parseGuidedExerciseForm(formData)
      : null;

  const problem = await prisma.$transaction(async (tx) => {
    await assertDailyContentCreationQuota(tx, user);
    if (translationGroupId) {
      const existingTranslation = await tx.problem.findFirst({
        where: { translationGroupId, language },
        select: { slug: true }
      });
      if (existingTranslation) {
        throw new Error("A problem translation already exists in this language.");
      }
    }
    const translationSource =
      translationGroupId && translationSourceSlug
        ? await tx.problem.findFirst({
            where: { slug: translationSourceSlug, translationGroupId },
            include: problemRevisionSnapshotInclude
          })
        : null;
    if (translationGroupId && !translationSource) {
      throw new Error("The selected problem translation source does not belong to this translation group.");
    }
    if (translationSource && !allowMissingTranslationLinks) {
      await assertTranslationWikiLinksPreserved(
        `${translationSource.bodyMarkdown}\n\n${translationSource.historyMarkdown ?? ""}`,
        `${bodyMarkdown}\n\n${history.historyMarkdown}`,
        translationSource.language,
        language,
        tx
      );
    }
    const originalProblem = translationGroupId
      ? await tx.problem.findFirst({
          where: { translationGroupId, translatedFromProblemId: null },
          orderBy: { createdAt: "asc" },
          include: problemRevisionSnapshotInclude
        })
      : null;
    const sharedProblem = originalProblem ?? translationSource;
    const sharedSnapshot = sharedProblem ? buildProblemRevisionSnapshot(sharedProblem) : null;
    const knownSourceId = sharedSnapshot?.knownSourceId ?? requestedKnownSourceId;
    if (knownSourceId) {
      const knownSource = await tx.knownProblemSource.findFirst({
        where: {
          id: knownSourceId,
          ...(sharedSnapshot?.knownSourceId === knownSourceId ? {} : { active: true })
        },
        select: { id: true }
      });
      if (!knownSource) throw new Error("The selected recognized source is unavailable.");
    }
    const effectiveVerificationMode = sharedSnapshot?.verificationMode ?? verificationMode;
    if (effectiveVerificationMode === ProblemVerificationMode.SELF_CHECK && !verificationAnswer) {
      throw new Error("Short answer verification requires a translated expected answer.");
    }
    const sourceRevisionId = translationSource
      ? latestProblemTextRevisionIdFromRevisions(await tx.pageRevision.findMany({
          where: { pageType: SourceType.PROBLEM, pageId: translationSource.id },
          orderBy: { id: "asc" },
          select: { id: true, markdown: true, problemSnapshot: true }
        }))
      : null;
    const slug = await availableContentSlug(tx, "problem", title, undefined, translationGroupId ? language : undefined);
    const created = await tx.problem.create({
      data: {
        slug,
        language,
        ...(translationGroupId ? { translationGroupId } : {}),
        ...(translationSource
          ? {
              translatedFromProblemId: translationSource.id,
              translatedFromRevisionId: sourceRevisionId
            }
          : {}),
        title,
        bodyMarkdown,
        ...history,
        additionalConceptSlugs,
        additionalConceptNotations,
        bodyHtml,
        difficulty: sharedSnapshot?.difficulty ?? difficulty,
        editorialDifficulty: sharedSnapshot?.difficulty ?? difficulty,
        domain: sharedSnapshot?.domains.find((item) => !item.spoiler)?.domain ?? domain,
        origin: normalizeProblemOrigin(sharedSnapshot?.origin ?? origin),
        originChapter: sharedSnapshot?.originChapter ?? originChapter,
        originPage: sharedSnapshot?.originPage ?? originPage,
        originNote: sharedSnapshot?.originNote ?? originNote,
        knownSourceId,
        license: sharedProblem?.license,
        listed: sharedSnapshot?.listed ?? listed,
        isExercise: sharedSnapshot?.isExercise ?? isExercise,
        isOriginal: sharedSnapshot?.isOriginal ?? formData.get("isOriginal") === "true",
        isConjecture: sharedSnapshot?.isConjecture ?? isConjecture,
        hasGuidedExercise: sharedProblem?.hasGuidedExercise ?? Boolean(guidedExerciseDraft),
        styles: sharedSnapshot?.styles ?? styles,
        showRelatedProblems: sharedSnapshot?.showRelatedProblems ?? showRelatedProblems,
        ...(translationGroupId ? { createdAt: sharedProblem?.createdAt } : {}),
        canAppearOnFrontPage: sharedSnapshot?.canAppearOnFrontPage ?? false,
        status: sharedProblem?.status,
        qualityStatus,
        verificationMode: effectiveVerificationMode,
        verificationPrompt: effectiveVerificationMode === ProblemVerificationMode.NONE ? null : verificationPrompt,
        verificationAnswer: effectiveVerificationMode === ProblemVerificationMode.SELF_CHECK ? verificationAnswer : null,
        authorId: sharedProblem?.authorId ?? user.id,
        thread: { create: {} }
      }
    });
    if (guidedExerciseDraft) {
      await tx.guidedExercise.create({
        data: {
          problemId: created.id,
          authorId: user.id,
          introMarkdown: guidedExerciseDraft.introMarkdown,
          introHtml: guidedExerciseDraft.introHtml,
          questions: { create: guidedExerciseDraft.questions }
        }
      });
    }
    const inheritedLibraryReferences = sharedProblem
      ? await tx.problemLibraryReference.findMany({
          where: { problemId: sharedProblem.id },
          orderBy: { position: "asc" }
        })
      : [];
    const inheritedCitations = parseProblemCitations(inheritedLibraryReferences);
    const revealSource = sharedProblem ? await canRevealProblemCitations(user, sharedProblem) : true;
    await syncProblemCitations(tx, created.id, submittedCitations === undefined ? inheritedCitations : preserveHiddenCitations(inheritedCitations, submittedCitations, revealSource), { historical: inheritedCitations.flatMap((item) => item.referenceId === null ? [] : [item.referenceId]) });
    await tx.problemFavorite.create({
      data: {
        userId: user.id,
        problemId: created.id
      }
    });
    const linkedConcept = await linkNewExerciseToConceptFamily(tx, {
      conceptSlug: linkConceptSlug,
      problem: created,
      userId: user.id
    });
    if (translationGroupId) {
      const [groupAttempts, groupFavoriteUsers, groupProblems] = await Promise.all([
        tx.problemAttempt.findMany({
          where: { problem: { translationGroupId }, problemId: { not: created.id } },
          select: { userId: true, status: true, solvedAt: true, startedAt: true, discussionUnlockAt: true }
        }),
        tx.problemFavorite.findMany({
          where: { problem: { translationGroupId } },
          distinct: ["userId"],
          select: { userId: true }
        }),
        tx.problem.findMany({ where: { translationGroupId }, select: { id: true } })
      ]);
      const attemptsByUser = new Map<number, (typeof groupAttempts)[number]>();
      for (const attempt of groupAttempts) {
        const existing = attemptsByUser.get(attempt.userId);
        if (!existing) {
          attemptsByUser.set(attempt.userId, attempt);
          continue;
        }
        attemptsByUser.set(attempt.userId, {
          ...existing,
          status: mergedAttemptStatus(existing.status, attempt.status),
          solvedAt:
            existing.solvedAt && attempt.solvedAt
              ? existing.solvedAt < attempt.solvedAt
                ? existing.solvedAt
                : attempt.solvedAt
              : existing.solvedAt ?? attempt.solvedAt,
          startedAt: existing.startedAt < attempt.startedAt ? existing.startedAt : attempt.startedAt,
          discussionUnlockAt:
            existing.discussionUnlockAt < attempt.discussionUnlockAt
              ? existing.discussionUnlockAt
              : attempt.discussionUnlockAt
        });
      }
      if (attemptsByUser.size > 0) {
        await tx.problemAttempt.createMany({
          data: [...attemptsByUser.values()].map((attempt) => ({
            userId: attempt.userId,
            problemId: created.id,
            status: attempt.status,
            solvedAt: attempt.status === AttemptStatus.SOLVED ? attempt.solvedAt : null,
            startedAt: attempt.startedAt,
            discussionUnlockAt: attempt.discussionUnlockAt
          })),
          skipDuplicates: true
        });
      }
      if (groupFavoriteUsers.length > 0) {
        await tx.problemFavorite.createMany({
          data: groupFavoriteUsers.flatMap(({ userId }) =>
            groupProblems.map(({ id: problemId }) => ({ userId, problemId }))
          ),
          skipDuplicates: true
        });
      }
    }
    if (addToExplorationSlug) {
      const playlist = await tx.playlist.findUnique({
        where: { slug: addToExplorationSlug },
        include: { collaborators: true }
      });
      if (playlist && canEditExploration(user, playlist)) {
        const last = await tx.playlistItem.findFirst({
          where: { playlistId: playlist.id },
          orderBy: { position: "desc" }
        });
        await tx.playlistItem.create({
          data: {
            playlistId: playlist.id,
            problemId: created.id,
            position: (last?.position ?? 0) + 1
          }
        });
        const targetPage = await tx.explorationPage.findFirst({
          where: { playlistId: playlist.id },
          orderBy: [{ isStart: "desc" }, { position: "asc" }]
        });
        if (targetPage) {
          const [lastBlock, terminalBlock, blockCount] = await Promise.all([
            tx.explorationBlock.findFirst({ where: { pageId: targetPage.id }, orderBy: { position: "desc" } }),
            tx.explorationBlock.findFirst({ where: { page: { playlistId: playlist.id }, isEnd: true } }),
            tx.explorationBlock.count({ where: { page: { playlistId: playlist.id } } })
          ]);
          const graphBlock = await tx.explorationBlock.create({
            data: {
              pageId: targetPage.id,
              kind: "PROBLEM",
              problemId: created.id,
              position: (lastBlock?.position ?? 0) + 1,
              canvasX: (blockCount % 4) * 320,
              canvasY: Math.floor(blockCount / 4) * 220,
              isStart: blockCount === 0,
              isEnd: true
            }
          });
          if (terminalBlock) {
            await tx.explorationBlock.update({
              where: { id: terminalBlock.id },
              data: { continueToBlockId: graphBlock.id, isEnd: false }
            });
          }
        }
      }
    }
    if (parentProblemSlug) {
      const parentProblem = await tx.problem.findUnique({
        where: { slug: parentProblemSlug },
        select: { id: true, authorId: true }
      });
      if (parentProblem && canEditProblem(user, parentProblem)) {
        await linkSpecificProblem(tx, parentProblem.id, created.id);
      }
    }
    await syncInternalLinks(SourceType.PROBLEM, created.id, contentWithHistory(bodyMarkdown, history), tx, language, additionalConceptSlugs, additionalConceptNotations);
    await syncProblemDomains(tx, created.id, sharedSnapshot?.domains ?? domains);
    await syncProblemRelationGroups(
      tx,
      created.id,
      sharedSnapshot ? problemSnapshotRelationInput(sharedSnapshot) : relatedProblemGroups
    );
    await syncProblemTags(
      created.id,
      sharedSnapshot ? problemSnapshotTagInput(sharedSnapshot.tags) : "",
      tx
    );
    await syncProblemSpoilerTags(
      created.id,
      sharedSnapshot ? problemSnapshotTagInput(sharedSnapshot.spoilerTags) : "",
      tx
    );
    if (contestSlug && !translationGroupId) {
      const contest = await tx.problemContest.findUnique({ where: { slug: contestSlug } });
      if (!contest || !contestIsOpen(contest)) {
        throw new Error("This contest is no longer accepting submissions.");
      }
      await tx.problemContestSubmission.upsert({
        where: { contestId_userId: { contestId: contest.id, userId: user.id } },
        create: {
          contestId: contest.id,
          userId: user.id,
          problemId: created.id,
          translationGroupId: created.translationGroupId
        },
        update: {
          problemId: created.id,
          translationGroupId: created.translationGroupId,
          placement: null
        }
      });
    }
    if (translationSource) {
      const [sourceHints, sourceProofs] = await Promise.all([
        translatedHintIds.length
          ? tx.problemHint.findMany({
              where: {
                id: { in: translatedHintIds },
                problemId: translationSource.id,
                proofId: null
              }
            })
          : [],
        translatedProofIds.length
          ? tx.problemProof.findMany({
              where: { id: { in: translatedProofIds }, problemId: translationSource.id },
              include: { hint: true }
            })
          : []
      ]);
      if (sourceHints.length !== translatedHintIds.length) {
        throw new Error("One of the selected hints does not belong to the translation source.");
      }
      if (sourceProofs.length !== translatedProofIds.length) {
        throw new Error("One of the selected solutions does not belong to the translation source.");
      }

      const sourceCompanionHints = [
        ...sourceHints,
        ...sourceProofs.flatMap((proof) => (proof.hint ? [proof.hint] : []))
      ];
      const companionHintGroups = [...new Set(sourceCompanionHints.map((hint) => hint.translationGroupId))];
      const companionHintFamily = companionHintGroups.length
        ? await tx.problemHint.findMany({
            where: { translationGroupId: { in: companionHintGroups } },
            select: {
              id: true,
              position: true,
              translationGroupId: true,
              translatedFromHintId: true
            }
          })
        : [];
      const canonicalHintPositions = canonicalProblemHintPositions(companionHintFamily);

      for (const sourceProof of sourceProofs) {
        const translatedBody = translatedProofBodies.get(sourceProof.id);
        if (!translatedBody) throw new Error("Translated solution content is missing.");
        if (!allowMissingTranslationLinks) {
          await assertTranslationWikiLinksPreserved(
            sourceProof.bodyMarkdown,
            translatedBody.markdown,
            translationSource.language,
            language,
            tx
          );
        }
        const translatedProof = await tx.problemProof.create({
          data: {
            translationGroupId: sourceProof.translationGroupId,
            problemId: created.id,
            authorId: sourceProof.authorId,
            translatedFromProofId: sourceProof.id,
            translatedById: sourceProof.authorId === user.id ? null : user.id,
            language,
            bodyMarkdown: translatedBody.markdown,
            bodyHtml: translatedBody.html,
            createdAt: sourceProof.createdAt
          }
        });
        await syncInternalLinks(SourceType.PROOF, translatedProof.id, translatedBody.markdown, tx, language);

        if (sourceProof.hint && translatedProofHintIds.includes(sourceProof.hint.id)) {
          const translatedHintBody = translatedProofHintBodies.get(sourceProof.hint.id);
          if (!translatedHintBody) throw new Error("Translated solution hint content is missing.");
          if (!allowMissingTranslationLinks) {
            await assertTranslationWikiLinksPreserved(
              sourceProof.hint.bodyMarkdown,
              translatedHintBody.markdown,
              translationSource.language,
              language,
              tx
            );
          }
          await tx.problemHint.create({
            data: {
              translationGroupId: sourceProof.hint.translationGroupId,
              problemId: created.id,
              proofId: translatedProof.id,
              authorId: sourceProof.hint.authorId,
              translatedFromHintId: sourceProof.hint.id,
              translatedById: sourceProof.hint.authorId === user.id ? null : user.id,
              position:
                canonicalHintPositions.get(sourceProof.hint.translationGroupId) ?? sourceProof.hint.position,
              bodyMarkdown: translatedHintBody.markdown,
              bodyHtml: translatedHintBody.html,
              createdAt: sourceProof.hint.createdAt
            }
          });
        }
      }

      const selectedProofHintIds = new Set(
        sourceProofs.flatMap((proof) => (proof.hint ? [proof.hint.id] : []))
      );
      if (translatedProofHintIds.some((hintId) => !selectedProofHintIds.has(hintId))) {
        throw new Error("A solution hint can only be translated with its solution.");
      }

      for (const sourceHint of sourceHints) {
        const translatedBody = translatedHintBodies.get(sourceHint.id);
        if (!translatedBody) throw new Error("Translated hint content is missing.");
        if (!allowMissingTranslationLinks) {
          await assertTranslationWikiLinksPreserved(
            sourceHint.bodyMarkdown,
            translatedBody.markdown,
            translationSource.language,
            language,
            tx
          );
        }
        await tx.problemHint.create({
          data: {
            translationGroupId: sourceHint.translationGroupId,
            solutionGroupId: sourceHint.solutionGroupId,
            problemId: created.id,
            authorId: sourceHint.authorId,
            translatedFromHintId: sourceHint.id,
            translatedById: sourceHint.authorId === user.id ? null : user.id,
            position: canonicalHintPositions.get(sourceHint.translationGroupId) ?? sourceHint.position,
            bodyMarkdown: translatedBody.markdown,
            bodyHtml: translatedBody.html,
            createdAt: sourceHint.createdAt
          }
        });
      }
    } else if (translatedHintIds.length || translatedProofIds.length || translatedProofHintIds.length) {
      throw new Error("Accompanying content can only be translated from a linked source problem.");
    }
    const createdSnapshotSource = await problemSnapshotSource(tx, created.id);
    await tx.pageRevision.create({
      data: {
        pageType: SourceType.PROBLEM,
        pageId: created.id,
        markdown: bodyMarkdown,
        problemVersion: createdSnapshotSource.version,
        problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(createdSnapshotSource)),
        editedById: user.id,
        isCreation: true,
        editSummary: translationSource ? "Problem translation created" : "Problem created"
      }
    });
    return {
      created,
      linkedConcept,
      translationSourceTitle: translationSource?.title ?? null
    };
  });

  const problemNotification = problemCreationNotificationCopy({
    actorName: displayNameForUser(user),
    problemTitle: problem.created.title,
    sourceTitle: problem.translationSourceTitle,
    targetLanguage: problem.created.language
  });

  revalidatePath("/");
  await notifyOwnerOfSiteActivity({
    actor: user,
    type: NotificationType.PROBLEM_CREATED,
    title: problemNotification.title,
    body: problemNotification.body,
    href: `/problems/${problem.created.slug}`
  });
  if (problem.linkedConcept) {
    for (const conceptSlug of problem.linkedConcept.linkedSlugs) {
      revalidatePath(`/concepts/${conceptSlug}`);
      revalidatePath(`/concepts/${conceptSlug}/edit`);
      revalidatePath(`/concepts/${conceptSlug}/history`);
    }
    revalidatePath("/concepts");
    revalidatePath("/contributing/tasks");
    await notifyConceptAuthor({
      conceptId: problem.linkedConcept.id,
      actorId: user.id,
      title: "Exercise added to your concept",
      body: `${displayNameForUser(user)} added exercise "${problem.created.title}" to concept "${problem.linkedConcept.title}".`,
      href: `/concepts/${problem.linkedConcept.slug}`
    });
  }
  await acknowledgeCitationDraft(formData);
  if (
    translationGroupId &&
    contributionTask &&
    problemTranslationTaskTargetLanguage(contributionTask) === problem.created.language
  ) {
    redirect(
      `/contributing/tasks/random?task=${contributionTask}&completed=${encodeURIComponent(problem.created.slug)}` as Route
    );
  }
  redirect(contestSlug
    ? "/contest?submitted=1"
    : contentLanguageViewHref("/problems", problem.created.slug, problem.created.language) as Route);
}

export type ProblemCreateActionState = {
  error: string | null;
  errorKind?: "translation-links" | "same-translation-title" | "missing-fields";
  missingFields?: ProblemCreateMissingField[];
  sameTranslationTitleConfirmed?: boolean;
  conceptLinkReminder?: boolean;
};

export async function createProblemFormAction(
  _state: ProblemCreateActionState,
  formData: FormData
): Promise<ProblemCreateActionState> {
  try {
    await createProblemAction(formData);
    return { error: null };
  } catch (error) {
    if (error instanceof ProblemClassificationError) {
      return { error: error.message, errorKind: "missing-fields", missingFields: error.missingFields,
        sameTranslationTitleConfirmed: sameTranslationTitleOverrideRequested(formData) };
    }
    if (error instanceof ConceptLinkReminderError) {
      return { error: null, conceptLinkReminder: true,
        sameTranslationTitleConfirmed: sameTranslationTitleOverrideRequested(formData) };
    }
    if (error instanceof SameTranslationTitleError) {
      return { error: error.message, errorKind: "same-translation-title" };
    }
    if (error instanceof GuidedExerciseValidationError) {
      return { error: error.message };
    }
    if (error instanceof TranslationWikiLinksPreservedError) {
      return {
        error: error.message,
        errorKind: "translation-links",
        sameTranslationTitleConfirmed: sameTranslationTitleOverrideRequested(formData)
      };
    }
    throw error;
  }
}

export async function updateProblemAction(
  problemId: number,
  _state: ProblemEditActionState,
  formData: FormData
): Promise<ProblemEditActionState> {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:update:${user.id}`, 20, 60_000);
  let editSummary: string;
  try {
    editSummary = parseEditSummary(formData.get("editSummary")) || "Problem edited";
  } catch (error) {
    if (error instanceof EditSummaryValidationError) {
      return { status: "invalid", error: editSummaryValidationMessage(await getInterfaceLocale()) };
    }
    throw error;
  }
  const baseVersion = Number(formData.get("baseVersion"));
  if (!Number.isInteger(baseVersion) || baseVersion < 1) throw new Error("Invalid problem version.");
  const acceptedConflictVersion = Number(formData.get("acceptedConflictVersion"));
  const approvedProposalId = Number(formData.get("approvedProposalId"));
  const previous = await prisma.problem.findUnique({
    where: { id: problemId },
    include: problemRevisionSnapshotInclude
  });
  if (!previous) throw new Error("Problem not found.");
  if (!canProposeProblemEdit(user)) {
    throw new Error("You cannot propose changes to this problem.");
  }
  const publishesImmediately = await canPublishProblemEditForProblem(user, previous);
  if (Number.isInteger(approvedProposalId) && approvedProposalId > 0 && !canUseAdminTools(user)) {
    throw new Error("Only admins can approve proposed edits.");
  }

  const submittedTitle = String(formData.get("title") ?? "").trim();
  const title = submittedTitle === previous.title
    ? previous.title
    : boundedText(submittedTitle, CONTENT_LIMITS.problemTitle, "Title") || previous.title;
  const language = editableContentLanguage(formData.get("language"), previous.language);
  const bodyMarkdown =
    boundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.markdown, "Statement") || previous.bodyMarkdown;
  const approvingProposal = Number.isInteger(approvedProposalId) && approvedProposalId > 0;
  const history = submittedContentHistory(formData, previous, true);
  const { additionalConceptSlugs, additionalConceptNotations } = submittedAdditionalConceptLinks(formData, previous);
  const difficulty = parseProblemDifficulty(formData.get("difficulty"));
  // A problem still filed under the retired Other domain opens with no choice: saving it that way keeps its domain.
  const domains = previous.domains.length && !formData.has("domains") && !formData.has("domain")
    ? previous.domains.map(({ domain, mscCode, spoiler }) => ({ domain, mscCode, spoiler }))
    : parseProblemDomains(formData.getAll("domains"), formData.get("domain"), formData.getAll("domainSpoilers"));
  const origin = formData.has("origin")
    ? normalizeProblemOrigin(boundedText(formData.get("origin"), CONTENT_LIMITS.shortText, "Origin"))
    : previous.origin;
  const originChapter = formData.has("originChapter")
    ? optionalBoundedText(formData.get("originChapter"), CONTENT_LIMITS.shortText, "Origin chapter")
    : previous.originChapter;
  const originPage = formData.has("originPage")
    ? optionalBoundedText(formData.get("originPage"), CONTENT_LIMITS.shortText, "Origin page")
    : previous.originPage;
  const originNote = formData.has("originNote")
    ? optionalBoundedText(formData.get("originNote"), CONTENT_LIMITS.longNote, "Origin note")
    : previous.originNote;
  const knownSourceId = canUseAdminTools(user) && formData.has("knownSourceId")
    ? parseKnownProblemSourceId(formData.get("knownSourceId"))
    : previous.knownSourceId;
  let submittedCitations = submittedProblemCitations(formData);
  let isOriginal = formData.has("isOriginal") ? formData.get("isOriginal") === "true" : previous.isOriginal;
  if (formData.has("isOriginalBase")) {
    const originalBase = formData.get("isOriginalBase") === "true";
    if (isOriginal === originalBase) isOriginal = previous.isOriginal;
  }
  const revealCitations = await canRevealProblemCitations(user, previous);
  if (submittedCitations && formData.has("problemCitationsBase")) {
    const rawBase = String(formData.get("problemCitationsBase"));
    if (rawBase.length > 300000) throw new Error("Invalid citation draft.");
    const citationBase = parseProblemCitations(JSON.parse(rawBase));
    const merge = mergeProblemCitations(citationBase, visibleProblemCitations(parseProblemCitations(previous.libraryReferences), revealCitations), submittedCitations);
    if (merge.conflict && acceptedConflictVersion !== previous.version) {
      return { status: "conflict", currentVersion: previous.version, editorName: null, editedAt: null, conflictingFields: ["references"] };
    }
    submittedCitations = merge.merged;
  }
  if (submittedCitations !== undefined) submittedCitations = preserveHiddenCitations(parseProblemCitations(previous.libraryReferences), submittedCitations, revealCitations);
  if (knownSourceId && knownSourceId !== previous.knownSourceId) {
    const knownSource = await prisma.knownProblemSource.findFirst({
      where: { id: knownSourceId, active: true },
      select: { id: true }
    });
    if (!knownSource) throw new Error("The selected recognized source is unavailable.");
  }
  const listed = formData.get("listed") === "on";
  const isExercise = formData.get("isExercise") === "on";
  const showRelatedProblems = formData.get("showRelatedProblems") === "on";
  // Legacy metadata is preserved in revision history; homepage selection is now automatic.
  const canAppearOnFrontPage = previous.canAppearOnFrontPage;
  const verificationMode = publishesImmediately
    ? parseProblemVerificationMode(formData.get("verificationMode"))
    : previous.verificationMode;
  const verificationPrompt = publishesImmediately ? optionalBoundedText(
    formData.get("verificationPrompt"),
    CONTENT_LIMITS.mediumText,
    "Verification prompt"
  ) : previous.verificationPrompt;
  const verificationAnswer = publishesImmediately ? optionalBoundedText(
    formData.get("verificationAnswer"),
    CONTENT_LIMITS.mediumText,
    "Verification answer"
  ) : previous.verificationAnswer;
  const qualityStatusInput = formData.get("qualityStatus");
  const requestedQualityStatus = publishesImmediately && qualityStatusInput
    ? parseContributorQualityStatus(qualityStatusInput, user.role)
    : previous.qualityStatus;
  const qualityStatus =
    requestedQualityStatus === QualityStatus.REVIEWED &&
    previous.qualityStatus !== QualityStatus.REVIEWED
      ? previous.qualityStatus
      : requestedQualityStatus;
  const styles = parseProblemStyles(formData.getAll("styles"));
  const isConjecture = formData.get("isConjecture") === "on";
  const markTranslationFresh = formData.get("markTranslationFresh") === "on";
  const relatedProblemGroups = boundedText(
    formData.get("relatedProblemGroups"),
    CONTENT_LIMITS.relationGroups,
    "Related problem groups"
  );

  if (verificationMode === ProblemVerificationMode.SELF_CHECK && !verificationAnswer) {
    throw new Error("Short answer verification requires an expected answer.");
  }

  const submittedSnapshot: ProblemRevisionSnapshot = {
    isOriginal,
    ...(submittedCitations !== undefined ? { citations: submittedCitations } : {}),
    schemaVersion: 1,
    title,
    language,
    bodyMarkdown,
    ...history,
    additionalConceptSlugs,
    additionalConceptNotations,
    difficulty,
    domains,
    origin,
    originChapter,
    originPage,
    originNote,
    knownSourceId,
    listed,
    isExercise,
    isConjecture,
    styles,
    showRelatedProblems,
    canAppearOnFrontPage,
    status: previous.status,
    qualityStatus,
    verificationMode,
    verificationPrompt: verificationMode === ProblemVerificationMode.NONE ? null : verificationPrompt,
    verificationAnswer: verificationMode === ProblemVerificationMode.SELF_CHECK ? verificationAnswer : null,
    translatedFromRevisionId: previous.translatedFromRevisionId,
    tags: previous.tags
      .map(({ tag }) => ({ name: tag.name, slug: tag.slug }))
      .sort((left, right) => left.slug.localeCompare(right.slug)),
    spoilerTags: previous.spoilerTags
      .map(({ tag }) => ({ name: tag.name, slug: tag.slug }))
      .sort((left, right) => left.slug.localeCompare(right.slug)),
    relatedProblemGroups: parseProblemRelationGroups(relatedProblemGroups)
  };

  if (!publishesImmediately) {
    let proposal;
    try {
      proposal = await prisma.$transaction(async (tx) => {
        await acquireTransactionLock(tx, `problem-edit:${previous.translationGroupId}`);
        const current = await problemSnapshotSource(tx, problemId);
        if (current.version !== baseVersion) throw new ProblemEditConflictError(current.version);

        const currentSnapshot = buildProblemRevisionSnapshot(current);
        if (submittedSnapshot.citations) await validateProblemCitations(tx, submittedSnapshot.citations, problemId);
        submittedSnapshot.status = current.status;
        submittedSnapshot.qualityStatus = current.qualityStatus;
        submittedSnapshot.canAppearOnFrontPage = current.canAppearOnFrontPage;
        submittedSnapshot.verificationMode = current.verificationMode;
        submittedSnapshot.verificationPrompt = current.verificationPrompt;
        submittedSnapshot.verificationAnswer = current.verificationAnswer;
        submittedSnapshot.translatedFromRevisionId = current.translatedFromRevisionId;
        const changedFields = changedProblemSnapshotFields(currentSnapshot, submittedSnapshot);
        if (changedFields.length === 0) return null;

        const superseded = await tx.problemEditProposal.findMany({
          where: { problemId, proposerId: user.id, status: "PENDING" },
          select: { id: true }
        });
        if (superseded.length > 0) {
          const reviewedAt = new Date();
          await tx.problemEditProposal.updateMany({
            where: { id: { in: superseded.map((item) => item.id) } },
            data: { status: "SUPERSEDED", reviewedAt }
          });
          await tx.notification.updateMany({
            where: {
              type: NotificationType.PROBLEM_EDIT_PROPOSED,
              href: { in: superseded.map((item) => `/moderation/problem-edits/${item.id}`) },
              readAt: null
            },
            data: { readAt: reviewedAt }
          });
        }
        return tx.problemEditProposal.create({
          data: {
            problemId,
            proposerId: user.id,
            baseVersion: current.version,
            snapshot: problemRevisionSnapshotJson(submittedSnapshot),
            editSummary
          }
        });
      });
    } catch (error) {
      if (!(error instanceof ProblemEditConflictError)) throw error;
      const latestRevision = await prisma.pageRevision.findFirst({
        where: { pageType: SourceType.PROBLEM, pageId: problemId },
        orderBy: { id: "desc" },
        include: { editedBy: true }
      });
      return {
        status: "conflict",
        currentVersion: error.currentVersion,
        editorName: latestRevision?.editedBy ? displayNameForUser(latestRevision.editedBy) : null,
        editedAt: latestRevision?.createdAt.toISOString() ?? null,
        conflictingFields: []
      };
    }

    await acknowledgeCitationDraft(formData);
    if (proposal) {
      await notifyAdminsOfProblemEditProposal({
        actorId: user.id,
        actorName: displayNameForUser(user),
        problemTitle: previous.title,
        proposalId: proposal.id
      });
    }
    redirect(
      contentLanguageViewHref("/problems", previous.slug, previous.language, {
        editProposal: proposal ? "submitted" : "unchanged"
      }) as Route
    );
  }

  let problem;
  try {
    problem = await prisma.$transaction(async (tx) => {
      await acquireTransactionLock(tx, `problem-edit:${previous.translationGroupId}`);
      const current = await problemSnapshotSource(tx, problemId);
      const approvedProposal = Number.isInteger(approvedProposalId) && approvedProposalId > 0
        ? await tx.problemEditProposal.findFirst({
            where: { id: approvedProposalId, problemId, status: "PENDING" },
            select: { id: true, proposerId: true, proposer: true }
          })
        : null;
      if (approvedProposalId > 0 && !approvedProposal) throw new Error("This proposed edit is no longer pending.");
      await ensureProblemSnapshotRevision(tx, current);
      const currentSnapshot = buildProblemRevisionSnapshot(current);
      let resolvedSnapshot = submittedSnapshot;
      let autoMerged = false;

      if (current.version !== baseVersion) {
        const baseRevision = await tx.pageRevision.findFirst({
          where: {
            pageType: SourceType.PROBLEM,
            pageId: problemId,
            problemVersion: baseVersion,
            problemSnapshot: { not: Prisma.JsonNull }
          },
          orderBy: { id: "desc" }
        });
        const baseSnapshot = parseProblemRevisionSnapshot(baseRevision?.problemSnapshot ?? null);
        if (!baseSnapshot) throw new ProblemEditConflictError(current.version);
        const merge = mergeProblemRevisionSnapshots(baseSnapshot, currentSnapshot, submittedSnapshot);
        if (merge.conflicts.length && acceptedConflictVersion !== current.version) {
          throw new ProblemEditConflictError(
            current.version,
            merge.conflicts.map((field) => PROBLEM_SNAPSHOT_FIELD_LABELS[field])
          );
        }
        resolvedSnapshot = merge.merged;
        autoMerged = true;
      }

      resolvedSnapshot.status = current.status;
      resolvedSnapshot.translatedFromRevisionId = current.translatedFromRevisionId;
      const changedSnapshotFields = changedProblemSnapshotFields(currentSnapshot, resolvedSnapshot);
      // Content edits preserve review status unless it was explicitly changed.
      if (resolvedSnapshot.language !== current.language) {
        const existingTranslation = await tx.problem.findFirst({
          where: {
            id: { not: problemId },
            translationGroupId: current.translationGroupId,
            language: resolvedSnapshot.language
          },
          select: { slug: true }
        });
        if (existingTranslation) throw new Error("A problem translation already exists in this language.");
      }

      if (markTranslationFresh && current.translatedFromProblemId) {
        const refreshedSourceRevisionId = latestProblemTextRevisionIdFromRevisions(await tx.pageRevision.findMany({
          where: { pageType: SourceType.PROBLEM, pageId: current.translatedFromProblemId },
          orderBy: { id: "asc" },
          select: { id: true, markdown: true, problemSnapshot: true }
        }));
        if (refreshedSourceRevisionId) resolvedSnapshot.translatedFromRevisionId = refreshedSourceRevisionId;
      }

      const bodyHtml = await renderMarkdownContent(resolvedSnapshot.bodyMarkdown);
      const difficultyChanged = changedSnapshotFields.includes("difficulty");
      const reviewUpdate =
        resolvedSnapshot.qualityStatus !== QualityStatus.REVIEWED
          ? { reviewedById: null, reviewedAt: null }
          : current.qualityStatus !== QualityStatus.REVIEWED
            ? { reviewedById: user.id, reviewedAt: new Date() }
            : {};
      const slug = await renamedContentSlug(tx, "problem", current, resolvedSnapshot.title, approvedProposal?.proposerId ?? user.id);
      const updateResult = await tx.problem.updateMany({
        where: { id: problemId, version: current.version },
        data: {
          ...reviewUpdate,
          slug,
          title: resolvedSnapshot.title,
          language: resolvedSnapshot.language,
          bodyMarkdown: resolvedSnapshot.bodyMarkdown,
          ...contentHistory(resolvedSnapshot),
          additionalConceptSlugs: resolvedSnapshot.additionalConceptSlugs ?? current.additionalConceptSlugs,
          additionalConceptNotations: resolvedSnapshot.additionalConceptNotations ?? {},
          bodyHtml,
          difficulty: difficultyChanged ? resolvedSnapshot.difficulty : current.difficulty,
          editorialDifficulty: difficultyChanged
            ? resolvedSnapshot.difficulty
            : current.editorialDifficulty ?? current.difficulty,
          domain: resolvedSnapshot.domains.find((item) => !item.spoiler)?.domain ?? MathDomain.OTHER,
          origin: resolvedSnapshot.origin,
          originChapter: resolvedSnapshot.originChapter,
          originPage: resolvedSnapshot.originPage,
          originNote: resolvedSnapshot.originNote,
          knownSourceId: resolvedSnapshot.knownSourceId,
          listed: resolvedSnapshot.listed,
          isExercise: resolvedSnapshot.isExercise,
          isOriginal: resolvedSnapshot.isOriginal ?? current.isOriginal,
          isConjecture: resolvedSnapshot.isConjecture,
          styles: resolvedSnapshot.styles,
          showRelatedProblems: resolvedSnapshot.showRelatedProblems,
          canAppearOnFrontPage: resolvedSnapshot.canAppearOnFrontPage,
          qualityStatus: resolvedSnapshot.qualityStatus,
          verificationMode: resolvedSnapshot.verificationMode,
          verificationPrompt: resolvedSnapshot.verificationPrompt,
          verificationAnswer: resolvedSnapshot.verificationAnswer,
          translatedFromRevisionId: resolvedSnapshot.translatedFromRevisionId,
          version: { increment: 1 }
        }
      });
      if (updateResult.count !== 1) throw new ProblemEditConflictError(current.version + 1);

      const sharedChangedFields = problemTranslationSharedChanges(changedSnapshotFields);
      const sharedChangedFieldSet = new Set(sharedChangedFields);
      const citationsChanged = changedSnapshotFields.includes("citations");
      const siblingCandidates = sharedChangedFields.length || citationsChanged
        ? await tx.problem.findMany({
            where: { translationGroupId: current.translationGroupId, id: { not: problemId } },
            select: { id: true }
          })
        : [];
      for (const sibling of siblingCandidates) {
        await ensureProblemSnapshotRevision(tx, await problemSnapshotSource(tx, sibling.id));
      }
      if (siblingCandidates.length) {
        await tx.problem.updateMany({
          where: { id: { in: siblingCandidates.map((item) => item.id) } },
          data: {
            ...(sharedChangedFieldSet.has("difficulty")
              ? { difficulty: resolvedSnapshot.difficulty, editorialDifficulty: resolvedSnapshot.difficulty }
              : {}),
            ...(sharedChangedFieldSet.has("domains")
              ? {
                  domain:
                    resolvedSnapshot.domains.find((item) => !item.spoiler)?.domain ?? MathDomain.OTHER
                }
              : {}),
            ...(sharedChangedFieldSet.has("origin") ? { origin: resolvedSnapshot.origin } : {}),
            ...(sharedChangedFieldSet.has("originChapter")
              ? { originChapter: resolvedSnapshot.originChapter }
              : {}),
            ...(sharedChangedFieldSet.has("originPage") ? { originPage: resolvedSnapshot.originPage } : {}),
            ...(sharedChangedFieldSet.has("knownSourceId") ? { knownSourceId: resolvedSnapshot.knownSourceId } : {}),
            ...(sharedChangedFieldSet.has("listed") ? { listed: resolvedSnapshot.listed } : {}),
            ...(sharedChangedFieldSet.has("isExercise") ? { isExercise: resolvedSnapshot.isExercise } : {}),
            ...(sharedChangedFieldSet.has("isOriginal") ? { isOriginal: resolvedSnapshot.isOriginal } : {}),
            ...(sharedChangedFieldSet.has("isConjecture") ? { isConjecture: resolvedSnapshot.isConjecture } : {}),
            ...(sharedChangedFieldSet.has("styles") ? { styles: resolvedSnapshot.styles } : {}),
            ...(sharedChangedFieldSet.has("showRelatedProblems")
              ? { showRelatedProblems: resolvedSnapshot.showRelatedProblems }
              : {}),
            ...(sharedChangedFieldSet.has("canAppearOnFrontPage")
              ? { canAppearOnFrontPage: resolvedSnapshot.canAppearOnFrontPage }
              : {}),
            version: { increment: 1 }
          }
        });
        for (const sibling of siblingCandidates) {
          if (citationsChanged && resolvedSnapshot.citations) {
            const existing = parseProblemCitations(await tx.problemLibraryReference.findMany({ where: { problemId: sibling.id }, orderBy: { position: "asc" } }));
            const translated = translatedProblemCitations(currentSnapshot.citations ?? [], resolvedSnapshot.citations, existing);
            await syncProblemCitations(tx, sibling.id, translated, { historical: currentSnapshot.citations?.flatMap((item) => item.referenceId === null ? [] : [item.referenceId]) });
          }
          if (sharedChangedFieldSet.has("domains")) {
            await syncProblemDomains(tx, sibling.id, resolvedSnapshot.domains);
          }
          if (sharedChangedFieldSet.has("tags")) {
            await syncProblemTags(sibling.id, problemSnapshotTagInput(resolvedSnapshot.tags), tx);
          }
          if (sharedChangedFieldSet.has("spoilerTags")) {
            await syncProblemSpoilerTags(sibling.id, problemSnapshotTagInput(resolvedSnapshot.spoilerTags), tx);
          }
        }
      }

      if (sharedChangedFieldSet.has("difficulty")) {
        await recalculateProblemDifficulty(tx, current.translationGroupId);
      }

      await syncInternalLinks(SourceType.PROBLEM, problemId, contentWithHistory(resolvedSnapshot.bodyMarkdown, resolvedSnapshot), tx, resolvedSnapshot.language, resolvedSnapshot.additionalConceptSlugs ?? current.additionalConceptSlugs, resolvedSnapshot.additionalConceptNotations);
      await syncProblemDomains(tx, problemId, resolvedSnapshot.domains);
      if (resolvedSnapshot.citations !== undefined) {
        await syncProblemCitations(tx, problemId, resolvedSnapshot.citations);
      }
      await syncProblemRelationGroups(tx, problemId, problemSnapshotRelationInput(resolvedSnapshot));
      await syncProblemTags(problemId, problemSnapshotTagInput(resolvedSnapshot.tags), tx);
      await syncProblemSpoilerTags(problemId, problemSnapshotTagInput(resolvedSnapshot.spoilerTags), tx);

      const updated = await problemSnapshotSource(tx, problemId);
      const revision = await tx.pageRevision.create({
        data: {
          pageType: SourceType.PROBLEM,
          pageId: updated.id,
          markdown: updated.bodyMarkdown,
          problemVersion: updated.version,
          problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(updated)),
          editedById: approvedProposal?.proposerId ?? user.id,
          editSummary: autoMerged ? `${editSummary} (merged with concurrent changes)` : editSummary
        },
        select: { id: true }
      });

      if (approvedProposal) {
        const reviewedAt = new Date();
        await tx.problemEditProposal.update({
          where: { id: approvedProposal.id },
          data: {
            status: "APPROVED",
            reviewedById: user.id,
            reviewedAt
          }
        });
        await tx.notification.updateMany({
          where: {
            type: NotificationType.PROBLEM_EDIT_PROPOSED,
            href: `/moderation/problem-edits/${approvedProposal.id}`,
            readAt: null
          },
          data: { readAt: reviewedAt }
        });
      }

      const siblingSlugs: string[] = [];
      for (const sibling of siblingCandidates) {
        const siblingAfter = await problemSnapshotSource(tx, sibling.id);
        siblingSlugs.push(siblingAfter.slug);
        await tx.pageRevision.create({
          data: {
            pageType: SourceType.PROBLEM,
            pageId: siblingAfter.id,
            markdown: siblingAfter.bodyMarkdown,
            problemVersion: siblingAfter.version,
            problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(siblingAfter)),
            editedById: approvedProposal?.proposerId ?? user.id,
            editSummary: `Shared settings updated from ${updated.language} translation`
          }
        });
      }

      const changedFields = changedProblemSnapshotFields(currentSnapshot, buildProblemRevisionSnapshot(updated)).map(
        (field) => PROBLEM_SNAPSHOT_FIELD_LABELS[field]
      );
      return {
        updated,
        revisionId: revision.id,
        changedFields,
        siblingSlugs,
        previousSlug: current.slug,
        previousTitle: current.title,
        approvedProposal
      };
    });
  } catch (error) {
    if (!(error instanceof ProblemEditConflictError)) throw error;
    const latestRevision = await prisma.pageRevision.findFirst({
      where: { pageType: SourceType.PROBLEM, pageId: problemId },
      orderBy: { id: "desc" },
      include: { editedBy: true }
    });
    return {
      status: "conflict",
      currentVersion: error.currentVersion,
      editorName: latestRevision?.editedBy ? displayNameForUser(latestRevision.editedBy) : null,
      editedAt: latestRevision?.createdAt.toISOString() ?? null,
      conflictingFields: error.conflictingFields
    };
  }

  revalidatePath("/");
  revalidatePath(`/problems/${problem.previousSlug}`, "layout");
  revalidatePath(`/problems/${problem.updated.slug}`);
  revalidatePath(`/problems/${problem.updated.slug}/history`);
  for (const siblingSlug of problem.siblingSlugs) {
    revalidatePath(`/problems/${siblingSlug}`);
    revalidatePath(`/problems/${siblingSlug}/edit`);
    revalidatePath(`/problems/${siblingSlug}/history`);
  }
  await notifyProblemEditSubscribers({
    problemId,
    actorId: problem.approvedProposal?.proposerId ?? user.id,
    title: "Problem edited",
    body: problemEditNotificationBody({
      actorName: problem.approvedProposal?.proposer
        ? displayNameForUser(problem.approvedProposal.proposer)
        : displayNameForUser(user),
      title: problem.previousTitle,
      changedFields: problem.changedFields,
      editSummary
    }),
    href: `/problems/${problem.updated.slug}/history#revision-${problem.revisionId}`
  });
  if (problem.approvedProposal) {
    await createNotification({
      userId: problem.approvedProposal.proposerId,
      actorId: user.id,
      type: NotificationType.PROBLEM_EDIT_APPROVED,
      title: "Proposed edit approved",
      body: `Your proposed changes to "${problem.previousTitle}" are now public.`,
      href: `/problems/${problem.updated.slug}/history#revision-${problem.revisionId}`
    });
  }
  await acknowledgeCitationDraft(formData);
  redirect(contentLanguageViewHref("/problems", problem.updated.slug, problem.updated.language) as Route);
}

export async function approveProblemEditProposalAction(proposalId: number) {
  const user = await requireVerifiedUser();
  if (!canUseAdminTools(user)) throw new Error("Only admins can approve proposed edits.");
  await assertRateLimit(`problem-proposal-review:${user.id}`, 40, 60_000);

  const proposal = await prisma.problemEditProposal.findFirst({
    where: { id: proposalId, status: "PENDING" },
    include: { problem: true }
  });
  if (!proposal) throw new Error("This proposed edit is no longer pending.");
  const snapshot = parseProblemRevisionSnapshot(proposal.snapshot);
  if (!snapshot) throw new Error("This proposed edit is invalid.");

  const formData = new FormData();
  formData.set("baseVersion", String(proposal.baseVersion));
  formData.set("approvedProposalId", String(proposal.id));
  if (snapshot.isOriginal !== undefined) formData.set("isOriginal", String(snapshot.isOriginal));
  if (snapshot.citations !== undefined) formData.set("problemCitations", JSON.stringify(snapshot.citations));
  formData.set("title", snapshot.title);
  formData.set("language", snapshot.language);
  formData.set("bodyMarkdown", snapshot.bodyMarkdown);
  historyFormData(formData, snapshot);
  if (snapshot.additionalConceptSlugs !== undefined) {
    formData.set("additionalConceptSlugs", JSON.stringify(snapshot.additionalConceptSlugs));
    formData.set("additionalConceptNotations", JSON.stringify(snapshot.additionalConceptNotations ?? {}));
  }
  if (snapshot.difficulty !== null) formData.set("difficulty", String(snapshot.difficulty));
  for (const domain of snapshot.domains) {
    formData.append("domains", domain.mscCode);
    if (domain.spoiler) formData.append("domainSpoilers", domain.mscCode);
  }
  formData.set("origin", snapshot.origin);
  if (snapshot.originChapter) formData.set("originChapter", snapshot.originChapter);
  if (snapshot.originPage) formData.set("originPage", snapshot.originPage);
  if (snapshot.originNote) formData.set("originNote", snapshot.originNote);
  if (snapshot.knownSourceId) formData.set("knownSourceId", String(snapshot.knownSourceId));
  if (snapshot.listed) formData.set("listed", "on");
  if (snapshot.isExercise) formData.set("isExercise", "on");
  if (snapshot.isConjecture) formData.set("isConjecture", "on");
  for (const style of snapshot.styles) formData.append("styles", style);
  if (snapshot.showRelatedProblems) formData.set("showRelatedProblems", "on");
  if (snapshot.canAppearOnFrontPage) formData.set("canAppearOnFrontPage", "on");
  formData.set("qualityStatus", snapshot.qualityStatus);
  formData.set("verificationMode", snapshot.verificationMode);
  if (snapshot.verificationPrompt) formData.set("verificationPrompt", snapshot.verificationPrompt);
  if (snapshot.verificationAnswer) formData.set("verificationAnswer", snapshot.verificationAnswer);
  formData.set("relatedProblemGroups", problemSnapshotRelationInput(snapshot));
  formData.set("editSummary", proposal.editSummary || "Community edit approved");

  const result = await updateProblemAction(proposal.problemId, { status: "idle" }, formData);
  if (result.status === "conflict") {
    redirect(`/moderation/problem-edits/${proposal.id}?conflict=1` as Route);
  }
}

export async function rejectProblemEditProposalAction(proposalId: number, formData: FormData) {
  const user = await requireVerifiedUser();
  if (!canUseAdminTools(user)) throw new Error("Only admins can reject proposed edits.");
  await assertRateLimit(`problem-proposal-review:${user.id}`, 40, 60_000);
  const reviewNote = optionalBoundedText(formData.get("reviewNote"), CONTENT_LIMITS.longNote, "Review note");
  const proposal = await prisma.$transaction(async (tx) => {
    const reviewedAt = new Date();
    const rejected = await tx.problemEditProposal.update({
      where: { id: proposalId, status: "PENDING" },
      data: {
        status: "REJECTED",
        reviewedById: user.id,
        reviewedAt,
        reviewNote
      },
      include: { problem: { select: { slug: true, title: true } } }
    });
    await tx.notification.updateMany({
      where: {
        type: NotificationType.PROBLEM_EDIT_PROPOSED,
        href: `/moderation/problem-edits/${proposalId}`,
        readAt: null
      },
      data: { readAt: reviewedAt }
    });
    return rejected;
  });
  await createNotification({
    userId: proposal.proposerId,
    actorId: user.id,
    type: NotificationType.PROBLEM_EDIT_REJECTED,
    title: "Proposed edit not accepted",
    body: reviewNote
      ? `Your proposed changes to "${proposal.problem.title}" were not accepted: ${reviewNote}`
      : `Your proposed changes to "${proposal.problem.title}" were not accepted.`,
    href: `/problems/${proposal.problem.slug}`
  });
  revalidatePath("/moderation");
  redirect("/moderation" as Route);
}

export async function dismissProblemTranslationStaleNoticeAction(problemId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:translation-dismiss:${user.id}`, 30, 60_000);
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: {
      slug: true,
      language: true,
      translatedFromProblem: { select: { id: true, authorId: true } }
    }
  });

  if (!problem?.translatedFromProblem) {
    throw new Error("Translation source not found.");
  }
  if (problem.translatedFromProblem.authorId !== user.id && !canUseAdminTools(user)) {
    throw new Error("You cannot dismiss this translation notice.");
  }

  const latestSourceRevisionId = latestProblemTextRevisionIdFromRevisions(await prisma.pageRevision.findMany({
    where: { pageType: SourceType.PROBLEM, pageId: problem.translatedFromProblem.id },
    orderBy: { id: "asc" },
    select: { id: true, markdown: true, problemSnapshot: true }
  }));
  if (!latestSourceRevisionId) {
    throw new Error("Source revision not found.");
  }

  await prisma.problem.update({
    where: { id: problemId },
    data: { translatedFromRevisionId: latestSourceRevisionId }
  });

  revalidatePath(`/problems/${problem.slug}`);
  redirect(contentLanguageViewHref("/problems", problem.slug, problem.language) as Route);
}

export async function transferProblemAttributionAction(problemId: number, formData: FormData) {
  const user = await requireVerifiedUser();
  if (!canTransferProblemAttribution(user)) throw new Error("Only admins can transfer problem attribution.");
  await assertRateLimit(`problem:attribution-transfer:${user.id}`, 20, 60_000);

  const targetProfileSlug = requiredBoundedText(
    formData.get("targetProfileSlug"),
    CONTENT_LIMITS.shortText,
    "New author"
  );
  const reason = optionalBoundedText(formData.get("reason"), CONTENT_LIMITS.longNote, "Transfer reason");
  const initialProblem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { translationGroupId: true }
  });
  if (!initialProblem) throw new Error("Problem not found.");

  const transfer = await prisma.$transaction(async (tx) => {
    await acquireTransactionLock(tx, `problem-edit:${initialProblem.translationGroupId}`);
    const [problem, targetUser] = await Promise.all([
      tx.problem.findUnique({
        where: { id: problemId },
        select: {
          id: true,
          slug: true,
          title: true,
          authorId: true,
          author: { select: { id: true, profileSlug: true, username: true, displayName: true } }
        }
      }),
      tx.user.findUnique({
        where: { profileSlug: targetProfileSlug },
        select: { id: true, profileSlug: true, username: true, displayName: true, deletedAt: true }
      })
    ]);

    if (!problem) throw new Error("Problem not found.");
    if (!targetUser || targetUser.deletedAt) throw new Error("The selected user is unavailable.");
    if (targetUser.id === problem.authorId) throw new Error("This user is already the problem author.");

    const previousAuthorName = displayNameForUser(problem.author);
    const targetAuthorName = displayNameForUser(targetUser);
    const actorName = displayNameForUser(user);

    await tx.problem.update({
      where: { id: problem.id },
      data: { authorId: targetUser.id }
    });
    await tx.problemAttributionTransfer.create({
      data: {
        problemId: problem.id,
        fromUserId: problem.author.id,
        toUserId: targetUser.id,
        transferredById: user.id,
        fromDisplayName: previousAuthorName,
        toDisplayName: targetAuthorName,
        transferredByDisplayName: actorName,
        reason
      }
    });

    const notifications = [
      {
        userId: targetUser.id,
        title: "Problem attributed to you",
        body: `${actorName} transferred attribution of "${problem.title}" to you.`,
        href: `/problems/${problem.slug}`
      },
      {
        userId: problem.author.id,
        title: "Problem attribution transferred",
        body: `${actorName} transferred attribution of "${problem.title}" from you to ${targetAuthorName}.`,
        href: `/problems/${problem.slug}/history`
      }
    ];
    for (const notification of notifications) {
      if (notification.userId === user.id) continue;
      const preference = await tx.notificationPreference.findUnique({
        where: {
          userId_type: {
            userId: notification.userId,
            type: NotificationType.PROBLEM_ATTRIBUTION_TRANSFERRED
          }
        },
        select: { enabled: true }
      });
      if (preference?.enabled === false) continue;
      await tx.notification.create({
        data: {
          ...notification,
          actorId: user.id,
          type: NotificationType.PROBLEM_ATTRIBUTION_TRANSFERRED
        }
      });
    }

    return {
      previousAuthor: problem.author,
      problemSlug: problem.slug,
      targetUser
    };
  });

  revalidatePath("/", "layout");
  revalidatePath("/problems");
  revalidatePath("/users");
  revalidatePath("/me");
  revalidatePath(`/profile/${transfer.previousAuthor.profileSlug}`);
  revalidatePath(`/profile/${transfer.targetUser.profileSlug}`);
  revalidatePath(`/problems/${transfer.problemSlug}`);
  revalidatePath(`/problems/${transfer.problemSlug}/edit`);
  revalidatePath(`/problems/${transfer.problemSlug}/history`);
  redirect(`/problems/${transfer.problemSlug}/edit?attribution=transferred` as Route);
}

export async function deleteProblemAction(problemId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:delete:${user.id}`, 10, 60_000);
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { id: true, slug: true, translationGroupId: true }
  });

  if (!problem) throw new Error("Problem not found.");
  const problemFamily = await prisma.problem.findMany({
    where: { translationGroupId: problem.translationGroupId },
    orderBy: { createdAt: "asc" },
    select: { authorId: true, slug: true, title: true, translatedFromProblemId: true }
  });
  const familyOwner = problemFamily.find((translation) => translation.translatedFromProblemId === null)
    ?? problemFamily[0];
  if (!familyOwner || !canArchiveProblem(user, familyOwner)) {
    throw new Error("You cannot delete this problem.");
  }

  const archivedSlugs: string[] = [];
  await prisma.$transaction(async (tx) => {
    await acquireTransactionLock(tx, `problem-edit:${problem.translationGroupId}`);
    const activeTranslations = await tx.problem.findMany({
      where: {
        translationGroupId: problem.translationGroupId,
        status: { not: ProblemStatus.ARCHIVED }
      },
      orderBy: { id: "asc" },
      include: problemRevisionSnapshotInclude
    });

    for (const translation of activeTranslations) {
      await ensureProblemSnapshotRevision(tx, translation);
    }

    const activeIds = activeTranslations.map((translation) => translation.id);
    // Deleting a problem archives its entire translation family, so withdraw the entry too.
    // Run even for an already archived family to repair older lingering submissions.
    await tx.problemContestSubmission.deleteMany({
      where: { translationGroupId: problem.translationGroupId }
    });
    if (activeIds.length === 0) return;

    await tx.problem.updateMany({
      where: { id: { in: activeIds } },
      data: {
        status: ProblemStatus.ARCHIVED,
        listed: false,
        version: { increment: 1 }
      }
    });
    await tx.internalLink.deleteMany({
      where: {
        sourceType: SourceType.PROBLEM,
        sourceId: { in: activeIds }
      }
    });

    for (const translation of activeTranslations) {
      const archived = await problemSnapshotSource(tx, translation.id);
      await tx.pageRevision.create({
        data: {
          pageType: SourceType.PROBLEM,
          pageId: translation.id,
          markdown: archived.bodyMarkdown,
          problemVersion: archived.version,
          problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(archived)),
          editedById: user.id,
          editSummary: "Problem deleted"
        }
      });
      archivedSlugs.push(translation.slug);
    }
  });

  revalidatePath("/");
  revalidatePath("/problems");
  for (const slug of archivedSlugs) {
    revalidatePath(`/problems/${slug}`);
  }
  revalidatePath("/contest");
  revalidatePath("/contest/edit");
  revalidatePath("/users");
  if (archivedSlugs.length > 0) {
    await notifyAdminsOfProblemDeletion({
      actorId: user.id,
      actorName: displayNameForUser(user),
      problemTitle: familyOwner.title,
      problemSlug: familyOwner.slug
    });
  }
  redirect("/problems");
}

export async function markProblemReviewedAction(problemId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:review:${user.id}`, 30, 60_000);
  const notification = await prisma.$transaction(async (tx) => {
    const problem = await problemSnapshotSource(tx, problemId);
    if (!canReviewProblem(user, problem)) {
      throw new Error("You cannot review this problem.");
    }
    await acquireTransactionLock(tx, `problem-edit:${problem.translationGroupId}`);
    const current = await problemSnapshotSource(tx, problemId);
    if (!canReviewProblem(user, current)) {
      throw new Error("You cannot review this problem.");
    }
    // A concurrent reviewer may have already validated this version while we waited.
    if (current.qualityStatus === QualityStatus.REVIEWED && !current.needsReviewAfterEdit) return null;
    await ensureProblemSnapshotRevision(tx, current);
    const reviewed = await tx.problem.update({
      where: { id: problemId },
      data: {
        qualityStatus: QualityStatus.REVIEWED,
        needsReviewAfterEdit: false,
        reviewedById: user.id,
        // Confirming an edit does not move a reviewed problem up the list.
        ...(current.qualityStatus !== QualityStatus.REVIEWED ? { reviewedAt: new Date() } : {}),
        version: { increment: 1 }
      }
    });
    const reviewedSnapshot = await problemSnapshotSource(tx, reviewed.id);
    await tx.pageRevision.create({
      data: {
        pageType: SourceType.PROBLEM,
        pageId: reviewed.id,
        markdown: reviewedSnapshot.bodyMarkdown,
        problemVersion: reviewedSnapshot.version,
        problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(reviewedSnapshot)),
        editedById: user.id,
        editSummary: "Problem reviewed"
      }
    });
    return insertNotification(tx, {
      userId: reviewed.authorId,
      actorId: user.id,
      type: NotificationType.PROBLEM_REVIEWED,
      title: "Your problem has been reviewed",
      body: reviewed.title,
      href: contentLanguageViewHref("/problems", reviewed.slug, reviewed.language)
    });
  });

  if (notification) revalidatePath("/", "layout");
  revalidatePath("/problems");
  revalidatePath(`/problems/${problemSlug}`);
  revalidatePath(`/problems/${problemSlug}/edit`);
  revalidatePath(`/problems/${problemSlug}/history`);
}

export async function downgradeProblemQualityStatusAction(
  problemId: number,
  problemSlug: string,
  formData: FormData
) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:downgrade:${user.id}`, 20, 60_000);

  const requestedStatus = String(formData.get("status") ?? "");
  if (!Object.values(QualityStatus).includes(requestedStatus as QualityStatus)) {
    throw new Error("Invalid problem status.");
  }
  const nextStatus = requestedStatus as QualityStatus;
  const reason = requiredBoundedText(formData.get("reason"), CONTENT_LIMITS.shortText, "Reason");

  const result = await prisma.$transaction(async (tx) => {
    const problem = await problemSnapshotSource(tx, problemId);
    if (!canDowngradeProblemQualityStatus(user, problem, nextStatus)) {
      throw new Error("You cannot change this problem to that status.");
    }
    await acquireTransactionLock(tx, `problem-edit:${problem.translationGroupId}`);
    const current = await problemSnapshotSource(tx, problemId);
    if (!canDowngradeProblemQualityStatus(user, current, nextStatus)) {
      throw new Error("You cannot change this problem to that status.");
    }
    await ensureProblemSnapshotRevision(tx, current);
    const updated = await tx.problem.update({
      where: { id: problemId },
      data: {
        qualityStatus: nextStatus,
        needsReviewAfterEdit: false,
        reviewedById: null,
        reviewedAt: null,
        version: { increment: 1 }
      }
    });
    const updatedSnapshot = await problemSnapshotSource(tx, updated.id);
    await tx.pageRevision.create({
      data: {
        pageType: SourceType.PROBLEM,
        pageId: updated.id,
        markdown: updatedSnapshot.bodyMarkdown,
        problemVersion: updatedSnapshot.version,
        problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(updatedSnapshot)),
        editedById: user.id,
        editSummary: `Status changed from ${current.qualityStatus.toLowerCase()} to ${nextStatus.toLowerCase()}: ${reason}`
      }
    });
    return { current, updated };
  });

  revalidatePath("/problems");
  revalidatePath(`/problems/${problemSlug}`);
  revalidatePath(`/problems/${problemSlug}/edit`);
  revalidatePath(`/problems/${problemSlug}/history`);

  if (result.current.qualityStatus !== result.updated.qualityStatus) {
    const recipientIds = await contentParticipantIds({
      pageType: SourceType.PROBLEM,
      pageId: result.updated.id,
      primaryAuthorId: result.updated.authorId,
      actorId: user.id
    });
    await Promise.all(
      recipientIds.map((userId) =>
        createNotification({
          userId,
          actorId: user.id,
          type: NotificationType.PROBLEM_EDITED,
          title: "Problem status changed",
          body: `${displayNameForUser(user)} changed "${result.updated.title}" from ${result.current.qualityStatus.toLowerCase()} to ${result.updated.qualityStatus.toLowerCase()}: ${reason}`,
          href: `/problems/${problemSlug}/history`
        })
      )
    );
  }
}

export async function rollbackProblemRevisionAction(problemId: number, revisionId: number, expectedVersion: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:rollback:${user.id}`, 8, 60_000);
  const [revision, existingProblem] = await Promise.all([
    prisma.pageRevision.findFirst({
      where: {
        id: revisionId,
        pageType: SourceType.PROBLEM,
        pageId: problemId
      }
    }),
    prisma.problem.findUnique({
      where: { id: problemId },
      select: { authorId: true, translationGroupId: true }
    })
  ]);

  if (!revision) throw new Error("Revision not found.");
  if (!existingProblem) throw new Error("Problem not found.");
  if (!canRollbackProblem(user, existingProblem)) {
    throw new Error("You cannot roll back this problem.");
  }

  const problem = await prisma.$transaction(async (tx) => {
    await acquireTransactionLock(tx, `problem-edit:${existingProblem.translationGroupId}`);
    const current = await problemSnapshotSource(tx, problemId);
    if (current.version !== expectedVersion) {
      throw new Error("This problem changed after the history page was opened. Reload before rolling back.");
    }
    await ensureProblemSnapshotRevision(tx, current);

    const snapshot = parseProblemRevisionSnapshot(revision.problemSnapshot);
    const markdown = snapshot?.bodyMarkdown ?? revision.markdown;
    const slug = await renamedContentSlug(tx, "problem", current, snapshot?.title ?? current.title, user.id);
    const updateResult = await tx.problem.updateMany({
      where: { id: problemId, version: expectedVersion },
      data: {
        slug,
        ...(snapshot
          ? {
              title: snapshot.title,
              ...(snapshot.historyMarkdown !== undefined ? contentHistory(snapshot) : {}),
              ...(snapshot.additionalConceptSlugs !== undefined ? { additionalConceptSlugs: snapshot.additionalConceptSlugs, additionalConceptNotations: snapshot.additionalConceptNotations ?? {} } : {}),
              language: snapshot.language,
              difficulty: snapshot.difficulty,
              domain: snapshot.domains.find((item) => !item.spoiler)?.domain ?? MathDomain.OTHER,
              origin: snapshot.origin,
              originChapter: snapshot.originChapter,
              originPage: snapshot.originPage,
              originNote: snapshot.originNote,
              knownSourceId: snapshot.knownSourceId,
              listed: snapshot.listed,
              isExercise: snapshot.isExercise,
              isOriginal: snapshot.isOriginal ?? current.isOriginal,
              isConjecture: snapshot.isConjecture,
              styles: snapshot.styles,
              showRelatedProblems: snapshot.showRelatedProblems,
              canAppearOnFrontPage: snapshot.canAppearOnFrontPage,
              status: snapshot.status,
              // Restore content without restoring or invalidating past reviews.
              qualityStatus: current.qualityStatus,
              verificationMode: snapshot.verificationMode,
              verificationPrompt: snapshot.verificationPrompt,
              verificationAnswer: snapshot.verificationAnswer,
              translatedFromRevisionId: snapshot.translatedFromRevisionId
            }
          : {}),
        bodyMarkdown: markdown,
        bodyHtml: await renderMarkdownContent(markdown),
        version: { increment: 1 }
      }
    });
    if (updateResult.count !== 1) throw new Error("This problem changed while the rollback was being applied.");

    await syncInternalLinks(SourceType.PROBLEM, problemId, contentWithHistory(markdown, snapshot?.historyMarkdown !== undefined ? snapshot : current), tx, snapshot?.language ?? current.language, snapshot?.additionalConceptSlugs ?? current.additionalConceptSlugs, snapshot?.additionalConceptSlugs === undefined ? current.additionalConceptNotations : snapshot.additionalConceptNotations);
    if (snapshot) {
      if (snapshot.citations !== undefined) await syncProblemCitations(tx, problemId, snapshot.citations, { historical: snapshot.citations.flatMap((item) => item.referenceId === null ? [] : [item.referenceId]) });
      await syncProblemDomains(tx, problemId, snapshot.domains);
      await syncProblemRelationGroups(tx, problemId, problemSnapshotRelationInput(snapshot));
      await syncProblemTags(problemId, problemSnapshotTagInput(snapshot.tags), tx);
      await syncProblemSpoilerTags(problemId, problemSnapshotTagInput(snapshot.spoilerTags), tx);
    }

    const siblingCandidates = snapshot
      ? await tx.problem.findMany({
          where: {
            translationGroupId: current.translationGroupId,
            id: { not: problemId },
            OR: [
              ...(snapshot.citations !== undefined ? [{ id: { not: problemId } }] : []),
              snapshot.difficulty === null
                ? { difficulty: { not: null } }
                : { OR: [{ difficulty: null }, { difficulty: { not: snapshot.difficulty } }] },
              { canAppearOnFrontPage: { not: snapshot.canAppearOnFrontPage } },
              { isExercise: { not: snapshot.isExercise } },
              ...(snapshot.isOriginal !== undefined ? [{ isOriginal: { not: snapshot.isOriginal } }] : []),
              { isConjecture: { not: snapshot.isConjecture } },
              { NOT: { styles: { equals: snapshot.styles } } },
              { showRelatedProblems: { not: snapshot.showRelatedProblems } },
              snapshot.knownSourceId === null
                ? { knownSourceId: { not: null } }
                : { OR: [{ knownSourceId: null }, { knownSourceId: { not: snapshot.knownSourceId } }] }
            ]
          },
          select: { id: true }
        })
      : [];
    for (const sibling of siblingCandidates) {
      await ensureProblemSnapshotRevision(tx, await problemSnapshotSource(tx, sibling.id));
      if (snapshot?.citations !== undefined) {
        const existing = parseProblemCitations(await tx.problemLibraryReference.findMany({ where: { problemId: sibling.id }, orderBy: { position: "asc" } }));
        const translated = translatedProblemCitations(parseProblemCitations(current.libraryReferences), snapshot.citations, existing);
        await syncProblemCitations(tx, sibling.id, translated, { historical: snapshot.citations.flatMap((item) => item.referenceId === null ? [] : [item.referenceId]) });
      }
    }
    if (snapshot && siblingCandidates.length) {
      await tx.problem.updateMany({
        where: { id: { in: siblingCandidates.map((item) => item.id) } },
        data: {
          difficulty: snapshot.difficulty,
          isExercise: snapshot.isExercise,
          ...(snapshot.isOriginal !== undefined ? { isOriginal: snapshot.isOriginal } : {}),
          isConjecture: snapshot.isConjecture,
          styles: snapshot.styles,
          showRelatedProblems: snapshot.showRelatedProblems,
          canAppearOnFrontPage: snapshot.canAppearOnFrontPage,
          knownSourceId: snapshot.knownSourceId,
          version: { increment: 1 }
        }
      });
    }

    const restored = await problemSnapshotSource(tx, problemId);
    await tx.pageRevision.create({
      data: {
        pageType: SourceType.PROBLEM,
        pageId: problemId,
        markdown: restored.bodyMarkdown,
        problemVersion: restored.version,
        problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(restored)),
        editedById: user.id,
        editSummary: `Rolled back to revision ${revision.id}`
      }
    });

    const siblingSlugs: string[] = [];
    for (const sibling of siblingCandidates) {
      const siblingAfter = await problemSnapshotSource(tx, sibling.id);
      siblingSlugs.push(siblingAfter.slug);
      await tx.pageRevision.create({
        data: {
          pageType: SourceType.PROBLEM,
          pageId: siblingAfter.id,
          markdown: siblingAfter.bodyMarkdown,
          problemVersion: siblingAfter.version,
          problemSnapshot: problemRevisionSnapshotJson(buildProblemRevisionSnapshot(siblingAfter)),
          editedById: user.id,
          editSummary: `Shared settings restored from ${restored.language} translation`
        }
      });
    }

    return { restored, siblingSlugs, previousSlug: current.slug };
  });

  revalidatePath(`/problems/${problem.previousSlug}`, "layout");
  revalidatePath(`/problems/${problem.restored.slug}`);
  revalidatePath(`/problems/${problem.restored.slug}/edit`);
  revalidatePath(`/problems/${problem.restored.slug}/history`);
  for (const siblingSlug of problem.siblingSlugs) {
    revalidatePath(`/problems/${siblingSlug}`);
    revalidatePath(`/problems/${siblingSlug}/edit`);
    revalidatePath(`/problems/${siblingSlug}/history`);
  }
  redirect(contentLanguageViewHref("/problems", problem.restored.slug, problem.restored.language) as Route);
}

export async function startAttemptAction(problemId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`attempt:start:${user.id}`, 60, 60_000);
  const now = new Date();
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { authorId: true, title: true, translationGroupId: true }
  });
  if (!problem) throw new Error("Problem not found.");
  const translations = await prisma.problem.findMany({
    where: { translationGroupId: problem.translationGroupId },
    select: { id: true, slug: true }
  });

  const translationIds = translations.map((translation) => translation.id);
  const existingAttempt = await prisma.problemAttempt.findFirst({
    where: {
      userId: user.id,
      problemId: { in: translationIds }
    },
    select: { id: true }
  });

  const createdAttempts = await prisma.problemAttempt.createMany({
    data: translations.map((translation) => ({
      userId: user.id,
      problemId: translation.id,
      startedAt: now,
      discussionUnlockAt: unlockDate(now)
    })),
    skipDuplicates: true
  });

  await recordRecommendationOutcomeIfRelevant({
    userId: user.id,
    eventType: RecommendationEventType.STARTED,
    problem: { id: problemId, translationGroupId: problem.translationGroupId },
    now
  });

  if (!existingAttempt && createdAttempts.count > 0 && problem.authorId !== user.id) {
    const previousNotification = await prisma.notification.findFirst({
      where: {
        userId: problem.authorId,
        actorId: user.id,
        type: NotificationType.PROBLEM_ATTEMPTED,
        href: { in: translations.map((translation) => `/problems/${translation.slug}`) }
      },
      select: { id: true }
    });

    if (!previousNotification) {
      await createNotification({
        userId: problem.authorId,
        actorId: user.id,
        type: NotificationType.PROBLEM_ATTEMPTED,
        title: "Someone is working on your problem",
        body: `${displayNameForUser(user)} started working on "${problem.title}".`,
        href: `/problems/${problemSlug}`
      });
    }
  }

  revalidatePath("/problems");
  for (const translation of translations) revalidatePath(`/problems/${translation.slug}`);
  revalidatePath("/me");
}

export async function unmarkProblemAttemptAction(problemId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`attempt:remove:${user.id}`, 60, 60_000);
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { translationGroupId: true }
  });
  if (!problem) throw new Error("Problem not found.");
  const translations = await prisma.problem.findMany({
    where: { translationGroupId: problem.translationGroupId },
    select: { id: true, slug: true }
  });

  await prisma.problemAttempt.deleteMany({
    where: {
      userId: user.id,
      problemId: { in: translations.map((translation) => translation.id) },
      status: { not: AttemptStatus.SOLVED }
    }
  });

  revalidatePath("/problems");
  for (const translation of translations) revalidatePath(`/problems/${translation.slug}`);
  revalidatePath("/me");
}

/** Marks the problem solved; returns true when it was not already solved. */
async function markSolvedNow(
  problemId: number,
  problemSlug: string,
  user: { id: number; username: string; profileSlug: string; displayName?: string | null }
): Promise<boolean> {
  const now = new Date();
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { authorId: true, title: true, translationGroupId: true }
  });
  if (!problem) throw new Error("Problem not found.");
  const translations = await prisma.problem.findMany({
    where: { translationGroupId: problem.translationGroupId },
    select: { id: true, slug: true }
  });
  const translationIds = translations.map((translation) => translation.id);
  const wasAlreadySolved = Boolean(
    await prisma.problemAttempt.findFirst({
      where: { userId: user.id, problemId: { in: translationIds }, status: "SOLVED" },
      select: { id: true }
    })
  );

  await prisma.$transaction(async (tx) => {
    await tx.problemAttempt.createMany({
      data: translationIds.map((translationProblemId) => ({
        userId: user.id,
        problemId: translationProblemId,
        startedAt: now,
        discussionUnlockAt: unlockDate(now),
        status: "SOLVED" as const,
        solvedAt: now
      })),
      skipDuplicates: true
    });
    await tx.problemAttempt.updateMany({
      where: {
        userId: user.id,
        problemId: { in: translationIds },
        status: { not: "SOLVED" }
      },
      data: { status: "SOLVED", solvedAt: now }
    });
    await tx.problemAttempt.updateMany({
      where: {
        userId: user.id,
        problemId: { in: translationIds },
        status: "SOLVED",
        solvedAt: null
      },
      data: { solvedAt: now }
    });
    await recordRecommendationOutcomeIfRelevant({
      userId: user.id,
      eventType: RecommendationEventType.SOLVED,
      problem: { id: problemId, translationGroupId: problem.translationGroupId },
      now
    }, tx);
    await tx.problemRecommendationExposure.deleteMany({
      where: { userId: user.id, translationGroupId: problem.translationGroupId }
    });
  });

  for (const translation of translations) revalidatePath(`/problems/${translation.slug}`);
  revalidatePath("/problems");
  revalidatePath(`/profile/${user.profileSlug}`);
  revalidatePath("/me");
  if (problem.authorId !== user.id && !wasAlreadySolved) {
    await createNotification({
      userId: problem.authorId,
      actorId: user.id,
      type: NotificationType.PROBLEM_SOLVED,
      title: "Your problem was solved",
      body: `${displayNameForUser(user)} solved "${problem.title}".`,
      href: `/problems/${problemSlug}`
    });
  }
  if (!wasAlreadySolved) {
    await checkSolveAchievements(user.id);
    if (problem && problem.authorId !== user.id) {
      await checkProblemSolvedByOthersAchievements(problem.authorId);
    }
  }
  return !wasAlreadySolved;
}

export async function markProblemSolvedAction(problemId: number, problemSlug: string, formData?: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:solve:${user.id}`, 30, 60_000);
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: {
      id: true,
      title: true,
      slug: true,
      authorId: true,
      verificationMode: true,
      verificationAnswer: true,
      language: true,
      isConjecture: true,
      translationGroupId: true
    }
  });

  if (!problem) throw new Error("Problem not found.");
  if (problem.isConjecture) throw new Error("Conjectures cannot be marked as solved.");

  if (problem.authorId === user.id) {
    await markSolvedNow(problemId, problemSlug, user);
    return;
  }

  if (problem.verificationMode === ProblemVerificationMode.SELF_CHECK) {
    const answer = boundedText(formData?.get("verificationAnswer"), CONTENT_LIMITS.mediumText, "Verification answer");
    if (!verificationMatches(problem.verificationAnswer, answer)) {
      redirect(contentLanguageViewHref("/problems", problemSlug, problem.language, { verification: "incorrect" }) as Route);
    }
    if (await markSolvedNow(problemId, problemSlug, user)) {
      await queueLikePromptAfterSolve(user.id, problem.translationGroupId);
    }
    return;
  }

  if (problem.verificationMode === ProblemVerificationMode.AUTHOR_REVIEW && problem.authorId !== user.id) {
    const answer = boundedText(formData?.get("verificationAnswer"), CONTENT_LIMITS.longNote, "Verification explanation");
    if (!answer) throw new Error("Please explain your answer before requesting review.");

    const request = await prisma.problemVerificationRequest.create({
      data: {
        problemId,
        userId: user.id,
        answer
      }
    });
    await createNotification({
      userId: problem.authorId,
      actorId: user.id,
      type: NotificationType.VERIFICATION_REQUESTED,
      title: "Solution review requested",
      body: `${displayNameForUser(user)} requested verification for "${problem.title}".`,
      href: `/problems/${problem.slug}/verification/${request.id}`
    });
    revalidatePath(`/problems/${problemSlug}`);
    return;
  }

  if (await markSolvedNow(problemId, problemSlug, user)) {
    await queueLikePromptAfterSolve(user.id, problem.translationGroupId);
  }
}

/** Leaves a short-lived marker so the problem page can invite the solver to like the problem. */
async function queueLikePromptAfterSolve(userId: number, translationGroupId: string) {
  if (!(await shouldPromptLikeAfterSolve(userId, translationGroupId))) return;
  (await cookies()).set(LIKE_PROMPT_COOKIE, translationGroupId, {
    httpOnly: false,
    maxAge: LIKE_PROMPT_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
  });
}

export async function unmarkProblemSolvedAction(problemId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`problem:unsolve:${user.id}`, 30, 60_000);

  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { translationGroupId: true }
  });
  if (!problem) throw new Error("Problem not found.");
  const translations = await prisma.problem.findMany({
    where: { translationGroupId: problem.translationGroupId },
    select: { id: true, slug: true }
  });

  await prisma.problemAttempt.updateMany({
    where: {
      userId: user.id,
      problemId: { in: translations.map((translation) => translation.id) },
      status: "SOLVED"
    },
    data: { status: "STARTED", solvedAt: null }
  });

  revalidatePath("/problems");
  for (const translation of translations) revalidatePath(`/problems/${translation.slug}`);
  revalidatePath(`/profile/${user.profileSlug}`);
  revalidatePath("/me");
}

export async function reviewProblemVerificationAction(requestId: number, decision: "APPROVED" | "REJECTED") {
  const user = await requireVerifiedUser();
  await assertRateLimit(`verification-review:${user.id}`, 30, 60_000);
  const request = await prisma.problemVerificationRequest.findUnique({
    where: { id: requestId },
    include: {
      user: { select: { id: true, username: true, profileSlug: true } },
      problem: {
        select: {
          id: true,
          slug: true,
          title: true,
          authorId: true,
          translationGroupId: true,
          isConjecture: true
        }
      }
    }
  });

  if (!request) throw new Error("Verification request not found.");
  if (!canReviewProblemVerification(user, request.problem)) {
    throw new Error("You cannot review this verification request.");
  }
  if (request.status !== "PENDING") {
    revalidatePath(`/problems/${request.problem.slug}`);
    return;
  }
  if (decision === "APPROVED" && request.problem.isConjecture) {
    throw new Error("Conjectures cannot be marked as solved.");
  }
  const translatedProblems = await prisma.problem.findMany({
    where: { translationGroupId: request.problem.translationGroupId },
    select: { id: true, slug: true }
  });
  const translatedProblemIds = translatedProblems.map((problem) => problem.id);

  await prisma.$transaction(async (tx) => {
    await tx.problemVerificationRequest.update({
      where: { id: request.id },
      data: {
        status: decision,
        reviewerId: user.id,
        reviewedAt: new Date()
      }
    });

    if (decision === "APPROVED") {
      const now = new Date();
      await tx.problemAttempt.createMany({
        data: translatedProblemIds.map((translatedProblemId) => ({
          userId: request.userId,
          problemId: translatedProblemId,
          startedAt: now,
          discussionUnlockAt: unlockDate(now),
          status: "SOLVED" as const,
          solvedAt: now
        })),
        skipDuplicates: true
      });
      await tx.problemAttempt.updateMany({
        where: {
          userId: request.userId,
          problemId: { in: translatedProblemIds },
          status: { not: "SOLVED" }
        },
        data: { status: "SOLVED", solvedAt: now }
      });
      await tx.problemAttempt.updateMany({
        where: {
          userId: request.userId,
          problemId: { in: translatedProblemIds },
          status: "SOLVED",
          solvedAt: null
        },
        data: { solvedAt: now }
      });
    }
  });

  if (decision === "APPROVED") {
    await checkSolveAchievements(request.userId);
    if (request.problem.authorId !== request.userId) {
      await checkProblemSolvedByOthersAchievements(request.problem.authorId);
    }
  }

  await createNotification({
    userId: request.userId,
    actorId: user.id,
    type: decision === "APPROVED" ? NotificationType.VERIFICATION_APPROVED : NotificationType.VERIFICATION_REJECTED,
    title: decision === "APPROVED" ? "Solution verified" : "Solution review rejected",
    body:
      decision === "APPROVED"
        ? `Your answer to "${request.problem.title}" was accepted.`
        : `Your answer to "${request.problem.title}" was not accepted yet.`,
    href: `/problems/${request.problem.slug}/verification/${request.id}`
  });

  revalidatePath(`/problems/${request.problem.slug}`);
  for (const translatedProblem of translatedProblems) revalidatePath(`/problems/${translatedProblem.slug}`);
  revalidatePath(`/problems/${request.problem.slug}/verification/${request.id}`);
  revalidatePath(`/profile/${request.user.profileSlug}`);
  revalidatePath("/me");
}

export async function createVerificationMessageAction(requestId: number, problemSlug: string, formData: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`verification-message:${user.id}`, 20, 60_000);
  const bodyMarkdown = requiredBoundedText(
    formData.get("bodyMarkdown"),
    CONTENT_LIMITS.discussionPost,
    "Verification message"
  );
  const request = await prisma.problemVerificationRequest.findUnique({
    where: { id: requestId },
    include: {
      problem: { select: { id: true, slug: true, title: true, authorId: true } },
      user: { select: { id: true, username: true, displayName: true } }
    }
  });

  if (!request || request.problem.slug !== problemSlug) {
    throw new Error("Verification request not found.");
  }
  if (request.status !== "PENDING") {
    throw new Error("This verification request is already closed.");
  }

  if (!canJoinVerificationDiscussion(user, request)) {
    throw new Error("You cannot join this verification discussion.");
  }

  await prisma.problemVerificationMessage.create({
    data: {
      requestId,
      authorId: user.id,
      bodyMarkdown,
      bodyHtml: await renderMarkdownContent(bodyMarkdown)
    }
  });

  const recipientIds = new Set<number>();
  recipientIds.add(request.userId);
  recipientIds.add(request.problem.authorId);
  recipientIds.delete(user.id);

  await Promise.all(
    [...recipientIds].map((recipientId) =>
      createNotification({
        userId: recipientId,
        actorId: user.id,
        type: NotificationType.VERIFICATION_MESSAGE,
        title: "New verification message",
        body: `${displayNameForUser(user)} replied about "${request.problem.title}".`,
        href: `/problems/${request.problem.slug}/verification/${request.id}`
      })
    )
  );

  revalidatePath(`/problems/${request.problem.slug}`);
  revalidatePath(`/problems/${request.problem.slug}/verification/${request.id}`);
}

export async function updateVerificationMessageAction(messageId: number, problemSlug: string, formData: FormData) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`verification-message-edit:${user.id}`, 30, 60_000);
  const bodyMarkdown = requiredBoundedText(
    formData.get("bodyMarkdown"),
    CONTENT_LIMITS.discussionPost,
    "Verification message"
  );
  const message = await prisma.problemVerificationMessage.findUnique({
    where: { id: messageId },
    include: {
      request: {
        include: {
          problem: { select: { id: true, slug: true, title: true, authorId: true } }
        }
      }
    }
  });

  if (!message || message.request.problem.slug !== problemSlug) {
    throw new Error("Verification message not found.");
  }
  if (!canJoinVerificationDiscussion(user, message.request)) {
    throw new Error("You cannot join this verification discussion.");
  }
  if (!canEditVerificationMessage(user, message)) {
    throw new Error("You cannot edit this verification message.");
  }

  await prisma.problemVerificationMessage.update({
    where: { id: message.id },
    data: {
      bodyMarkdown,
      bodyHtml: await renderMarkdownContent(bodyMarkdown)
    }
  });

  revalidatePath(`/problems/${message.request.problem.slug}`);
  revalidatePath(`/problems/${message.request.problem.slug}/verification/${message.request.id}`);
}

export async function deleteVerificationMessageAction(messageId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`verification-message-delete:${user.id}`, 30, 60_000);
  const message = await prisma.problemVerificationMessage.findUnique({
    where: { id: messageId },
    include: {
      request: {
        include: {
          problem: { select: { id: true, slug: true, title: true, authorId: true } }
        }
      }
    }
  });

  if (!message || message.request.problem.slug !== problemSlug) {
    throw new Error("Verification message not found.");
  }
  if (!canJoinVerificationDiscussion(user, message.request)) {
    throw new Error("You cannot join this verification discussion.");
  }
  if (!canEditVerificationMessage(user, message)) {
    throw new Error("You cannot delete this verification message.");
  }

  await prisma.problemVerificationMessage.delete({ where: { id: message.id } });

  revalidatePath(`/problems/${message.request.problem.slug}`);
  revalidatePath(`/problems/${message.request.problem.slug}/verification/${message.request.id}`);
}

export async function toggleProblemFavoriteAction(problemId: number, problemSlug: string) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`favorite:${user.id}`, 60, 60_000);
  const translations = await toggleProblemFavoriteWithNotification(prisma, user.id, problemId);
  if (!translations.length) {
    revalidatePath(`/problems/${problemSlug}`);
    return;
  }

  for (const translation of translations) revalidatePath(`/problems/${translation.slug}`);
  revalidatePath("/problems");
  revalidatePath("/", "layout");
  revalidatePath("/notifications");
  revalidatePath("/tips");
  revalidatePath("/users");
  revalidatePath(`/profile/${user.profileSlug}`);
  revalidatePath(`/profile/${user.profileSlug}?view=favorites`);
  revalidatePath("/me");
}

export async function createDiscussionPostAction(
  problemId: number,
  returnToDiscussionOrFormData: boolean | FormData,
  maybeFormData?: FormData
) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`post:${user.id}`, 12, 60_000);
  const returnToDiscussion = typeof returnToDiscussionOrFormData === "boolean" ? returnToDiscussionOrFormData : false;
  const formData =
    typeof returnToDiscussionOrFormData === "boolean" ? maybeFormData : returnToDiscussionOrFormData;
  if (!(formData instanceof FormData)) throw new Error("Discussion message is missing.");
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: {
      slug: true,
      title: true,
      authorId: true,
      translationGroupId: true,
      thread: { select: { id: true } }
    }
  });

  if (!problem) throw new Error("Problem not found.");
  const bodyMarkdown = requiredBoundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.discussionPost, "Discussion message");
  const parent = await resolveDiscussionReply({ kind: "problem", id: problemId }, formData.get("parentId"), user);
  const typeInput = String(formData.get("type") ?? "COMMENT").toUpperCase();
  const type = Object.values(PostType).includes(typeInput as PostType) ? (typeInput as PostType) : PostType.COMMENT;
  const thread =
    problem.thread ??
    (await prisma.discussionThread.upsert({
      where: { problemId },
      update: {},
      create: { problemId },
      select: { id: true }
    }));
  const data = {
    parentId: parent?.id,
    threadId: thread.id,
    authorId: user.id,
    bodyMarkdown,
    bodyHtml: await renderMarkdownContent(bodyMarkdown),
    type
  };
  const create = (submissionKey?: string) => prisma.discussionPost.create({
    data: { ...data, submissionKey }, select: { id: true }
  });
  const post = formData.has("submissionKey")
    ? await saveDiscussionOnce({ kind: "problem", id: problemId }, user.id, formData, create)
    : { ...await create(), created: true };

  revalidatePath("/problems");
  revalidatePath(`/problems/${problem.slug}`);
  revalidatePath(`/problems/${problem.slug}/discussion`);
  if (post.created && type === PostType.HINT) {
    await checkHintAchievements(user.id);
  }
  if (post.created) {
    await notifyDiscussionFollowers({
      target: { kind: "problem", id: problemId },
      replyToAuthorId: parent?.authorId,
      authorIds: [problem.authorId],
      actorId: user.id,
      actorName: displayNameForUser(user),
      contentTitle: problem.title,
      href: `/problems/${problem.slug}/discussion#post-${post.id}`
    });
  }
  if (parent || formData.has("editorDraftReceipt")) await acknowledgeCitationDraft(formData);
  if (!returnToDiscussion) redirect(`/problems/${problem.slug}`);
  return post.id;
}

export async function updateDiscussionPostAction(
  postId: number,
  problemSlug: string,
  returnToDiscussionOrFormData: boolean | FormData,
  maybeFormData?: FormData
) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`discussion-post:update:${user.id}`, 30, 60_000);
  const returnToDiscussion = typeof returnToDiscussionOrFormData === "boolean" ? returnToDiscussionOrFormData : false;
  const formData =
    typeof returnToDiscussionOrFormData === "boolean" ? maybeFormData : returnToDiscussionOrFormData;
  if (!(formData instanceof FormData)) throw new Error("Message content is missing.");
  const post = await prisma.discussionPost.findFirst({
    where: {
      id: postId,
      deletedAt: null,
      thread: { problem: { slug: problemSlug } }
    },
    select: { id: true, authorId: true, thread: { select: { problemId: true } } }
  });

  if (!post) throw new Error("Message not found.");
  await resolveDiscussionReply({ kind: "problem", id: post.thread.problemId }, null, user);
  if (!canEditDiscussionPost(user, post)) {
    throw new Error("You cannot edit this message.");
  }

  const bodyMarkdown = requiredBoundedText(formData.get("bodyMarkdown"), CONTENT_LIMITS.discussionPost, "Message");
  await prisma.discussionPost.update({
    where: { id: post.id },
    data: {
      bodyMarkdown,
      bodyHtml: await renderMarkdownContent(bodyMarkdown),
      editedAt: new Date()
    }
  });
  if (formData.has("editorDraftReceipt")) await acknowledgeCitationDraft(formData);

  revalidatePath(`/problems/${problemSlug}`);
  revalidatePath(`/problems/${problemSlug}/discussion`);
  if (!returnToDiscussion) redirect(`/problems/${problemSlug}`);
}

export async function deleteDiscussionPostAction(postId: number, problemSlug: string, returnToDiscussion = false) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`discussion-post:delete:${user.id}`, 30, 60_000);
  const post = await prisma.discussionPost.findFirst({
    where: {
      id: postId,
      deletedAt: null,
      thread: { problem: { slug: problemSlug } }
    },
    select: { id: true, authorId: true, thread: { select: { problemId: true } } }
  });

  if (!post) throw new Error("Message not found.");
  await resolveDiscussionReply({ kind: "problem", id: post.thread.problemId }, null, user);
  if (!canEditDiscussionPost(user, post)) {
    throw new Error("You cannot delete this message.");
  }

  await prisma.discussionPost.update({
    where: { id: post.id },
    data: { deletedAt: new Date() }
  });

  revalidatePath(`/problems/${problemSlug}`);
  revalidatePath(`/problems/${problemSlug}/discussion`);
  if (!returnToDiscussion) redirect(`/problems/${problemSlug}`);
}

export async function voteProblemAction(problemId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`vote:${user.id}`, 120, 60_000);
  const key = {
    userId: user.id,
    targetType: TargetType.PROBLEM,
    targetId: problemId
  };
  const existing = await prisma.vote.findUnique({
    where: { userId_targetType_targetId: key }
  });

  if (existing) {
    await prisma.vote.delete({ where: { userId_targetType_targetId: key } });
  } else {
    await prisma.vote.create({ data: { ...key, voteType: VoteType.UP } });
  }

  revalidatePath("/problems");
}
