import { LinkedConcepts } from "@/components/AdditionalConceptLinks";
import { ContentHistory } from "@/components/ContentHistory";
import { StatusDisclosure } from "@/components/StatusDisclosure";
import { redirectHistoricalContentSlug } from "@/lib/content-slug-redirect";
﻿import { ProblemVerificationMode } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";
import { FriendshipStatus, QualityStatus, ReportStatus, TargetType } from "@prisma/client";
import { Check, ChevronDown, Flag, Heart, History, Languages, Lightbulb, MessageCircle, Pencil, Target, ThumbsUp, Users } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { LIKE_PROMPT_COOKIE } from "@/lib/problem-like-prompt";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ActionFeedbackForm } from "@/components/ActionFeedbackForm";
import { AutoClosingDetails } from "@/components/AutoClosingDetails";
import { ContentTranslations } from "@/components/ContentTranslations";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { ContentPreviewButton } from "@/components/ContentPreviewButton";
import { Difficulty } from "@/components/Difficulty";
import { GuestContentViewGate } from "@/components/GuestContentViewGate";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { ParticleBurstZone } from "@/components/ParticleBurstZone";
import { ProblemChallengeLauncher } from "@/components/ProblemChallengeLauncher";
import { ProblemContestNotice } from "@/components/ProblemContestNotice";
import { HintSolutionField } from "@/components/HintSolutionField";
import { ProblemHints } from "@/components/ProblemHints";
import { GuidedExercises, type GuidedExerciseView } from "@/components/GuidedExercises";
import { canAddGuidedExercise, canChangeGuidedExerciseAuthor, canEditGuidedExercise, guidedExerciseInclude } from "@/lib/guided-exercises";
import { ProblemLikePromptDialog } from "@/components/ProblemLikePromptDialog";
import { ProblemReactions } from "@/components/ProblemReactions";
import { ProblemRecommendationExposure } from "@/components/ProblemRecommendationExposure";
import { SolutionHintForm } from "@/components/SolutionHintForm";
import { UserAvatar } from "@/components/UserAvatar";
import { UserName } from "@/components/UserName";
import { ConfirmSubmitButton } from "@/app/settings/ConfirmSubmitButton";
import { reportProblemAction } from "@/lib/actions/moderation-actions";
import {
  createProblemHintFromProblemAction,
  dismissProblemTranslationStaleNoticeAction,
  downgradeProblemQualityStatusAction,
  markProblemReviewedAction,
  markProblemSolvedAction,
  startAttemptAction,
  toggleProblemFavoriteAction,
  unmarkProblemAttemptAction,
  unmarkProblemSolvedAction
} from "@/lib/actions/problem-actions";
import {
  createProofFormAction,
  translateProofAction,
  voteProofAction
} from "@/lib/actions/proof-actions";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { RelatedArticles } from "@/components/articles/RelatedArticles";
import { translatedDomainLabel } from "@/lib/domains";
import { contentLanguageLabel } from "@/lib/languages";
import { LanguageField } from "@/components/LanguageField";
import { formatProblemSolvedDate, problemSolvedAt } from "@/lib/problem-solved-date";
import { avatarAchievementFromStats, contestAchievementStatsByUser, publicContestAchievementWhere } from "@/lib/problem-contests";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { markdownExcerpt } from "@/lib/metadata-text";
import { renderInlineMarkdown } from "@/lib/markdown";
import {
  canDowngradeProblemQualityStatus,
  canEditProblem,
  canProposeProblemEdit,
  canEditSolution,
  canReviewProblem,
  canUseAdminTools,
  canUseModerationTools,
  canViewArchivedProblem
} from "@/lib/permissions";
import { canPublishProblemEditForProblem } from "@/lib/problem-edit-access";
import { readerPageLinks } from "@/lib/citation-pages-db";
import { ProblemCitations } from "@/components/ProblemCitations";
import { withCitationImages } from "@/lib/citation-images";
import { parseProblemCitations, visibleProblemCitations } from "@/lib/problem-citations";
import { canRevealProblemCitations } from "@/lib/problem-citation-access";
import { localizedTranslation } from "@/lib/library-queries";
import { shouldShowOwnerProblemBanner, shouldShowOwnerSolvedBanner } from "@/lib/problem-owner-solved-banner";
import {
  missingProblemProofTranslationTarget,
  selectProblemProofsForPage
} from "@/lib/problem-proof-translations";
import { recommendationsForUser } from "@/lib/recommendation-engine";
import { groupProblemHints, selectProblemHintsForLanguage, solutionHintLinks } from "@/lib/problem-hints";
import { canViewProblem, visibleProblemWhere } from "@/lib/problem-visibility";
import { canViewProblemSolutions } from "@/lib/problem-solution-visibility";
import { COMMUNITY_ACCEPTED_PROOF_VOTES } from "@/lib/problems";
import { problemLinkClass } from "@/lib/problem-link";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { solutionConcernIsPublic } from "@/lib/solution-reports";
import {
  renderMarkdownCollectionForContentLanguage,
  resolveProblemLinksForLanguage
} from "@/lib/translated-markdown";
import { problemTranslationFreshness } from "@/lib/translation-freshness";
import {
  nextMissingTranslationLanguage,
  requestedTranslationLanguage,
  selectContentTranslation,
  TRANSLATION_VIEW_LANGUAGE_PARAM
} from "@/lib/translation-routing";
import { displayNameForUser } from "@/lib/user-display";

export const dynamic = "force-dynamic";

const DESKTOP_SOLVER_AVATAR_LIMIT = 16;
const MOBILE_SOLVER_AVATAR_LIMIT = 10;
const SOLVER_NAME_LIMIT = 3;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  await redirectHistoricalContentSlug("problem", slug);
  const problem = await prisma.problem.findUnique({
    where: { slug },
    select: {
      slug: true,
      title: true,
      bodyMarkdown: true,
      translationGroupId: true,
      qualityStatus: true
    }
  });
  if (!problem) return {};

  const translations = await prisma.problem.findMany({
    where: { translationGroupId: problem.translationGroupId },
    select: { slug: true, language: true }
  });
  const description = markdownExcerpt(problem.bodyMarkdown, "A Math Woods problem.");

  return {
    title: `${problem.title} - Math Woods`,
    description,
    alternates: {
      canonical: `/problems/${problem.slug}`,
      languages: Object.fromEntries(
        translations.map((translation) => [translation.language, `/problems/${translation.slug}`])
      )
    },
    openGraph: {
      title: problem.title,
      description,
      url: `/problems/${problem.slug}`,
      siteName: "Math Woods",
      type: "article"
    },
    twitter: {
      card: "summary",
      title: problem.title,
      description
    }
  };
}

function verificationStatusLabel(status: string) {
  return status.toLowerCase().replaceAll("_", " ");
}

function joinedSolverNames(names: string[], conjunction: "and" | "et") {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${conjunction} ${names.at(-1)}`;
}

const redesignCopy = {
  en: {
    solvedProgress: (done: number, total: number, domain: string) =>
      `Solved. You have solved ${done} of ${total} problems in ${domain}.`,
    ownerSolved: {
      activity: (count: number) => `${count} ${count === 1 ? "person has" : "people have"} solved this problem.`,
      nextStep: "To take it further",
      writeSolution: "Help readers learn from your problem by writing a solution.",
      writeSolutionAction: "Write a solution",
      addRelated: "Give readers another way into this problem by creating a related problem.",
      addRelatedAction: "Add related problems",
      exerciseProgression: "Make sure readers have enough easier exercises to build up to this one."
    },
    solverSummary: (names: string[], hiddenCount: number) => {
      const visibleNames = names.join(", ");
      return hiddenCount > 0
        ? `${visibleNames}, and ${hiddenCount} ${hiddenCount === 1 ? "other" : "others"} solved this too`
        : `${joinedSolverNames(names, "and")} solved this too`;
    },
    ownerSolverSummary: (names: string[], hiddenCount: number) => {
      const visibleNames = names.join(", ");
      return hiddenCount > 0
        ? `${visibleNames}, and ${hiddenCount} ${hiddenCount === 1 ? "other" : "others"} solved this problem`
        : `${joinedSolverNames(names, "and")} ${names.length === 1 ? "has" : "have"} solved this problem`;
    },
    allSolvers: "Everyone who solved this problem",
    showAllSolvers: (count: number) => `Show all ${count} people who solved this problem`,
    next: "Next, if you liked this one",
    open: "Open it",
    tiles: {
      solveSub: "Mark it done",
      verifySub: "Check your answer",
      attemptSub: "Keep it in your list",
      attemptedSub: "In your working list",
      favoriteSub: (count: number) => `${count} ${count === 1 ? "like" : "likes"}`
    },
    favoriteUsers: {
      summary: "See who liked this problem",
      title: "Liked by"
    },
    reactions: {
      howWasIt: "Share your thoughts",
      tooHard: "Too hard for me",
      tooEasy: "Too easy",
      feelsRight: "Difficulty feels right",
      more: "More problems like this",
      less: "Less problems like this",
      somethingElse: "Something else",
      rateDifficulty: "Rate the difficulty",
      currentDifficulty: "Current score",
      difficultyContext: "This score reflects both the level of the required concepts and the difficulty of the solution.",
      difficultyScale: "1–10: first steps · 11–25: beginner / high school · 26–50: intermediate / undergraduate · 51–70: advanced / master's · 71–90: expert · 91–100: research level",
      saveDifficulty: "Save my rating",
      difficultySavedSingular: "rating",
      difficultySavedPlural: "ratings"
    }
  },
  fr: {
    solvedProgress: (done: number, total: number, domain: string) =>
      `Résolu. Vous avez résolu ${done} problèmes sur ${total} en ${domain}.`,
    ownerSolved: {
      activity: (count: number) => `${count} personne${count === 1 ? " a" : "s ont"} résolu ce problème.`,
      nextStep: "Pour aller plus loin",
      writeSolution: "Aidez les lecteurs à apprendre grâce à votre problème en rédigeant une solution.",
      writeSolutionAction: "Rédiger une solution",
      addRelated: "Donnez aux lecteurs une autre façon d'aborder ce problème en ajoutant un problème lié.",
      addRelatedAction: "Ajouter des problèmes liés",
      exerciseProgression: "Vérifiez que les lecteurs disposent d'assez d'exercices plus faciles pour progresser jusqu'à celui-ci."
    },
    solverSummary: (names: string[], hiddenCount: number) => {
      const visibleNames = names.join(", ");
      if (hiddenCount > 0) {
        return `${visibleNames} et ${hiddenCount} autre${hiddenCount === 1 ? "" : "s"} ont aussi résolu ce problème`;
      }
      return `${joinedSolverNames(names, "et")} ${names.length === 1 ? "a" : "ont"} aussi résolu ce problème`;
    },
    ownerSolverSummary: (names: string[], hiddenCount: number) => {
      const visibleNames = names.join(", ");
      if (hiddenCount > 0) {
        return `${visibleNames} et ${hiddenCount} autre${hiddenCount === 1 ? "" : "s"} ont résolu ce problème`;
      }
      return `${joinedSolverNames(names, "et")} ${names.length === 1 ? "a" : "ont"} résolu ce problème`;
    },
    allSolvers: "Toutes les personnes qui ont résolu ce problème",
    showAllSolvers: (count: number) => `Afficher les ${count} personnes qui ont résolu ce problème`,
    next: "Ensuite, si celui-ci vous a plu",
    open: "Ouvrir",
    tiles: {
      solveSub: "Marquer comme résolu",
      verifySub: "Vérifier votre réponse",
      attemptSub: "Le garder dans votre liste",
      attemptedSub: "Dans votre liste de travail",
      favoriteSub: (count: number) => `${count} J’aime`
    },
    favoriteUsers: {
      summary: "Voir les personnes qui ont aimé ce problème",
      title: "Aimé par"
    },
    reactions: {
      howWasIt: "Donner votre avis",
      tooHard: "Trop difficile pour moi",
      tooEasy: "Trop facile",
      feelsRight: "Bonne difficulté",
      more: "Plus de problèmes comme celui-ci",
      less: "Moins de problèmes comme celui-ci",
      somethingElse: "Autre chose",
      rateDifficulty: "Évaluer la difficulté",
      currentDifficulty: "Score actuel",
      difficultyContext: "Ce score tient compte à la fois du niveau des notions nécessaires et de la difficulté de la résolution.",
      difficultyScale: "1–10 : premiers pas / collège · 11–25 : débutant / lycée · 26–50 : intermédiaire / licence · 51–70 : avancé / master · 71–90 : expert · 91–100 : niveau recherche",
      saveDifficulty: "Enregistrer ma note",
      difficultySavedSingular: "note",
      difficultySavedPlural: "notes"
    }
  }
} as const;

export default async function ProblemPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{
    challenge?: string;
    hint?: string;
    hintProof?: string;
    solution?: string;
    solutionTranslationError?: string;
    translateSolution?: string;
    translateHint?: string;
    guided?: string;
    verification?: string;
    editProposal?: string;
    viewLanguage?: string;
    tour?: string;
    recommended?: string;
  }>;
}) {
  const { slug } = await params;
  await redirectHistoricalContentSlug("problem", slug);
  const queryParams = searchParams ? await searchParams : {};
  const tourMode = queryParams.tour === "1";
  const user = await getCurrentUser();
  const [t, interfaceLocale] = await Promise.all([getTranslations(), getInterfaceLocale()]);
  const copy = redesignCopy[interfaceLocale];
  const preferredLanguage = await getPreferredContentLanguage();
  const problem = await prisma.problem.findUnique({
    where: { slug },
    include: {
      author: true,
      reviewedBy: true,
      knownSource: true,
      libraryReferences: {
        include: { reference: { include: { translations: true } } },
        orderBy: { position: "asc" }
      },
      domains: { orderBy: { position: "asc" } },
      spoilerTags: { include: { tag: true }, orderBy: { tag: { name: "asc" } } },
      guidedExercises: { orderBy: [{ position: "asc" }, { id: "asc" }], include: guidedExerciseInclude },
      thread: {
        include: {
          posts: {
            where: { deletedAt: null },
            select: { id: true },
            orderBy: { createdAt: "asc" }
          }
        }
      },
      proofs: {
        include: {
          author: true,
          translatedBy: true,
          _count: { select: { comments: true } }
        },
        orderBy: { createdAt: "asc" }
      },
      relatedGroups: {
        include: {
          relations: {
            include: { targetProblem: { include: { author: true } } },
            orderBy: { position: "asc" }
          }
        },
        orderBy: { position: "asc" }
      },
      translatedFromProblem: {
        select: { id: true, slug: true, title: true, language: true, authorId: true }
      }
    }
  });

  if (!problem) notFound();
  const translationCreator = problem.translatedFromProblemId
    ? await prisma.pageRevision.findFirst({
        where: { pageType: "PROBLEM", pageId: problem.id, isCreation: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { editedBy: true }
      })
    : null;
  const isOwnProblem = user?.id === problem.authorId;
  const likePromptGroupId = user ? (await cookies()).get(LIKE_PROMPT_COOKIE)?.value : undefined;
  const canViewArchived = canViewArchivedProblem(user, problem);
  if (problem.status === "ARCHIVED" && !canViewArchived) notFound();
  if (!canViewProblem(user, problem)) notFound();
  const proofFamily = await prisma.problemProof.findMany({
    where: { problem: { translationGroupId: problem.translationGroupId } },
    include: {
      author: true,
      translatedBy: true,
      problem: { select: { id: true, slug: true, language: true } },
      _count: { select: { comments: true } }
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });
  const selectedProofs = selectProblemProofsForPage(proofFamily, problem.id, problem.language);
  const proofProblemSlugById = new Map(selectedProofs.map((proof) => [proof.id, proof.problem.slug]));
  problem.proofs = selectedProofs.map(({ problem: _proofProblem, ...proof }) => proof);

  const proofIds = problem.proofs.map((proof) => proof.id);
  const relatedProblems = problem.relatedGroups.flatMap((group) =>
    group.relations.map((relation) => relation.targetProblem)
  ).filter((targetProblem) => canViewProblem(user, targetProblem));
  const relatedProblemLinkBySlug = await resolveProblemLinksForLanguage(
    relatedProblems.map((relatedProblem) => relatedProblem.slug),
    problem.language,
    { status: { not: "ARCHIVED" }, ...visibleProblemWhere(user) }
  );
  const hasRelatedProblems = problem.relatedGroups.some((group) => group.relations.length > 0);
  const proofVoteGroupsPromise = proofIds.length
    ? prisma.vote.groupBy({
        by: ["targetId"],
        where: { targetType: "PROOF", targetId: { in: proofIds } },
        _count: { targetId: true }
      })
    : Promise.resolve([]);
  const proofReportsPromise = proofIds.length
    ? prisma.report.findMany({
        where: {
          targetType: TargetType.PROOF,
          targetId: { in: proofIds },
          status: ReportStatus.OPEN
        },
        select: {
          id: true,
          targetId: true,
          reporterId: true,
          category: true,
          reason: true,
          reporter: { select: { role: true } }
        }
      })
    : Promise.resolve([]);
  const [
    translations,
    familyHints,
    links,
    attemptsInTranslationGroup,
    receivedChallenge,
    ownVerificationRequests,
    pendingVerificationRequests,
    proofVoteGroups,
    proofReports,
    userVotes,
    favorite,
    groupFavoriteRows,
    relatedSolvedAttempts,
    ownReaction,
    groupSolvers,
    acceptedFriendships,
    exerciseLinks
  ] = await Promise.all([
    prisma.problem.findMany({
      where: {
        translationGroupId: problem.translationGroupId,
        id: { not: problem.id },
        ...visibleProblemWhere(user),
        ...(canViewArchived ? {} : { status: { not: "ARCHIVED" } })
      },
      select: { id: true, slug: true, title: true, language: true, translatedFromProblemId: true },
      orderBy: { language: "asc" }
    }),
    prisma.problemHint.findMany({
      where: {
        problem: { translationGroupId: problem.translationGroupId }
      },
      select: {
        id: true,
        translationGroupId: true,
        translatedFromHintId: true,
        problemId: true,
        proofId: true,
        solutionGroupId: true,
        updatedAt: true,
        position: true,
        bodyMarkdown: true,
        bodyHtml: true,
        translatedBy: {
          select: { username: true, displayName: true }
        },
        problem: {
          select: {
            language: true,
            translatedFromProblemId: true
          }
        }
      },
      orderBy: [{ position: "asc" }, { id: "asc" }]
    }),
    prisma.internalLink.findMany({
      where: { sourceType: "PROBLEM", sourceId: problem.id },
      orderBy: { targetSlug: "asc" }
    }),
    user
      ? prisma.problemAttempt.findMany({
          where: { userId: user.id, problem: { translationGroupId: problem.translationGroupId } },
          orderBy: { discussionUnlockAt: "asc" }
        })
      : Promise.resolve([]),
    user
      ? prisma.problemChallenge.findFirst({
          where: {
            recipientId: user.id,
            problem: { translationGroupId: problem.translationGroupId }
          },
          orderBy: { createdAt: "desc" },
          select: {
            challenger: {
              select: {
                username: true,
                displayName: true
              }
            }
          }
        })
      : null,
    user
      ? prisma.problemVerificationRequest.findMany({
          where: { problemId: problem.id, userId: user.id },
          include: {
            messages: {
              include: { author: { select: { username: true, displayName: true } } },
              orderBy: { createdAt: "asc" }
            }
          },
          orderBy: { createdAt: "desc" },
          take: 3
        })
      : Promise.resolve([]),
    user?.id === problem.authorId
      ? prisma.problemVerificationRequest.findMany({
          where: { problemId: problem.id, status: "PENDING" },
          include: {
            user: {
              select: { username: true, displayName: true, avatarUrl: true, avatarBackground: true }
            },
            messages: {
              include: { author: { select: { username: true, displayName: true } } },
              orderBy: { createdAt: "asc" }
            }
          },
          orderBy: { createdAt: "asc" }
        })
      : Promise.resolve([]),
    proofVoteGroupsPromise,
    proofReportsPromise,
    user && proofIds.length
      ? prisma.vote.findMany({
          where: {
            userId: user.id,
            targetType: TargetType.PROOF,
            targetId: { in: proofIds }
          },
          select: { targetType: true, targetId: true }
        })
      : Promise.resolve([]),
    user && !isOwnProblem
      ? prisma.problemFavorite.findFirst({
          where: { userId: user.id, problem: { translationGroupId: problem.translationGroupId } }
        })
      : null,
    prisma.problemFavorite.findMany({
      where: {
        userId: { not: problem.authorId },
        problem: { translationGroupId: problem.translationGroupId }
      },
      distinct: ["userId"],
      select: {
        userId: true,
        user: {
          select: {
            username: true,
            profileSlug: true,
            displayName: true,
            avatarUrl: true,
            avatarBackground: true
          }
        }
      }
    }),
    user && relatedProblems.length
      ? prisma.problemAttempt.findMany({
          where: {
            userId: user.id,
            status: "SOLVED",
            problem: {
              translationGroupId: { in: relatedProblems.map((relatedProblem) => relatedProblem.translationGroupId) }
            }
          },
          select: { problem: { select: { translationGroupId: true } } }
        })
      : Promise.resolve([]),
    user && !isOwnProblem
      ? prisma.problemReaction.findUnique({
          where: { userId_problemId: { userId: user.id, problemId: problem.id } },
          select: { difficultyReaction: true, preferenceReaction: true }
        })
      : null,
    prisma.problemAttempt.findMany({
      where: {
        status: "SOLVED",
        ...(user ? { userId: { not: user.id } } : {}),
        problem: { translationGroupId: problem.translationGroupId }
      },
      distinct: ["userId"],
      orderBy: { updatedAt: "desc" },
      select: {
        user: {
          select: {
            id: true,
            username: true,
            profileSlug: true,
            displayName: true,
            avatarUrl: true,
            avatarBackground: true
          }
        }
      }
    }),
    user
      ? prisma.friendship.findMany({
          where: {
            status: FriendshipStatus.ACCEPTED,
            OR: [{ requesterId: user.id }, { addresseeId: user.id }]
          },
          select: { requesterId: true, addresseeId: true }
        })
      : Promise.resolve([]),
    problem.isExercise ? prisma.concept.findMany({
      where: {
        // Featuring a concept in the browser is independent of its exercise links.
        practiceExercises: { some: { problem: {
          translationGroupId: problem.translationGroupId,
          isExercise: true,
          ...visibleProblemWhere(user)
        } } }
      },
      select: { slug: true, title: true, translationGroupId: true, language: true },
      orderBy: { title: "asc" }
    }) : []
  ]);
  const exerciseConcepts = new Map<string, typeof exerciseLinks[number]>();
  for (const concept of exerciseLinks) {
    if (!exerciseConcepts.has(concept.translationGroupId) || concept.language === problem.language) {
      exerciseConcepts.set(concept.translationGroupId, concept);
    }
  }
  const friendIds = new Set(
    acceptedFriendships.map((friendship) =>
      friendship.requesterId === user?.id ? friendship.addresseeId : friendship.requesterId
    )
  );
  const prioritizedGroupSolvers = [...groupSolvers].sort((left, right) =>
    Number(friendIds.has(right.user.id)) - Number(friendIds.has(left.user.id))
  );
  const namedSolvers = prioritizedGroupSolvers.slice(0, SOLVER_NAME_LIMIT);
  const hiddenSolverNameCount = prioritizedGroupSolvers.length - namedSolvers.length;
  const desktopSolverAvatarCount = Math.min(prioritizedGroupSolvers.length, DESKTOP_SOLVER_AVATAR_LIMIT);
  const mobileSolverAvatarCount = Math.min(prioritizedGroupSolvers.length, MOBILE_SOLVER_AVATAR_LIMIT);
  const achievementUserIds = [
    ...new Set([
      problem.authorId,
      ...(problem.reviewedBy ? [problem.reviewedBy.id] : []),
      ...prioritizedGroupSolvers.map(({ user: solver }) => solver.id)
    ])
  ];
  const contestSubmissionsForPage = achievementUserIds.length
    ? await prisma.problemContestSubmission.findMany({
        where: { userId: { in: achievementUserIds }, ...publicContestAchievementWhere() },
        select: { userId: true, placement: true, contest: { select: { titleFr: true, titleEn: true } } },
        orderBy: { contest: { startDateKey: "desc" } }
      })
    : [];
  const contestAchievementsByUser = contestAchievementStatsByUser(contestSubmissionsForPage);
  const authorAchievement = avatarAchievementFromStats(
    contestAchievementsByUser.get(problem.authorId),
    t.contestAchievements
  );
  const reviewerAchievement = problem.reviewedBy
    ? avatarAchievementFromStats(contestAchievementsByUser.get(problem.reviewedBy.id), t.contestAchievements)
    : undefined;
  const attempt =
    attemptsInTranslationGroup.find((translationAttempt) => translationAttempt.status === "SOLVED") ??
    attemptsInTranslationGroup[0] ??
    null;
  const [ownDifficultyVote, difficultyVoteCount] = user && attempt?.status === "SOLVED"
    ? await Promise.all([
        prisma.problemDifficultyVote.findUnique({
          where: {
            userId_translationGroupId: {
              userId: user.id,
              translationGroupId: problem.translationGroupId
            }
          },
          select: { value: true }
        }),
        prisma.problemDifficultyVote.count({ where: { translationGroupId: problem.translationGroupId } })
      ])
    : [null, 0];
  const solvedAt = problemSolvedAt(attemptsInTranslationGroup);
  const favoriteCount = groupFavoriteRows.length;
  const hasExternalSolvers = prioritizedGroupSolvers.length > 0;
  const renderSolverSummary = (ownerView: boolean) => (
    <div className="problem-solver-summary">
      <div className="problem-solver-avatars">
        {prioritizedGroupSolvers.slice(0, DESKTOP_SOLVER_AVATAR_LIMIT).map(({ user: solver }, index) => (
          <Link
            key={solver.id}
            href={`/profile/${solver.profileSlug}${contestAchievementsByUser.has(solver.id) ? "#palmares" : ""}`}
            className={`problem-solver-avatar-link${index >= MOBILE_SOLVER_AVATAR_LIMIT ? " problem-solver-avatar-desktop-only" : ""}`}
            aria-label={displayNameForUser(solver)}
          >
            <UserAvatar
              user={solver}
              size="md"
              achievement={avatarAchievementFromStats(contestAchievementsByUser.get(solver.id), t.contestAchievements)}
            />
          </Link>
        ))}
        {prioritizedGroupSolvers.length > MOBILE_SOLVER_AVATAR_LIMIT && (
          <AutoClosingDetails
            className={`problem-solver-more${prioritizedGroupSolvers.length <= DESKTOP_SOLVER_AVATAR_LIMIT ? " problem-solver-more-mobile-only" : ""}`}
          >
            <summary
              aria-label={copy.showAllSolvers(prioritizedGroupSolvers.length)}
              title={copy.showAllSolvers(prioritizedGroupSolvers.length)}
            >
              {prioritizedGroupSolvers.length > DESKTOP_SOLVER_AVATAR_LIMIT && (
                <span className="problem-solver-more-desktop">
                  +{prioritizedGroupSolvers.length - desktopSolverAvatarCount}
                </span>
              )}
              <span className="problem-solver-more-mobile">
                +{prioritizedGroupSolvers.length - mobileSolverAvatarCount}
              </span>
            </summary>
            <div className="problem-solvers-popover">
              <strong>{copy.allSolvers}</strong>
              <div>
                {prioritizedGroupSolvers.map(({ user: solver }) => (
                  <Link
                    key={solver.id}
                    href={`/profile/${solver.profileSlug}${contestAchievementsByUser.has(solver.id) ? "#palmares" : ""}`}
                    data-close-details
                  >
                    <UserAvatar
                      user={solver}
                      size="md"
                      achievement={avatarAchievementFromStats(contestAchievementsByUser.get(solver.id), t.contestAchievements)}
                    />
                    <span>{displayNameForUser(solver)}</span>
                  </Link>
                ))}
              </div>
            </div>
          </AutoClosingDetails>
        )}
      </div>
      <span className="problem-solver-names">
        {(ownerView ? copy.ownerSolverSummary : copy.solverSummary)(
          namedSolvers.map(({ user: solver }) => displayNameForUser(solver)),
          hiddenSolverNameCount
        )}
      </span>
    </div>
  );
  const requestedLanguage = requestedTranslationLanguage(queryParams.viewLanguage);
  const targetViewLanguage = requestedLanguage ?? preferredLanguage;
  const selectedTranslation = selectContentTranslation(
    [
      {
        slug: problem.slug,
        language: problem.language,
        isSource: problem.translatedFromProblemId === null
      },
      ...translations.map((translation) => ({
        ...translation,
        isSource: translation.translatedFromProblemId === null
      }))
    ],
    targetViewLanguage
  );
  if (selectedTranslation?.slug && selectedTranslation.slug !== problem.slug) {
    const viewLanguageQuery = requestedLanguage
      ? `?${TRANSLATION_VIEW_LANGUAGE_PARAM}=${encodeURIComponent(requestedLanguage)}`
      : "";
    redirect(`/problems/${selectedTranslation.slug}${viewLanguageQuery}`);
  }
  const [
    renderedProblemContent,
    translationFreshness
  ] = await Promise.all([
    renderMarkdownCollectionForContentLanguage(
      [problem.bodyMarkdown, ...problem.proofs.map((proof) => proof.bodyMarkdown)],
      problem.language
    ),
    problemTranslationFreshness(problem.translatedFromProblem, problem.translatedFromRevisionId),
  ]);
  const [problemBodyHtml, ...proofBodyHtml] = renderedProblemContent;
  const guidedExerciseViews: GuidedExerciseView[] = problem.guidedExercises.map((exercise) => ({
    id: exercise.id,
    author: exercise.author,
    introMarkdown: exercise.introMarkdown,
    introHtml: exercise.introHtml,
    canEdit: Boolean(problem.status !== "ARCHIVED" && user && canEditGuidedExercise(user, exercise)),
    questions: exercise.questions.map((question) => ({
      promptMarkdown: question.promptMarkdown,
      promptHtml: question.promptHtml,
      hintMarkdown: question.hintMarkdown,
      hintHtml: question.hintHtml,
      answerMarkdown: question.answerMarkdown,
      answerHtml: question.answerHtml
    }))
  }));
  const proofBodyHtmlById = new Map(
    problem.proofs.map((proof, index) => [proof.id, proofBodyHtml[index] ?? proof.bodyHtml])
  );
  const isLanguageFallback = targetViewLanguage !== problem.language;

  const proofVotes = new Map(proofVoteGroups.map((item) => [item.targetId, item._count.targetId]));
  const ownProofVoteIds = new Set(userVotes.filter((vote) => vote.targetType === TargetType.PROOF).map((vote) => vote.targetId));
  const proofReportsByProofId = new Map<number, typeof proofReports>();
  for (const report of proofReports) {
    const reports = proofReportsByProofId.get(report.targetId) ?? [];
    reports.push(report);
    proofReportsByProofId.set(report.targetId, reports);
  }
  const relatedSolvedGroupIds = new Set(
    relatedSolvedAttempts.map((attempt) => attempt.problem.translationGroupId)
  );
  const problemTranslationFamily = [
    { id: problem.id, slug: problem.slug, language: problem.language },
    ...translations.map(({ id, slug: translationSlug, language }) => ({ id, slug: translationSlug, language }))
  ];
  const proofTranslationHrefById = new Map(
    selectedProofs.flatMap((proof) => {
      const target = missingProblemProofTranslationTarget(
        proof,
        proofFamily,
        problemTranslationFamily,
        problem.id
      );
      return target
        ? [[proof.id, `/problems/${target.slug}?${TRANSLATION_VIEW_LANGUAGE_PARAM}=${encodeURIComponent(
            target.language
          )}&translateSolution=${proof.id}#translate-solution`] as const]
        : [];
    })
  );
  const requestedSourceProofId = Number(queryParams.translateSolution);
  const requestedSourceProof = Number.isInteger(requestedSourceProofId)
    ? proofFamily.find((proof) => proof.id === requestedSourceProofId) ?? null
    : null;
  const translationSourceProof = requestedSourceProof
    && missingProblemProofTranslationTarget(
      requestedSourceProof,
      proofFamily,
      problemTranslationFamily,
      problem.id
    )?.id === problem.id
      ? requestedSourceProof
      : null;
  const proofs = [...problem.proofs].sort(
    (a, b) => (proofVotes.get(b.id) ?? 0) - (proofVotes.get(a.id) ?? 0) || a.createdAt.getTime() - b.createdAt.getTime()
  );
  const ownProofs = user ? problem.proofs.filter(proof => proof.authorId === user.id) : [];
  const ownProofResetSignal = ownProofs.at(-1)?.id ?? 0;
  const ownProofForHint = ownProofs.find(proof => proof.id === Number(queryParams.hintProof)) ?? ownProofs.at(-1);
  const showOwnerImprovement = shouldShowOwnerSolvedBanner({
    hasAnyProof: problem.proofs.length > 0,
    hasOwnProof: Boolean(ownProofForHint),
    hasRelatedProblems,
    isExercise: problem.isExercise
  });
  const showOwnerProblemBanner = shouldShowOwnerProblemBanner({
    hasAnyProof: problem.proofs.length > 0,
    hasOwnProof: Boolean(ownProofForHint),
    hasRelatedProblems,
    isExercise: problem.isExercise,
    hasExternalSolvers,
    hasSolvedAttempt: attempt?.status === "SOLVED"
  });
  const ownSolutionHint = ownProofForHint
    ? familyHints.find((hint) => hint.proofId === ownProofForHint.id) ?? null
    : null;
  const selectedHints = selectProblemHintsForLanguage(
    familyHints.map((hint) => ({
      id: hint.id,
      translationGroupId: hint.translationGroupId,
      translatedFromHintId: hint.translatedFromHintId,
      problemId: hint.problemId,
      proofId: hint.proofId,
      solutionGroupId: hint.solutionGroupId,
      position: hint.position,
      bodyMarkdown: hint.bodyMarkdown,
      bodyHtml: hint.bodyHtml,
      language: hint.problem.language,
      translatedFromProblemId: hint.problem.translatedFromProblemId,
      translatedBy: hint.translatedBy
    })),
    problem.id
  );
  const hintTracks = groupProblemHints(selectedHints, selectedProofs, solutionHintLinks(familyHints, proofFamily));
  const trackLabels = new Map<string, string>();
  for (const { solutionGroupId } of hintTracks) {
    if (solutionGroupId) {
      trackLabels.set(solutionGroupId, (interfaceLocale === "fr" ? "Piste " : "Approach ") + (trackLabels.size + 1));
    }
  }
  const multipleTracks = hintTracks.length > 1;
  const showTrackLabels = multipleTracks || (proofs.length > 1 && trackLabels.size > 0);
  const requestedSourceHintId = Number(queryParams.translateHint);
  const translationSourceHint = Number.isInteger(requestedSourceHintId)
    ? selectedHints.find(
        (hint) => hint.id === requestedSourceHintId && hint.isLanguageFallback
      ) ?? null
    : null;
  const acceptedProofId =
    proofs.length > 0 && (proofVotes.get(proofs[0].id) ?? 0) >= COMMUNITY_ACCEPTED_PROOF_VOTES ? proofs[0].id : null;
  const isConjecture = problem.isConjecture;
  const visibleRelatedGroups = problem.relatedGroups
    .map((group) => ({
      ...group,
      relations: group.relations.filter(
        (relation) => relation.targetProblem.status !== "ARCHIVED" && canViewProblem(user, relation.targetProblem)
      )
    }))
    .filter((group) => group.relations.length > 0);
  const isProblemAuthor = Boolean(user && problem.authorId === user.id);
  const canEditCurrentProblem = Boolean(user && canEditProblem(user, problem));
  const qualityDowngradeTargets = user
    ? [QualityStatus.UNREVIEWED, QualityStatus.NEEDS_WORK].filter((status) =>
        canDowngradeProblemQualityStatus(user, problem, status)
      )
    : [];
  const canProposeCurrentProblem = Boolean(user && canProposeProblemEdit(user));
  const publishesProblemEdits = user
    ? await canPublishProblemEditForProblem(user, problem)
    : false;
  const canManageProblemHints = publishesProblemEdits;
  const requiresSolutionVerification = problem.verificationMode !== ProblemVerificationMode.NONE;
  const canViewSolutions = canViewProblemSolutions({
    requiresVerification: requiresSolutionVerification,
    hasSolvedAttempt: attempt?.status === "SOLVED",
    canEditProblem: canEditCurrentProblem
  });
  const problemSignInHref = `/login?returnTo=${encodeURIComponent(`/problems/${problem.slug}`)}`;
  const discussionPostCount = problem.thread?.posts.length ?? 0;
  const showVerificationRail = Boolean(
    (user &&
      attempt?.status !== "SOLVED" &&
      problem.verificationMode !== ProblemVerificationMode.NONE &&
      user.id !== problem.authorId) ||
    (ownVerificationRequests.length > 0 && attempt?.status !== "SOLVED")
  );
  const revealSpoilerDetails = attempt?.status === "SOLVED" || isProblemAuthor;
  const readableCitations = visibleProblemCitations(parseProblemCitations(problem.libraryReferences), await canRevealProblemCitations(user, problem));
  const showSpoilerTags = problem.spoilerTags.length > 0 && revealSpoilerDetails;
  const problemDomains = problem.domains.length
    ? problem.domains.filter((item) => revealSpoilerDetails || !item.spoiler).map((item) => item.mscCode)
    : [problem.domain];
  const hiddenDomainCount = revealSpoilerDetails ? 0 : problem.domains.filter((item) => item.spoiler).length;
  const targetTranslationLanguage = nextMissingTranslationLanguage(problem.language, translations, targetViewLanguage);
  const addTranslationHref = targetTranslationLanguage
    ? `/problems/${problem.slug}/translate?language=${targetTranslationLanguage}`
    : undefined;
  const canManageTranslationFreshness = Boolean(
    user &&
      translationFreshness?.stale &&
      problem.translatedFromProblem &&
      (problem.translatedFromProblem.authorId === user.id || canUseAdminTools(user))
  );
  const verificationMessage =
    queryParams.verification === "incorrect" ? t.problemDetail.verificationIncorrect : null;
  const heroDomain = problemDomains[0] ?? (problem.domains.length ? "other" : problem.domain);
  const problemTitleHtml = await renderInlineMarkdown(problem.title);
  const [domainProblemGroups, domainSolvedGroups, nextRecommendationData] = attempt?.status === "SOLVED" && user
    ? await Promise.all([
        prisma.problem.findMany({
          where: { status: "PUBLISHED", listed: true, domain: problem.domain },
          distinct: ["translationGroupId"],
          select: { translationGroupId: true }
        }),
        prisma.problemAttempt.findMany({
          where: { userId: user.id, status: "SOLVED", problem: { domain: problem.domain } },
          distinct: ["problemId"],
          select: { problem: { select: { translationGroupId: true } } }
        }),
        recommendationsForUser(user.id, 8, interfaceLocale)
      ])
    : [[], [], null];
  const domainSolvedCount = new Set(domainSolvedGroups.map((item) => item.problem.translationGroupId)).size;
  const suggestions = nextRecommendationData?.recommendations ?? [];
  const middle = Math.floor(suggestions.length / 2);
  const nextProblem = [...suggestions.slice(middle), ...suggestions.slice(0, middle)].find(
    (item) => item.problem.translationGroupId !== problem.translationGroupId
  )?.problem ?? null;
  return (
    <div className="problem-detail-shell">
      <GuestContentViewGate
        contentKey={`problem:${problem.translationGroupId}`}
        redirectingLabel={t.guestContentGate.redirecting}
        signedIn={Boolean(user)}
      />
      {user && !tourMode && !isOwnProblem && attempt?.status !== "SOLVED" && problem.listed && problem.status === "PUBLISHED" && (
        <ProblemRecommendationExposure problemId={problem.id} recommended={queryParams.recommended === "1"} />
      )}
      <section className="problem-hero">
        <img src="/art/hero-rye.jpg" alt="Ivan Shishkin, Rye (1878)" />
        <div className="problem-hero-overlay" />
      </section>

      <div className="problem-detail-body">
        <div className="problem-detail-preamble">
        <header className="problem-title-block">
          <p className="problem-breadcrumb">
            <Link href="/problems">{t.problems.title}</Link>
            <span>/</span>
            <Link href={`/problems?domain=${encodeURIComponent(heroDomain)}`}>
              {translatedDomainLabel(heroDomain, t.home.domainLabels)}
            </Link>
            {problem.isExercise && (
              <span className="problem-type-badge">
                {t.problems.exerciseBadge}
              </span>
            )}
            {[...exerciseConcepts.values()].map((concept) => (
              <span key={concept.slug}>·{" "}
                <Link className="exercise-concept-link" href={`/concepts/${concept.slug}`}>
                  <AsyncMarkdownInline markdown={concept.title} />
                </Link>
              </span>
            ))}
            {problem.qualityStatus === "UNREVIEWED" ? (
              <StatusDisclosure label={t.quality.UNREVIEWED} closeLabel={t.common.close}
                badge={<span className="problem-review-badge problem-review-unreviewed">{t.quality.UNREVIEWED}</span>}>
                <p>{problem.needsReviewAfterEdit ? t.problems.editedSinceReviewNotice : t.problemDetail.unreviewedNotice}</p>
                {user && canReviewProblem(user, problem) && (
                  <form action={markProblemReviewedAction.bind(null, problem.id, problem.slug)}>
                    <button type="submit" className="secondary">{t.problemDetail.markReviewed}</button>
                  </form>
                )}
              </StatusDisclosure>
            ) : (problem.qualityStatus !== "REVIEWED" || !problem.reviewedBy) && (
              <span className={`problem-review-badge problem-review-${problem.qualityStatus.toLowerCase()}`}>
                {t.quality[problem.qualityStatus]}
              </span>
            )}
            {problem.needsReviewAfterEdit && (
              <span className="problem-review-badge problem-review-edited">
                {t.problems.editedSinceReview}
              </span>
            )}
          </p>
          <h1 id="problem-title"><AsyncMarkdownInline markdown={problem.title} /></h1>
          <div className="problem-title-meta">
            <Link href={`/profile/${problem.author.profileSlug}${authorAchievement ? "#palmares" : ""}`}>
              {t.problemDetail.by}{" "}
              <UserName
                user={problem.author}
                className="problem-author-name"
                avatarSize="sm"
                achievement={authorAchievement}
              />
            </Link>
            {translationCreator?.editedBy && translationCreator.editedBy.id !== problem.authorId && (
              <>
                <span>·</span>
                <Link href={`/profile/${translationCreator.editedBy.profileSlug}`}>
                  {t.translations.translatedBy} <UserName user={translationCreator.editedBy} />
                </Link>
              </>
            )}
            <span>·</span>
            <Difficulty value={problem.difficulty} compact explain />
            {problem.qualityStatus === "REVIEWED" && problem.reviewedBy && (
              <>
                <span>·</span>
                <details className="problem-reviewed-meta">
                  <summary
                    aria-label={`${t.problemDetail.reviewedByCredit} ${displayNameForUser(problem.reviewedBy)}`}
                  >
                    <Check size={13} aria-hidden="true" />
                    {t.quality.REVIEWED}
                  </summary>
                  <span className="problem-reviewed-meta-popover">
                    <UserAvatar user={problem.reviewedBy} size="md" achievement={reviewerAchievement} />
                    <span>
                      {t.problemDetail.reviewedByCredit}{" "}
                      <Link href={`/profile/${problem.reviewedBy.profileSlug}${reviewerAchievement ? "#palmares" : ""}`}>
                        {displayNameForUser(problem.reviewedBy)}
                      </Link>
                    </span>
                  </span>
                </details>
              </>
            )}
            <span>·</span>
            <ContentTranslations
              currentLanguage={problem.language}
              hrefPrefix="/problems"
              translations={translations}
              addTranslationLabel={t.translations.addTranslation}
              createHref={addTranslationHref}
            />
          </div>
          <ProblemContestNotice translationGroupId={problem.translationGroupId} locale={interfaceLocale} />
        </header>
        {(isOwnProblem ? showOwnerProblemBanner : attempt?.status === "SOLVED") && (
          <section className={`problem-solved-banner${isOwnProblem ? " problem-solved-banner-owner" : ""}`} role="status">
            <span className="problem-solved-check">
              {isOwnProblem && hasExternalSolvers ? <Users size={20} /> : <Check size={20} />}
            </span>
            <div className="problem-solved-copy">
              {isOwnProblem && hasExternalSolvers ? (
                <>
                  <strong>{copy.ownerSolved.activity(prioritizedGroupSolvers.length)}</strong>
                  {renderSolverSummary(true)}
                </>
              ) : (
                <strong>
                  {isOwnProblem
                    ? ownProofForHint
                      ? problem.isExercise
                        ? copy.ownerSolved.exerciseProgression
                        : copy.ownerSolved.addRelated
                      : copy.ownerSolved.writeSolution
                    : copy.solvedProgress(
                      domainSolvedCount,
                      domainProblemGroups.length,
                      translatedDomainLabel(heroDomain, t.home.domainLabels)
                    )}
                </strong>
              )}
              {isOwnProblem && !hasExternalSolvers ? (
                ownProofForHint ? (
                  problem.isExercise ? null : (
                    <>
                      {" "}
                      <Link className="problem-solved-next-action" href={`/problems/${problem.slug}/edit#related-problems-editor`}>
                        {copy.ownerSolved.addRelatedAction}
                      </Link>
                    </>
                  )
                ) : (
                  <>
                    {" "}
                    <a className="problem-solved-next-action" href="#write-solution">
                      {copy.ownerSolved.writeSolutionAction}
                    </a>
                  </>
                )
              ) : !isOwnProblem && hasExternalSolvers ? renderSolverSummary(false) : null}
            </div>
            {isOwnProblem && hasExternalSolvers && showOwnerImprovement && (
              <div className="problem-owner-next-step">
                <span>{copy.ownerSolved.nextStep}</span>
                {ownProofForHint ? (
                  problem.isExercise ? (
                    <p>{copy.ownerSolved.exerciseProgression}</p>
                  ) : (
                    <Link href={`/problems/${problem.slug}/edit#related-problems-editor`}>
                      {copy.ownerSolved.addRelatedAction}
                    </Link>
                  )
                ) : (
                  <a href="#write-solution">{copy.ownerSolved.writeSolutionAction}</a>
                )}
              </div>
            )}
            {!isOwnProblem && (
              <ProblemReactions
                labels={copy.reactions}
                problemId={problem.id}
                problemSlug={problem.slug}
                reaction={ownReaction}
                currentDifficulty={problem.difficulty}
                difficultyVote={ownDifficultyVote?.value ?? null}
                difficultyVoteCount={difficultyVoteCount}
              />
            )}
          </section>
        )}
        {queryParams.challenge === "accepted" && (
          <p className="quality-banner challenge-accepted-banner mb-4" role="status">
            {t.social.challengeLink.accepted}
          </p>
        )}
        {verificationMessage && (
          <p className="quality-banner quality-needs-work mb-4" role="status">
            {verificationMessage}
          </p>
        )}
        {queryParams.editProposal === "submitted" && (
          <p className="quality-banner quality-unreviewed mb-4" role="status">
            Your proposed changes were sent to the admins. The public problem has not changed yet.
          </p>
        )}
        {queryParams.editProposal === "unchanged" && (
          <p className="quality-banner quality-unreviewed mb-4" role="status">
            No changes were submitted.
          </p>
        )}

          {isLanguageFallback && (
            <p className="quality-banner quality-unreviewed mb-4 text-sm">
              {t.translations.fallbackNotice(contentLanguageLabel(problem.language), contentLanguageLabel(targetViewLanguage))}
              {addTranslationHref && (
                <>
                  {" "}
                  <Link href={addTranslationHref as never} className="underline">
                    {t.translations.addThatTranslation}
                  </Link>
                  .
                </>
              )}
            </p>
          )}
          {translationFreshness?.stale && (
            <div className="quality-banner quality-needs-work translation-stale-banner mb-4 text-sm">
              <span>{t.translations.staleNotice(translationFreshness.basedOnRevisionId)}</span>
              {canManageTranslationFreshness && (
                <>
                  <Link href={translationFreshness.sourceHref as never} className="underline">
                    {t.translations.compareWith(translationFreshness.sourceTitle)}
                  </Link>
                  <form action={dismissProblemTranslationStaleNoticeAction.bind(null, problem.id)}>
                    <button type="submit" className="secondary translation-stale-dismiss">
                      {t.translations.dismiss}
                    </button>
                  </form>
                </>
              )}
            </div>
          )}
          {showSpoilerTags && (
            <div className="problem-detail-tags zen-meta">
              <span className="meta">{t.problems.spoiler}</span>
              {problem.spoilerTags.map(({ tag }) => (
                <Link
                  key={tag.id}
                  href={`/problems?tag=${tag.slug}&includeSpoilerTags=1`}
                  className="tag spoiler-tag"
                >
                  {tag.name}
                </Link>
              ))}
            </div>
          )}

        {problem.qualityStatus !== "UNREVIEWED" &&
          (problem.qualityStatus === "NEEDS_WORK" || problem.needsReviewAfterEdit) && (
          <div
            className={
              problem.qualityStatus === "NEEDS_WORK"
                ? "zen-hide quality-banner quality-banner-compact quality-needs-work mb-4"
                : "zen-hide quality-banner quality-banner-compact quality-unreviewed mb-4"
            }
          >
            <strong>{t.quality[problem.qualityStatus]}.</strong>{" "}
            {problem.needsReviewAfterEdit
              ? t.problems.editedSinceReviewNotice
              : problem.qualityStatus === "NEEDS_WORK"
                ? t.problemDetail.needsWorkNotice
                : t.problemDetail.unreviewedNotice}
            {user && canReviewProblem(user, problem) && (
              <form action={markProblemReviewedAction.bind(null, problem.id, problem.slug)} className="mt-2">
                <button type="submit" className="secondary">
                  {t.problemDetail.markReviewed}
                </button>
              </form>
            )}
          </div>
        )}

        {qualityDowngradeTargets.length > 0 && (
          <details className="concept-status-controls mb-4">
            <summary>{t.problemDetail.changeStatus}</summary>
            <form action={downgradeProblemQualityStatusAction.bind(null, problem.id, problem.slug)}>
              <p>{t.problemDetail.changeStatusHelp}</p>
              <label>
                <span>{t.problemDetail.qualityStatusFieldLabel}</span>
                <select name="status" defaultValue={qualityDowngradeTargets[0]} required>
                  {qualityDowngradeTargets.map((status) => (
                    <option key={status} value={status}>
                      {t.quality[status]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t.problemDetail.statusChangeReason}</span>
                <textarea
                  name="reason"
                  maxLength={240}
                  placeholder={t.problemDetail.statusChangeReasonPlaceholder}
                  required
                />
              </label>
              <ConfirmSubmitButton className="secondary" message={t.problemDetail.confirmStatusChange}>
                {t.problemDetail.applyStatusChange}
              </ConfirmSubmitButton>
            </form>
          </details>
        )}

        </div>

        <article className="problem-detail-article" aria-labelledby="problem-title">

        <section className="problem-statement reading-surface" data-tour-target="statement">
          <MarkdownBlock html={problemBodyHtml} />
        </section>
        {problem.hasGuidedExercise && canViewSolutions && (problem.guidedExercises.length > 0 || (user && problem.status !== "ARCHIVED")) && (
          <GuidedExercises
            problemId={problem.id}
            exercises={guidedExerciseViews}
            locale={interfaceLocale}
            canAdd={Boolean(problem.status !== "ARCHIVED" && user && canAddGuidedExercise(user, problem))}
            canChangeAuthor={Boolean(problem.status !== "ARCHIVED" && user && canChangeGuidedExerciseAuthor(user))}
            initialExerciseId={queryParams.guided ? Number(queryParams.guided) || null : null}
          />
        )}
        <section
          className={`problem-primary-actions${isConjecture ? " conjecture" : ""}`}
          aria-label="Problem progress"
        >
          {!isConjecture && (user ? (
            attempt?.status === "SOLVED" ? (
              <form action={unmarkProblemSolvedAction.bind(null, problem.id, problem.slug)}>
                <button type="submit" className="problem-action-tile solved" title={t.problemDetail.unmarkSolved}>
                  <Check size={25} />
                  <span>
                    <strong>{t.problemDetail.solved}</strong>
                    {solvedAt && (
                      <small>
                        <time dateTime={solvedAt.toISOString()} title={solvedAt.toLocaleString(interfaceLocale)}>
                          {formatProblemSolvedDate(solvedAt, interfaceLocale)}
                        </time>
                      </small>
                    )}
                  </span>
                </button>
              </form>
            ) : problem.verificationMode === ProblemVerificationMode.NONE || user.id === problem.authorId ? (
              <ParticleBurstZone kind="confetti" active>
                <form action={markProblemSolvedAction.bind(null, problem.id, problem.slug)}>
                  <button type="submit" className="problem-action-tile solve">
                    <Check size={25} />
                    <span><strong>{t.problemDetail.markSolved}</strong><small>{copy.tiles.solveSub}</small></span>
                  </button>
                </form>
              </ParticleBurstZone>
            ) : (
              <a href="#problem-verification" className="problem-action-tile solve">
                <Check size={25} />
                <span><strong>{t.problemDetail.markSolved}</strong><small>{copy.tiles.verifySub}</small></span>
              </a>
            )
          ) : (
            <Link href={problemSignInHref as never} className="problem-action-tile solve">
              <Check size={25} />
              <span><strong>{t.problemDetail.markSolved}</strong><small>{copy.tiles.solveSub}</small></span>
            </Link>
          ))}
          {user ? (
            attempt ? (
              attempt.status === "STARTED" ? (
                <form action={unmarkProblemAttemptAction.bind(null, problem.id, problem.slug)}>
                  <button type="submit" className="problem-action-tile attempted" aria-pressed="true">
                    <Target size={25} />
                    <span><strong>{t.problemDetail.stopAttempting}</strong><small>{copy.tiles.attemptedSub}</small></span>
                  </button>
                </form>
              ) : (
                <span className="problem-action-tile attempted" aria-disabled="true">
                  <Target size={25} />
                  <span><strong>{t.problemDetail.attempted}</strong><small>{copy.tiles.attemptedSub}</small></span>
                </span>
              )
            ) : (
              <form action={startAttemptAction.bind(null, problem.id, problem.slug)}>
                <button type="submit" className="problem-action-tile attempted">
                  <Target size={25} />
                  <span><strong>{receivedChallenge ? t.problemDetail.challenged : t.problemDetail.startAttempting}</strong><small>{copy.tiles.attemptSub}</small></span>
                </button>
              </form>
            )
          ) : (
            <Link href={problemSignInHref as never} className="problem-action-tile attempted">
              <Target size={25} />
              <span><strong>{t.problemDetail.startAttempting}</strong><small>{copy.tiles.attemptSub}</small></span>
            </Link>
          )}
          <div className={`problem-favorite-control${favoriteCount > 0 ? " has-users" : ""}`}>
            {isOwnProblem ? (
              <span className="problem-action-tile problem-favorite-main favorite">
                <Heart size={25} />
                <span><strong>{t.problemDetail.yourProblem}</strong><small>{copy.tiles.favoriteSub(favoriteCount)}</small></span>
              </span>
            ) : user ? (
              <ParticleBurstZone kind="heart" active={!favorite}>
                <form action={toggleProblemFavoriteAction.bind(null, problem.id, problem.slug)}>
                  <button type="submit" className="problem-action-tile problem-favorite-main favorite" aria-pressed={Boolean(favorite)}>
                    <Heart size={25} fill={favorite ? "currentColor" : "none"} />
                    <span><strong>{favorite ? t.problemDetail.favorited : t.problemDetail.addFavorite}</strong><small>{copy.tiles.favoriteSub(favoriteCount)}</small></span>
                  </button>
                </form>
              </ParticleBurstZone>
            ) : (
              <Link href={problemSignInHref as never} className="problem-action-tile problem-favorite-main favorite">
                <Heart size={25} />
                <span><strong>{t.problemDetail.addFavorite}</strong><small>{copy.tiles.favoriteSub(favoriteCount)}</small></span>
              </Link>
            )}
            {favoriteCount > 0 && (
              <details className="problem-favorite-users">
                <summary title={copy.favoriteUsers.summary} aria-label={copy.favoriteUsers.summary}>
                  <Users size={18} aria-hidden="true" />
                </summary>
                <div className="problem-favorite-users-panel">
                  <h2>{copy.favoriteUsers.title}</h2>
                  <ul>
                    {groupFavoriteRows.map(({ user: favoriteUser }) => (
                      <li key={favoriteUser.username}>
                        <Link href={`/profile/${favoriteUser.profileSlug}`}>
                          <UserName user={favoriteUser} />
                          <span className="problem-favorite-username">@{favoriteUser.profileSlug}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            )}
          </div>
        </section>
        {user && !isOwnProblem && !favorite && attempt?.status === "SOLVED" && likePromptGroupId === problem.translationGroupId && (
          <ProblemLikePromptDialog
            clearCookie
            onceKey={`${problem.translationGroupId}:${solvedAt?.getTime() ?? ""}`}
            likeAction={toggleProblemFavoriteAction.bind(null, problem.id, problem.slug)}
            labels={{
              question: t.problemDetail.likePromptQuestion,
              message: t.problemDetail.likePromptMessage,
              like: t.problemDetail.addFavorite,
              close: t.problemDetail.likePromptClose
            }}
          />
        )}
        <ProblemCitations pageLinks={await readerPageLinks(prisma, user, readableCitations, interfaceLocale)} citations={withCitationImages(readableCitations, problem.libraryReferences)} isOriginal={problem.isOriginal} locale={interfaceLocale} exportHref={`/problems/${problem.slug}/export`} />

        <ContentHistory content={problem} locale={interfaceLocale} />

        {problem.showRelatedProblems && (
          <section className="zen-hide related-problems-section mt-8">
            <details>
              <summary>
                <span>{t.problemDetail.showRelatedProblems}</span>
                <span>{visibleRelatedGroups.reduce((count, group) => count + group.relations.length, 0)}</span>
              </summary>
              <div className="grid gap-5 pt-4">
                {visibleRelatedGroups.length > 0 ? (
                  visibleRelatedGroups.map((group) => (
                    <div key={group.id} className="related-problem-group">
                      <h2>{group.title}</h2>
                      <div className="grid gap-2">
                        {group.relations.map(({ id, targetProblem }) => {
                          const resolvedProblem = relatedProblemLinkBySlug.get(targetProblem.slug);
                          return <Link
                            key={id}
                            href={(resolvedProblem?.href ?? `/problems/${targetProblem.slug}`) as never}
                            className={problemLinkClass(
                              "related-problem-link block",
                              relatedSolvedGroupIds.has(targetProblem.translationGroupId)
                            )}
                          >
                            <Difficulty compact value={resolvedProblem?.difficulty ?? targetProblem.difficulty} />
                            <span className="related-problem-copy">
                              <strong>
                                <AsyncMarkdownInline markdown={resolvedProblem?.title ?? targetProblem.title} />
                                <ContentLanguageFallback language={resolvedProblem?.language ?? targetProblem.language} expectedLanguage={problem.language} />
                              </strong>
                              <span>
                                {t.problemDetail.by} <UserName user={targetProblem.author} />
                                {!targetProblem.listed ? ` \u00b7 ${t.problemDetail.playlistSpecific.toLowerCase()}` : ""}
                              </span>
                            </span>
                          </Link>;
                        })}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="muted">{t.problemDetail.noRelatedProblems}</p>
                )}
                {canEditCurrentProblem && (
                  <div className="related-problem-actions">
                    <Link href={`/problems/new?parent=${problem.slug}&listed=0&language=${problem.language}`} className="button">
                      {t.problemDetail.createSpecificProblem}
                    </Link>
                    <Link href={`/problems/${problem.slug}/edit`} className="button secondary">
                      {t.problemDetail.editRelatedProblems}
                    </Link>
                  </div>
                )}
              </div>
            </details>
          </section>
        )}

        {!problem.hasGuidedExercise && (selectedHints.length > 0 || canManageProblemHints) && (
          <section id="problem-hints" className="zen-hide problem-hints-section mt-8">
            <div className="section-heading">
              <h2>{t.problemDetail.hints}</h2>
              <span>{selectedHints.length}</span>
            </div>
            {queryParams.hint === "created" && (
              <p className="success-text">{t.problemDetail.hintCreated}</p>
            )}
            {multipleTracks && (
              <p className="meta problem-hint-guidance">
                {interfaceLocale === "fr"
                  ? "Chaque piste correspond à une solution différente. Vous pouvez les explorer indépendamment."
                  : "Each approach leads to a different solution. You can explore them independently."}
              </p>
            )}
            {hintTracks.map(({ solutionGroupId, hints }) => (
              <ProblemHints
                key={JSON.stringify([solutionGroupId, ...hints.map(hint => hint.id)])}
                trackLabel={showTrackLabels
                  ? solutionGroupId ? trackLabels.get(solutionGroupId) : (interfaceLocale === "fr" ? "Général" : "General")
                  : undefined}
                hints={hints.map((hint, index) => ({
                  id: hint.id,
                  html: hint.bodyHtml,
                  label: t.problemDetail.hint(index + 1),
                  fallbackLabel: hint.isLanguageFallback
                    ? t.problemDetail.hintLanguageFallback(contentLanguageLabel(hint.language))
                    : null,
                  translatorLabel: hint.translatedBy
                    ? `${t.translations.translatedBy} ${displayNameForUser(hint.translatedBy)}`
                    : null,
                  translateHref:
                    canManageProblemHints && hint.isLanguageFallback
                      ? `/problems/${problem.slug}?${TRANSLATION_VIEW_LANGUAGE_PARAM}=${encodeURIComponent(
                          problem.language
                        )}&translateHint=${hint.id}#add-problem-hint`
                      : null
                }))}
                labels={{
                  showFirst: t.problemDetail.showHint,
                  showNext: t.problemDetail.showNextHint,
                  guidance: showTrackLabels ? t.problems.hintsCount(hints.length) : t.problemDetail.hintRevealGuidance,
                  translate: t.problemDetail.translateHint
                }}
              />
            ))}
            {canManageProblemHints && (
              <details
                id="add-problem-hint"
                className="problem-hint-composer"
                open={Boolean(translationSourceHint)}
              >
                <summary>
                  <Lightbulb size={17} aria-hidden="true" />
                  {translationSourceHint
                    ? t.problemDetail.translateHint
                    : t.problemDetail.addProblemHint}
                </summary>
                <div className="problem-hint-composer-body">
                  <p>{t.problemDetail.problemHintDescription}</p>
                  <form
                    action={createProblemHintFromProblemAction.bind(null, problem.id)}
                    className="grid gap-3"
                  >
                    {!translationSourceHint && (
                      <HintSolutionField proofs={selectedProofs} locale={interfaceLocale} showAuthors={canViewSolutions} />
                    )}
                    {translationSourceHint && (
                      <input
                        type="hidden"
                        name="sourceHintId"
                        value={translationSourceHint.id}
                      />
                    )}
                    <MarkdownEditor
                      name="bodyMarkdown"
                      initialValue={translationSourceHint?.bodyMarkdown}
                      minHeight="8rem"
                      lineNumbers={false}
                      draftKey={
                        translationSourceHint
                          ? `problem:${problem.id}:translate-hint:${translationSourceHint.id}`
                          : `problem:${problem.id}:new-hint`
                      }
                      resetSignal={selectedHints.length}
                    />
                    <button type="submit">
                      {translationSourceHint
                        ? t.problemDetail.saveHintTranslation
                        : t.problemDetail.saveProblemHint}
                    </button>
                  </form>
                </div>
              </details>
            )}
          </section>
        )}

        <section id="problem-solutions" className="zen-hide proof-section mt-8" data-tour-target="help">
          <div className="section-heading">
            <h2>{t.problemDetail.solutions}</h2>
            <span>{proofs.length}</span>
          </div>
          {isConjecture && proofs.length === 0 && (
            <p className="quality-banner quality-stub">{t.problemDetail.conjectureNoSolution}</p>
          )}
          {!canViewSolutions && (problem.hasGuidedExercise || proofs.length > 0) && (
            <p className="quality-banner quality-unreviewed">
              {t.problemDetail.solutionsHiddenUntilVerified}
            </p>
          )}
          {proofs.length > 0 && canViewSolutions && (
            <details className="proof-reveal-gate">
              <summary>
                <span>{t.problemDetail.revealSolutions}</span>
                <small>{t.problemDetail.revealWarning}</small>
              </summary>
              <div className="proof-list">
                {proofs.map((proof) => {
                  const votes = proofVotes.get(proof.id) ?? 0;
                  const userVotedProof = ownProofVoteIds.has(proof.id);
                  const accepted = proof.id === acceptedProofId;
                  const canEditProof = Boolean(user && canEditSolution(user, proof));
                  const isOwnProof = user?.id === proof.authorId || user?.id === proof.translatedById;
                  const openProofReports = proofReportsByProofId.get(proof.id) ?? [];
                  const ownOpenReport = user
                    ? openProofReports.find((report) => report.reporterId === user.id) ?? null
                    : null;
                  const showConcern =
                    solutionConcernIsPublic(openProofReports.map((report) => report.reporter.role)) ||
                    Boolean(isOwnProof) ||
                    Boolean(ownOpenReport) ||
                    Boolean(user && canUseModerationTools(user));
                  return (
                    <article id={`solution-${proof.id}`} key={proof.id} className={accepted ? "proof-card proof-accepted" : "proof-card"}>
                      <header className="proof-header">
                        <div>
                          {accepted && <span className="accepted-label">{t.problemDetail.communityAccepted}</span>}
                          {showConcern && openProofReports.length > 0 && (
                            <span className="solution-concern-label">
                              {ownOpenReport
                                ? t.problemDetail.yourSolutionReportPending
                                : t.problemDetail.solutionIssueReported}
                            </span>
                          )}
                          <p className="meta">
                            {showTrackLabels && trackLabels.has(proof.translationGroupId) && (
                              <strong className="proof-hint-track">{trackLabels.get(proof.translationGroupId)}</strong>
                            )}
                            {t.problemDetail.solutionBy}{" "}
                            <Link href={`/profile/${proof.author.profileSlug}`}>
                              <UserName user={proof.author} />
                            </Link>
                            {proof.translatedBy && (
                              <>
                                {" · "}{t.translations.translatedBy}{" "}
                                <Link href={`/profile/${proof.translatedBy.profileSlug}`}>
                                  <UserName user={proof.translatedBy} />
                                </Link>
                              </>
                            )}
                            {proof.language !== problem.language && (
                              <span className="content-language-badge" title={contentLanguageLabel(proof.language)}>
                                {proof.language.toUpperCase()}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="proof-actions">
                          <Link
                            href={`/problems/${proofProblemSlugById.get(proof.id) ?? problem.slug}/proofs/${proof.id}/discussion` as never}
                            className="proof-discussion-link"
                            title={t.problemDetail.openDiscussion}
                          >
                            <MessageCircle size={14} aria-hidden="true" />
                            <span>{t.problemDetail.discussions}</span>
                            {proof._count.comments > 0 && (
                              <span className="proof-discussion-count">{proof._count.comments}</span>
                            )}
                          </Link>
                          {canEditProof && (
                            <Link href={`/problems/${proofProblemSlugById.get(proof.id) ?? problem.slug}/proofs/${proof.id}/edit` as never} className="button secondary">
                              <Pencil size={16} />
                              {t.problemDetail.editSolution}
                            </Link>
                          )}
                          {user && proofTranslationHrefById.has(proof.id) && (
                            <Link
                              href={proofTranslationHrefById.get(proof.id) as never}
                              className="button secondary"
                            >
                              <Languages size={16} aria-hidden="true" />
                              {t.problemDetail.translateSolution}
                            </Link>
                          )}
                          {user ? (
                            <ParticleBurstZone kind="thumb" active={!userVotedProof && !isOwnProof}>
                              <form action={voteProofAction.bind(null, proof.id, proofProblemSlugById.get(proof.id) ?? problem.slug)}>
                                <button
                                  type="submit"
                                  className={userVotedProof ? "secondary vote-button-active" : "secondary"}
                                  disabled={isOwnProof}
                                  aria-pressed={userVotedProof}
                                  title={
                                    isOwnProof
                                      ? t.problemDetail.cannotVoteOwnSolution
                                      : userVotedProof
                                        ? t.problemDetail.removeUsefulVote
                                        : t.problemDetail.markUseful
                                  }
                                >
                                  <ThumbsUp size={16} />
                                  {votes}
                                </button>
                              </form>
                            </ParticleBurstZone>
                          ) : (
                            <span className="meta">{t.problemDetail.usefulVotes(votes)}</span>
                          )}
                        </div>
                      </header>
                      <MarkdownBlock html={proofBodyHtmlById.get(proof.id) ?? proof.bodyHtml} />
                    </article>
                  );
                })}
              </div>
            </details>
          )}
          {!problem.hasGuidedExercise && user && attempt?.status === "SOLVED" && ownProofForHint && (
            <details
              id="solution-hint"
              className="solution-hint-callout"
              open={queryParams.hint === "saved"}
            >
              <summary>
                <Lightbulb size={17} />
                <span>{ownProofs.length > 1
                  ? (interfaceLocale === "fr" ? "Indications pour vos solutions" : "Hints for your solutions")
                  : ownSolutionHint ? t.problemDetail.editSolutionHint : t.problemDetail.addSolutionHint}</span>
              </summary>
              <div className="solution-hint-body">
                {queryParams.hint === "saved" && <p className="success-text">{t.problemDetail.solutionHintSaved}</p>}
                <p>{t.problemDetail.solutionHintDescription}</p>
                <SolutionHintForm
                  key={ownProofForHint.id}
                  initialProofId={ownProofForHint.id}
                  solutions={ownProofs.map(proof => {
                    const hint = familyHints.find(item => item.proofId === proof.id);
                    return {
                      proofId: proof.id,
                      problemId: proof.problemId,
                      label: `Solution ${problem.proofs.indexOf(proof) + 1} · ${markdownExcerpt(proof.bodyMarkdown, "#" + proof.id, 65)}`,
                      initialValue: hint?.bodyMarkdown,
                      resetSignal: hint?.updatedAt.getTime() ?? 0
                    };
                  })}
                  labels={{
                    solution: interfaceLocale === "fr" ? "Solution associée" : "Related solution",
                    required: t.problemDetail.solutionHintRequired,
                    save: t.problemDetail.saveSolutionHint,
                    tooLong: t.problemDetail.solutionHintTooLong
                  }}
                />
              </div>
            </details>
          )}
          {user && (
            canViewSolutions && translationSourceProof ? (
              <details id="translate-solution" className="add-proof" open>
                <summary className="button">
                  {t.problemDetail.translateSolution}
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className="grid gap-3 pt-3">
                  <p className="muted text-sm">
                    {t.problemDetail.translateSolutionDescription(contentLanguageLabel(problem.language))}
                  </p>
                  {queryParams.solutionTranslationError === "links" && (
                    <p className="error-text">{t.problemDetail.solutionTranslationLinksRequired}</p>
                  )}
                  <form
                    action={translateProofAction.bind(
                      null,
                      problem.id,
                      problem.slug,
                      translationSourceProof.id
                    )}
                    className="grid gap-3"
                  >
                    <MarkdownEditor
                      name="bodyMarkdown"
                      initialValue={translationSourceProof.bodyMarkdown}
                      minHeight="12rem"
                      lineNumbers={false}
                      draftKey={`problem:${problem.id}:translate-solution:${translationSourceProof.id}`}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" className="button">{t.problemDetail.publishSolutionTranslation}</button>
                      <ContentPreviewButton contentType="solution" locale={interfaceLocale} />
                    </div>
                  </form>
                </div>
              </details>
            ) : (
              <details className="add-proof">
                <summary className="button">
                  {proofs.length === 0 ? t.problemDetail.firstSolution : t.problemDetail.addAnotherSolution}
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                {/* Target the form inside the disclosure so the browser opens it on fragment navigation. */}
                <ActionFeedbackForm id="write-solution" action={createProofFormAction.bind(null, problem.id, problem.slug, interfaceLocale)} className="grid gap-3 pt-3">
                  <LanguageField
                    defaultValue={problem.language}
                    label={interfaceLocale === "fr" ? "Langue de la solution" : "Solution language"}
                  />
                  <MarkdownEditor
                    name="bodyMarkdown"
                    minHeight="12rem"
                    lineNumbers={false}
                    draftKey={`problem:${problem.id}:new-solution`}
                    resetSignal={ownProofResetSignal}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className="button">{t.problemDetail.publishSolution}</button>
                    <ContentPreviewButton contentType="solution" locale={interfaceLocale} />
                  </div>
                </ActionFeedbackForm>
              </details>
            )
          )}
        </section>

        <section id="report" className="problem-report-section zen-hide">
          <details>
            <summary>{t.problemDetail.report}</summary>
            <form action={reportProblemAction.bind(null, problem.id)} className="mt-3 grid gap-2">
              <p className="muted text-sm">{t.problemDetail.reportGuidance}</p>
              <textarea
                name="reason"
                placeholder={t.problemDetail.reportPlaceholder}
                required
              />
              <button type="submit" className="secondary">
                {t.problemDetail.submit}
              </button>
            </form>
          </details>
        </section>

      </article>

        <aside className="problem-rail zen-hide">
        <nav className="problem-rail-actions" aria-label={t.problemDetail.problem}>
          {canProposeCurrentProblem && (
            <Link href={`/problems/${problem.slug}/edit`}>
              <span className="problem-rail-action-label">
                <Pencil size={16} aria-hidden="true" />
                <span>{publishesProblemEdits ? t.problemDetail.edit : "Propose an edit"}</span>
              </span>
            </Link>
          )}
          <Link href={`/problems/${problem.slug}/discussion`}>
            <span className="problem-rail-action-label">
              <MessageCircle size={16} aria-hidden="true" />
              <span>{t.problemDetail.discussions}</span>
            </span>
            <span className="problem-rail-action-count">{discussionPostCount}</span>
          </Link>
          <Link href={`/problems/${problem.slug}/history`}>
            <span className="problem-rail-action-label">
              <History size={16} aria-hidden="true" />
              <span>{t.conceptDetail.history}</span>
            </span>
          </Link>
          {user && problem.status === "PUBLISHED" && problem.listed && (
            <ProblemChallengeLauncher
              className="problem-rail-challenge-trigger"
              challengeLabels={t.social.challenge}
              linkLabels={{
                button: t.social.challengeLink.button,
                cancel: t.social.challengeLink.cancel,
                close: t.social.challengeLink.close,
                copied: t.social.challengeLink.copied,
                copy: t.social.challengeLink.copy,
                createAnother: t.social.challengeLink.createAnother,
                description: t.social.challengeLink.description,
                done: t.social.challengeLink.done,
                errors: t.social.challengeLink.errors,
                expiryNotice: t.social.challengeLink.expiryNotice,
                generate: t.social.challengeLink.generate,
                generating: t.social.challengeLink.generating,
                linkLabel: t.social.challengeLink.linkLabel,
                messagePlaceholder: t.social.challengeLink.messagePlaceholder,
                problem: t.social.challengeLink.problem,
                ready: t.social.challengeLink.ready,
                shareCopied: t.social.challengeLink.shareCopied,
                shareCopy: t.social.challengeLink.shareCopy,
                shareDescription: t.social.challengeLink.shareDescription,
                shareGenerate: t.social.challengeLink.shareGenerate,
                shareLinkLabel: t.social.challengeLink.shareLinkLabel,
                shareNative: t.social.challengeLink.shareNative,
                shareProblem: t.social.challengeLink.shareProblem,
                shareReady: t.social.challengeLink.shareReady,
                shareText: t.social.challengeLink.shareText,
                shareTitle: t.social.challengeLink.shareTitle,
                title: t.social.challengeLink.title
              }}
              problem={{
                difficulty: problem.difficulty,
                domainLabel: translatedDomainLabel(heroDomain, t.home.domainLabels),
                language: problem.language,
                listed: problem.listed,
                slug: problem.slug,
                title: problem.title,
                titleHtml: problemTitleHtml
              }}
            />
          )}
          <a href="#report">
            <span className="problem-rail-action-label">
              <Flag size={16} aria-hidden="true" />
              <span>{t.problemDetail.report}</span>
            </span>
          </a>
        </nav>

          {nextProblem && (
            <section className="problem-next-card">
              <span aria-hidden="true">⇉</span>
              <p>{copy.next}</p>
              <h2><AsyncMarkdownInline markdown={nextProblem.title} /></h2>
              <div>
                <Difficulty value={nextProblem.difficulty} compact />
                <small>{translatedDomainLabel(nextProblem.domains[0] ?? "OTHER", t.home.domainLabels)}</small>
              </div>
              <Link href={`/problems/${nextProblem.slug}?recommended=1`}>{copy.open}</Link>
            </section>
          )}

        {showVerificationRail && (
          <section className="action-surface" id="problem-verification">
            {user &&
              problem.verificationMode === ProblemVerificationMode.SELF_CHECK &&
              user.id !== problem.authorId && (
                <form action={markProblemSolvedAction.bind(null, problem.id, problem.slug)} className="verification-box">
                  <p className="font-medium">{t.problemDetail.verification}</p>
                  <p className="muted text-sm">
                    {problem.verificationPrompt || t.problemDetail.verificationPlaceholder}
                  </p>
                  <input name="verificationAnswer" required placeholder={t.problemDetail.shortAnswer} />
                  <button type="submit" className="secondary w-full">
                    <Check size={17} />
                    {t.problemDetail.checkAndMarkSolved}
                  </button>
                </form>
              )}
            {user &&
              problem.verificationMode === ProblemVerificationMode.AUTHOR_REVIEW &&
              user.id !== problem.authorId && (
                <form action={markProblemSolvedAction.bind(null, problem.id, problem.slug)} className="verification-box">
                  <p className="font-medium">{t.problemDetail.authorReview}</p>
                  <p className="muted text-sm">
                    {problem.verificationPrompt || t.problemDetail.authorReviewDescription}
                  </p>
                  <textarea name="verificationAnswer" required placeholder={t.problemDetail.explainAnswer} />
                  <button type="submit" className="secondary w-full">
                    {t.problemDetail.requestVerification}
                  </button>
                </form>
              )}
            {ownVerificationRequests.length > 0 && (
              <div className="verification-history">
                {ownVerificationRequests.map((request) => (
                  <Link
                    key={request.id}
                    href={`/problems/${problem.slug}/verification/${request.id}` as never}
                    className="verification-thread verification-thread-link"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span>{t.problemDetail.reviewStatus(verificationStatusLabel(request.status))}</span>
                    <span>{request.messages.length ? t.problemDetail.messages(request.messages.length) : t.problemDetail.openDiscussion}</span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {pendingVerificationRequests.length > 0 && (
          <section className="sidebar-section verification-review-list">
            <h2 className="mb-3 font-semibold">{t.problemDetail.pendingVerifications}</h2>
            <div className="grid gap-3">
              {pendingVerificationRequests.map((request) => (
                <div key={request.id} className="verification-review-card">
                  <p className="meta">
                    <UserName user={request.user} />
                  </p>
                  <div className="verification-submission">
                    <strong>{t.problemDetail.submittedAnswer}</strong>
                    <p>{request.answer}</p>
                  </div>
                  <Link
                    href={`/problems/${problem.slug}/verification/${request.id}` as never}
                    className="verification-thread verification-thread-link"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span>{t.problemDetail.openDiscussion}</span>
                    <span>{request.messages.length ? t.problemDetail.messages(request.messages.length) : t.problemDetail.noMessagesYet}</span>
                  </Link>
                </div>
              ))}
            </div>
          </section>
        )}

        <LinkedConcepts className="sidebar-section" source={problem} links={links} heading={t.problemDetail.linkedConcepts} />

        {(attempt?.status === "SOLVED" || user?.id === problem.authorId) &&
          <RelatedArticles problemGroup={problem.translationGroupId} language={preferredLanguage} />}

      </aside>
      </div>
    </div>
  );
}
