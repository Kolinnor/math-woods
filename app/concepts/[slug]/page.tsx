import { conceptDomainCodes } from "@/lib/concept-domains";
import { ConceptProofs } from "@/components/ConceptProofs";
import { contentWithProofs } from "@/lib/concept-proofs";
import { ConceptBacklinks } from "@/components/ConceptBacklinks";
import { RelatedArticles } from "@/components/articles/RelatedArticles";
import { contentWithHistory } from "@/lib/content-history";
import { AdditionalConceptLinks } from "@/components/AdditionalConceptLinks";
import { ContentHistory } from "@/components/ContentHistory";
import { redirectHistoricalContentSlug } from "@/lib/content-slug-redirect";
import type { Metadata, Route } from "next";
import { ConceptStatus, MathDomain } from "@prisma/client";
import { Flag, GitMerge, History, MessageCircle, Pencil, Plus, Users } from "lucide-react";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ActionFeedbackForm } from "@/components/ActionFeedbackForm";
import { conceptStatusAllowsReview } from "@/lib/form-feedback";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConceptShareLauncher } from "@/components/ConceptShareLauncher";
import { ConceptPracticeQueue } from "@/components/ConceptPracticeQueue";
import { ConceptEditedBadge, ConceptStatusBadge } from "@/components/ConceptStatusBadge";
import { StatusDisclosure } from "@/components/StatusDisclosure";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { ContentTranslations } from "@/components/ContentTranslations";
import { splitConceptNote } from "@/lib/concept-note";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { GuestContentViewGate } from "@/components/GuestContentViewGate";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserName } from "@/components/UserName";
import {
  downgradeConceptStatusAction,
  dismissConceptTranslationStaleNoticeAction,
  markConceptReviewedFormAction,
  markConceptUsableAction
} from "@/lib/actions/concept-actions";
import { reportConceptAction } from "@/lib/actions/moderation-actions";
import { getCurrentUser } from "@/lib/auth";
import { canPublishConceptEditForConcept } from "@/lib/concept-edit-access";
import { MAX_CONCEPT_EXERCISES } from "@/lib/concept-exercises";
import { prisma } from "@/lib/db";
import { translatedDomainLabel as translatedDomainOptionLabel } from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import type { Dictionary } from "@/lib/i18n/types";
import { contentLanguageLabel } from "@/lib/languages";
import { renderInlineMarkdown } from "@/lib/markdown";
import { markdownExcerpt } from "@/lib/metadata-text";
import {
  canChangeConceptStatus,
  canDowngradeConceptStatus,
  canProposeConceptEdit,
  canReviewConcept,
  canUseAdminTools
} from "@/lib/permissions";
import { problemDifficultyTone } from "@/lib/problem-difficulty";
import { visibleProblemWhere } from "@/lib/problem-visibility";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { resolveConceptAlias } from "@/lib/concept-alias-search";
import {
  renderMarkdownCollectionForContentLanguage,
  renderMarkdownForContentLanguage,
  resolveConceptLinksForLanguage,
  resolveConceptTitlesForLanguage,
  resolveProblemLinksForLanguage
} from "@/lib/translated-markdown";
import { conceptTranslationFreshness } from "@/lib/translation-freshness";
import {
  nextMissingTranslationLanguage,
  requestedTranslationLanguage,
  selectContentTranslation,
  selectExactContentTranslationsByGroup,
  TRANSLATION_VIEW_LANGUAGE_PARAM
} from "@/lib/translation-routing";
import { cleanWikiLinkTarget, missingConceptHref } from "@/lib/wikilinks";
import { readerPageLinks } from "@/lib/citation-pages-db";
import { ProblemCitations } from "@/components/ProblemCitations";
import { withCitationImages } from "@/lib/citation-images";
import { parseConceptCitations } from "@/lib/concept-citations";
import { localizedTranslation } from "@/lib/library-queries";

export const dynamic = "force-dynamic";

function translatedDomainLabel(domain: MathDomain | string, t: Dictionary) {
  return translatedDomainOptionLabel(domain, t.home.domainLabels);
}

function titleFromConceptSlug(slug: string) {
  return slug
    .split("-")
    .filter(Boolean)
    .join(" ");
}

function uniqueLinksByTargetSlug<T extends { targetSlug: string }>(links: T[]) {
  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.targetSlug)) return false;
    seen.add(link.targetSlug);
    return true;
  });
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  await redirectHistoricalContentSlug("concept", slug);
  let concept = await prisma.concept.findUnique({
    where: { slug },
    select: {
      slug: true,
      title: true,
      bodyMarkdown: true,
      translationGroupId: true
    }
  });
  if (!concept) {
    concept = (await prisma.conceptRedirect.findUnique({
      where: { sourceSlug: slug },
      select: {
        targetConcept: {
          select: { slug: true, title: true, bodyMarkdown: true, translationGroupId: true }
        }
      }
    }))?.targetConcept ?? null;
  }
  if (!concept) return {};

  const translations = await prisma.concept.findMany({
    where: { translationGroupId: concept.translationGroupId },
    select: { slug: true, language: true }
  });
  const description = markdownExcerpt(splitConceptNote(concept.bodyMarkdown).body, "A Math Woods concept.");

  return {
    title: `${concept.title} - Math Woods`,
    description,
    alternates: {
      canonical: `/concepts/${concept.slug}`,
      languages: Object.fromEntries(
        translations.map((translation) => [translation.language, `/concepts/${translation.slug}`])
      )
    },
    openGraph: {
      title: concept.title,
      description,
      url: `/concepts/${concept.slug}`,
      siteName: "Math Woods",
      type: "article"
    },
    twitter: {
      card: "summary",
      title: concept.title,
      description
    }
  };
}

export default async function ConceptPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ viewLanguage?: string; missingTitle?: string; editProposal?: string }>;
}) {
  const { slug } = await params;
  await redirectHistoricalContentSlug("concept", slug);
  const queryParams = searchParams ? await searchParams : {};
  const user = await getCurrentUser();
  const t = await getTranslations();
  const interfaceLocale = await getInterfaceLocale();
  const preferredLanguage = await getPreferredContentLanguage();
  const concept = await prisma.concept.findUnique({
    where: { slug },
    include: {
      createdBy: true,
      lastEditedBy: true,
      aliases: { orderBy: { alias: "asc" } },
      practiceExercises: {
        where: {
          problem: {
            isExercise: true,
            listed: true,
            status: "PUBLISHED",
            ...visibleProblemWhere(user)
          }
        },
        orderBy: { position: "asc" },
        select: {
          position: true,
          problem: {
            select: {
              id: true,
              slug: true,
              title: true,
              bodyMarkdown: true,
              language: true,
              difficulty: true,
              authorId: true,
              translationGroupId: true
            }
          }
        }
      },
      references: { orderBy: { position: "asc" } },
      libraryReferences: {
        include: { reference: { include: { translations: true } } },
        orderBy: { position: "asc" }
      },
      translatedFromConcept: {
        select: { id: true, slug: true, title: true, language: true, createdById: true }
      },
      mergeContributors: { include: { user: true } },
      _count: { select: { practiceExercises: true, talkPosts: true } }
    }
  });

  if (!concept) {
    const alias = await resolveConceptAlias(slug, requestedTranslationLanguage(queryParams.viewLanguage) ?? preferredLanguage);
    if (alias) redirect(`/concepts/${alias.slug}?viewLanguage=${encodeURIComponent(alias.language)}`);
    const merged = await prisma.conceptRedirect.findUnique({
      where: { sourceSlug: slug },
      include: { targetConcept: true }
    });
    if (merged) redirect(`/concepts/${merged.targetConcept.slug}`);

    const missingTitle =
      cleanWikiLinkTarget(queryParams.missingTitle ?? "") || titleFromConceptSlug(slug);
    const createConceptHref = `/concepts/new?title=${encodeURIComponent(missingTitle)}`;
    const contributionHref = user
      ? createConceptHref
      : `/login?returnTo=${encodeURIComponent(createConceptHref)}`;

    return (
      <ForestPageLayout
        title={missingTitle}
        eyebrow={t.conceptDetail.missingEyebrow}
        heroImage="/art/birch-grove.jpg"
        heroAlt="Ivan Shishkin, Birch Grove"
        description={t.conceptDetail.missingDescription}
        workspaceClassName="forest-page-workspace-narrow"
      >
        <section className="panel grid gap-4 p-5">
          <div className="grid gap-2">
            <h2 className="text-xl font-semibold">{t.conceptDetail.missingHelpTitle}</h2>
            <p>{t.conceptDetail.missingHelpBody}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href={contributionHref as never} className="button">
              {user
                ? t.conceptDetail.createMissingConcept
                : t.conceptDetail.signInToCreateMissingConcept}
            </Link>
            <Link href="/concepts" className="button secondary">
              {t.conceptDetail.browseConcepts}
            </Link>
            <Link href={"/contributing/guides/concepts" as Route} className="button secondary">
              {t.conceptGuide.openGuide}
            </Link>
          </div>
        </section>
      </ForestPageLayout>
    );
  }
  const contributorRevisions = await prisma.pageRevision.findMany({
    where: {
      pageType: "CONCEPT",
      pageId: concept.id,
      editedById: { not: null }
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    distinct: ["editedById"],
    select: { editedBy: true }
  });
  const contributorsById = new Map<number, NonNullable<typeof concept.createdBy>>();
  for (const contributor of [
    concept.createdBy,
    ...contributorRevisions.map((revision) => revision.editedBy),
    ...concept.mergeContributors.map((credit) => credit.user),
    concept.lastEditedBy
  ]) {
    if (contributor) contributorsById.set(contributor.id, contributor);
  }
  const contributors = [...contributorsById.values()];
  const practiceTranslationGroupIds = [
    ...new Set(concept.practiceExercises.map(({ problem }) => problem.translationGroupId))
  ];
  const [
    translations,
    outgoingLinks,
    backlinks,
    practiceSolvedAttempts,
    localizedPracticeProblems
  ] = await Promise.all([
    prisma.concept.findMany({
      where: {
        translationGroupId: concept.translationGroupId,
        id: { not: concept.id }
      },
      select: { slug: true, title: true, language: true, translatedFromConceptId: true },
      orderBy: { language: "asc" }
    }),
    prisma.internalLink.findMany({
      where: { sourceType: "CONCEPT", sourceId: concept.id },
      orderBy: { targetSlug: "asc" }
    }),
    prisma.internalLink.findMany({
      where: { targetSlug: concept.slug, exists: true },
      orderBy: { createdAt: "desc" }
    }),
    practiceTranslationGroupIds.length
      ? prisma.problemAttempt.findMany({
          where: {
            status: "SOLVED",
            problem: { translationGroupId: { in: practiceTranslationGroupIds } }
          },
          select: {
            userId: true,
            problem: { select: { translationGroupId: true } }
          }
        })
      : [],
    practiceTranslationGroupIds.length
      ? prisma.problem.findMany({
          where: {
            translationGroupId: { in: practiceTranslationGroupIds },
            language: concept.language,
            isExercise: true,
            listed: true,
            status: "PUBLISHED",
            ...visibleProblemWhere(user)
          },
          select: {
            id: true,
            slug: true,
            title: true,
            bodyMarkdown: true,
            language: true,
            difficulty: true,
            authorId: true,
            translationGroupId: true,
            translatedFromProblemId: true
          }
        })
      : []
  ]);
  const localizedPracticeProblemByGroup = new Map(
    selectExactContentTranslationsByGroup(
      localizedPracticeProblems.map((problem) => ({
        ...problem,
        isSource: problem.translatedFromProblemId === null
      })),
      concept.language
    ).map((problem) => [problem.translationGroupId, problem] as const)
  );
  const solvedUsersByPracticeGroup = new Map<string, Set<number>>();
  for (const attempt of practiceSolvedAttempts) {
    const groupId = attempt.problem.translationGroupId;
    const solvedUsers = solvedUsersByPracticeGroup.get(groupId) ?? new Set<number>();
    solvedUsers.add(attempt.userId);
    solvedUsersByPracticeGroup.set(groupId, solvedUsers);
  }
  const requestedLanguage = requestedTranslationLanguage(queryParams.viewLanguage);
  const targetViewLanguage = requestedLanguage ?? preferredLanguage;
  const selectedTranslation = selectContentTranslation(
    [
      {
        slug: concept.slug,
        language: concept.language,
        isSource: concept.translatedFromConceptId === null
      },
      ...translations.map((translation) => ({
        ...translation,
        isSource: translation.translatedFromConceptId === null
      }))
    ],
    targetViewLanguage
  );
  if (selectedTranslation?.slug && selectedTranslation.slug !== concept.slug) {
    const viewLanguageQuery = requestedLanguage
      ? `?${TRANSLATION_VIEW_LANGUAGE_PARAM}=${encodeURIComponent(requestedLanguage)}`
      : "";
    redirect(`/concepts/${selectedTranslation.slug}${viewLanguageQuery}`);
  }
  const uniqueOutgoingLinks = uniqueLinksByTargetSlug(outgoingLinks);
  const { note, body } = splitConceptNote(concept.bodyMarkdown);
  const existingOutgoingSlugs = uniqueOutgoingLinks.filter((link) => link.exists).map((link) => link.targetSlug);
  const [
    [conceptBodyHtml, noteHtml],
    conceptTitleHtml,
    translationFreshness,
    outgoingConceptLinkBySlug,
    outgoingConceptTitleBySlug,
    practiceExercises
  ] = await Promise.all([
    renderMarkdownCollectionForContentLanguage(note ? [body, note] : [body], concept.language),
    renderInlineMarkdown(concept.title),
    conceptTranslationFreshness(concept.translatedFromConcept, concept.translatedFromRevisionId),
    resolveConceptLinksForLanguage(
      existingOutgoingSlugs,
      concept.language
    ),
    resolveConceptTitlesForLanguage(existingOutgoingSlugs, concept.language),
    Promise.all(
      [...concept.practiceExercises]
        .map(({ position, problem }) => ({
          position,
          problem: localizedPracticeProblemByGroup.get(problem.translationGroupId) ?? problem
        }))
        .sort(
          (left, right) =>
            (left.problem.difficulty ?? 101) - (right.problem.difficulty ?? 101) ||
            left.position - right.position
        )
        .map(async ({ problem }) => {
          const solvedUsers = solvedUsersByPracticeGroup.get(problem.translationGroupId) ?? new Set<number>();
          const [titleHtml, blurbHtml] = await Promise.all([
            renderInlineMarkdown(problem.title),
            renderMarkdownForContentLanguage(problem.bodyMarkdown, problem.language)
          ]);

          return {
            ...problem,
            titleHtml,
            difficultyTone: problemDifficultyTone(problem.difficulty),
            solved: Boolean(user && solvedUsers.has(user.id)),
            blurbHtml
          };
        })
    )
  ]);
  const isLanguageFallback = targetViewLanguage !== concept.language;
  const visibleCitations = parseConceptCitations(concept.libraryReferences);
  const conceptStatusLabel = t.concepts.statuses[concept.status] ?? concept.status.toLowerCase();
  const downgradeTargets = user
    ? [ConceptStatus.STUB, ConceptStatus.USABLE].filter((status) =>
        canDowngradeConceptStatus(user, concept, status)
      )
    : [];
  const conceptKindLabel = t.concepts.kinds[concept.kind];
  const conceptDomainLabel = conceptDomainCodes(concept).map(code => translatedDomainLabel(code, t)).join(" · ");
  const hasReadingHeader =
    isLanguageFallback ||
    Boolean(translationFreshness?.stale);

  const targetTranslationLanguage = nextMissingTranslationLanguage(concept.language, translations, targetViewLanguage);
  const addTranslationHref = targetTranslationLanguage
    ? `/concepts/${concept.slug}/translate?language=${targetTranslationLanguage}`
    : undefined;
  const canManageTranslationFreshness = Boolean(
    user &&
      translationFreshness?.stale &&
      concept.translatedFromConcept &&
      (concept.translatedFromConcept.createdById === user.id || canUseAdminTools(user))
  );
  const publishesConceptEdits = user
    ? await canPublishConceptEditForConcept(user, concept)
    : false;

  const conceptLookupSlugs = [concept.slug, ...concept.aliases.map((alias) => alias.aliasSlug)];
  const [problemBacklinks, conceptBacklinks, spoilerProblemBacklinksRaw] = await Promise.all([
    prisma.problem.findMany({
      where: {
        status: "PUBLISHED",
        listed: true,
        ...visibleProblemWhere(user),
        id: {
          in: backlinks.filter((link) => link.sourceType === "PROBLEM").map((link) => link.sourceId)
        }
      },
      select: { id: true, slug: true, title: true, language: true, difficulty: true, isExercise: true }
    }),
    prisma.concept.findMany({
      where: {
        id: {
          in: backlinks.filter((link) => link.sourceType === "CONCEPT").map((link) => link.sourceId)
        }
      },
      select: { id: true, slug: true, title: true, language: true }
    }),
    prisma.problem.findMany({
      where: {
        status: "PUBLISHED",
        listed: true,
        language: concept.language,
        ...visibleProblemWhere(user),
        spoilerTags: {
          some: {
            tag: {
              slug: { in: conceptLookupSlugs }
            }
          }
        }
      },
      select: { id: true, slug: true, title: true, language: true, isExercise: true },
      orderBy: { updatedAt: "desc" },
      take: 30
    })
  ]);
  const problemBacklinkIds = new Set(problemBacklinks.map((problem) => problem.id));
  const regularProblemBacklinks = problemBacklinks.filter((problem) => !problem.isExercise);
  const spoilerProblemBacklinks = spoilerProblemBacklinksRaw.filter(
    (problem) => !problem.isExercise && !problemBacklinkIds.has(problem.id)
  );
  const [problemBacklinkLinkBySlug, conceptBacklinkLinkBySlug, conceptBacklinkTitleBySlug] = await Promise.all([
    resolveProblemLinksForLanguage(
      [...problemBacklinks, ...spoilerProblemBacklinks].map((problem) => problem.slug),
      concept.language,
      { status: "PUBLISHED", listed: true, ...visibleProblemWhere(user) }
    ),
    resolveConceptLinksForLanguage(conceptBacklinks.map((item) => item.slug), concept.language),
    resolveConceptTitlesForLanguage(conceptBacklinks.map((item) => item.slug), concept.language)
  ]);
  const backlinkCollator = new Intl.Collator(concept.language, { sensitivity: "base", numeric: true });
  const sortedBacklinks = [
    ...problemBacklinks.map((problem) => {
      const resolved = problemBacklinkLinkBySlug.get(problem.slug);
      return {
        key: `p-${problem.id}`,
        href: resolved?.href ?? `/problems/${problem.slug}`,
        title: resolved?.title ?? problem.title,
        language: resolved?.language ?? problem.language
      };
    }),
    ...conceptBacklinks.map((item) => ({
      key: `c-${item.id}`,
      href: conceptBacklinkLinkBySlug.get(item.slug)?.href ?? `/concepts/${item.slug}`,
      title: conceptBacklinkTitleBySlug.get(item.slug) ?? item.title,
      language: conceptBacklinkLinkBySlug.get(item.slug)?.language ?? item.language
    }))
  ].sort((left, right) => backlinkCollator.compare(left.title, right.title) || backlinkCollator.compare(left.key, right.key));

  return (
    <ForestPageLayout
      className="concept-detail-page"
      title={<AsyncMarkdownInline markdown={concept.title} />}
      heroImage="/art/birch-grove.jpg"
      heroAlt="Ivan Shishkin, Birch Grove"
      description={
        <>
          {conceptKindLabel} / {conceptDomainLabel} /{" "}
          {concept.status === "STUB" ? (
            <StatusDisclosure label={conceptStatusLabel} closeLabel={t.common.close}
              badge={<ConceptStatusBadge status={concept.status} label={conceptStatusLabel} />}>
              <p>{t.conceptDetail.stubExplanation}</p>
              {user && canChangeConceptStatus(user, concept, ConceptStatus.USABLE) && (
                <form action={markConceptUsableAction.bind(null, concept.id)}>
                  <button type="submit" className="secondary">{t.conceptDetail.markUsable}</button>
                </form>
              )}
            </StatusDisclosure>
          ) : concept.status === "USABLE" ? (
            <StatusDisclosure label={conceptStatusLabel} closeLabel={t.common.close}
              badge={<ConceptStatusBadge status={concept.status} label={conceptStatusLabel} />}>
              <p>{t.conceptDetail.usableNotice}</p>
              {user && canReviewConcept(user, concept) ? (
                <ActionFeedbackForm action={markConceptReviewedFormAction.bind(null, concept.id, interfaceLocale)} className="mt-2">
                  <button type="submit" className="secondary">
                    {t.conceptDetail.markReviewed}
                  </button>
                </ActionFeedbackForm>
              ) : user && concept.createdById === user.id ? (
                <p className="concept-review-requirement mt-2">{t.conceptDetail.reviewRequiresAnotherUser}</p>
              ) : null}
            </StatusDisclosure>
          ) : <ConceptStatusBadge status={concept.status} label={conceptStatusLabel} />}
          {concept.needsReviewAfterEdit && (
            <ConceptEditedBadge label={t.conceptDetail.editedSinceReview} />
          )}
        </>
      }
      meta={
        <div className="concept-translation-row">
          <ContentTranslations
            currentLanguage={concept.language}
            hrefPrefix="/concepts"
            translations={translations}
            addTranslationLabel={t.translations.addTranslation}
            createHref={addTranslationHref}
          />
        </div>
      }
      titleBelowHero
      workspaceClassName="concept-detail-workspace"
    >
    <GuestContentViewGate
      contentKey={`concept:${concept.translationGroupId}`}
      redirectingLabel={t.guestContentGate.redirecting}
      signedIn={Boolean(user)}
    />
    <div className="concept-detail-layout">
      <article className="concept-detail-article">
        {queryParams.editProposal === "submitted" && (
          <p className="quality-banner quality-unreviewed mb-4" role="status">
            {t.contentEditor.conceptProposalSubmitted}
          </p>
        )}
        {queryParams.editProposal === "unchanged" && (
          <p className="quality-banner quality-unreviewed mb-4" role="status">
            {t.contentEditor.conceptProposalUnchanged}
          </p>
        )}
        {hasReadingHeader && (
          <div className="reading-header mb-5">
            {isLanguageFallback && (
              <p className="quality-banner quality-unreviewed mb-4 text-sm">
                {t.translations.fallbackNotice(contentLanguageLabel(concept.language), contentLanguageLabel(targetViewLanguage))}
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
                    <form action={dismissConceptTranslationStaleNoticeAction.bind(null, concept.id)}>
                      <button type="submit" className="secondary translation-stale-dismiss">
                        {t.translations.dismiss}
                      </button>
                    </form>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {concept.status === "CONTROVERSIAL" && (
          <p className="quality-banner quality-controversial mb-4">
            {t.conceptDetail.controversialNotice}
          </p>
        )}

        {concept.needsReviewAfterEdit && (
          <div className="quality-banner quality-needs-work mb-4">
            <strong>{t.conceptDetail.editedSinceReview}.</strong>{" "}
            {t.conceptDetail.editedSinceReviewNotice}
            {user && conceptStatusAllowsReview(concept.status) && canReviewConcept(user, concept) ? (
              <ActionFeedbackForm action={markConceptReviewedFormAction.bind(null, concept.id, interfaceLocale)} className="mt-2">
                <button type="submit" className="secondary">
                  {t.conceptDetail.confirmReview}
                </button>
              </ActionFeedbackForm>
            ) : user && concept.createdById === user.id ? (
              <p className="concept-review-requirement mt-2">{t.conceptDetail.reviewRequiresAnotherUser}</p>
            ) : null}
          </div>
        )}

        {concept.status === "MISSING" && (
          <div className="quality-banner quality-stub mb-4">
            <strong>{t.concepts.statuses[concept.status]}.</strong>{" "}
            {t.conceptDetail.stubStatusNotice}
            {user && canChangeConceptStatus(user, concept, ConceptStatus.USABLE) && (
              <form action={markConceptUsableAction.bind(null, concept.id)} className="mt-2">
                <button type="submit" className="secondary">
                  {t.conceptDetail.markUsable}
                </button>
              </form>
            )}
            {user && concept.createdById === user.id && (
              <p className="concept-review-requirement mt-2">{t.conceptDetail.usableRequiresAnotherUser}</p>
            )}
          </div>
        )}

        {noteHtml && <aside className="concept-hatnote"><MarkdownBlock html={noteHtml} /></aside>}
        <section className="reading-surface concept-reading-surface">
          <MarkdownBlock html={conceptBodyHtml} />
        </section>

        <ConceptProofs value={concept.proofs} language={concept.language} locale={interfaceLocale} />
        <AdditionalConceptLinks markdown={contentWithProofs(contentWithHistory(concept.bodyMarkdown, concept), concept)} slugs={concept.additionalConceptSlugs} language={concept.language} locale={interfaceLocale} />
        <ContentHistory kind="concept" content={concept} locale={interfaceLocale} />

        {practiceExercises.length > 0 && (
          <ConceptPracticeQueue
            expectedLanguage={concept.language}
            exercises={practiceExercises.map((exercise) => ({
              id: exercise.id,
              slug: exercise.slug,
              titleHtml: exercise.titleHtml,
              language: exercise.language,
              difficulty: exercise.difficulty,
              difficultyTone: exercise.difficultyTone,
              solved: exercise.solved,
              blurbHtml: exercise.blurbHtml
            }))}
            labels={{
              title: t.conceptDetail.practiceWithExercises,
              previous: t.conceptDetail.previousExercise,
              next: t.conceptDetail.nextExercise,
              open: t.conceptDetail.openExercise,
              solved: t.problemDetail.solved,
              difficultyUnset: t.common.difficultyUnset,
              difficulty: t.problems.difficulty
            }}
          />
        )}

        {(regularProblemBacklinks.length > 0 || spoilerProblemBacklinks.length > 0) && (
        <div className="concept-problem-boxes">
          {regularProblemBacklinks.length > 0 && <details className="concept-problem-box">
            <summary>
              <span>{t.conceptDetail.problemsUsingConcept(regularProblemBacklinks.length)}</span>
            </summary>
            <div className="concept-problem-list">
              {regularProblemBacklinks.map((problem) => (
                <Link key={problem.id} href={(problemBacklinkLinkBySlug.get(problem.slug)?.href ?? `/problems/${problem.slug}`) as never} className="concept-problem-link">
                  <AsyncMarkdownInline markdown={problemBacklinkLinkBySlug.get(problem.slug)?.title ?? problem.title} />
                  <ContentLanguageFallback language={problemBacklinkLinkBySlug.get(problem.slug)?.language ?? problem.language} expectedLanguage={concept.language} />
                </Link>
              ))}
            </div>
          </details>}

          {spoilerProblemBacklinks.length > 0 && <details className="concept-problem-box">
            <summary>
              <span>{t.conceptDetail.spoilerProblemsUsingConcept(spoilerProblemBacklinks.length)}</span>
            </summary>
            <div className="concept-problem-list">
              {spoilerProblemBacklinks.map((problem) => (
                <Link key={problem.id} href={(problemBacklinkLinkBySlug.get(problem.slug)?.href ?? `/problems/${problem.slug}`) as never} className="concept-problem-link">
                  <AsyncMarkdownInline markdown={problemBacklinkLinkBySlug.get(problem.slug)?.title ?? problem.title} />
                  <ContentLanguageFallback language={problemBacklinkLinkBySlug.get(problem.slug)?.language ?? problem.language} expectedLanguage={concept.language} />
                </Link>
              ))}
            </div>
          </details>}
        </div>
        )}

        <ProblemCitations pageLinks={await readerPageLinks(prisma, user, visibleCitations, interfaceLocale)} citations={withCitationImages(visibleCitations, concept.libraryReferences)} locale={interfaceLocale} exportHref={`/concepts/${concept.slug}/export`} />
        {user?.emailVerifiedAt && concept.libraryReferences.some(item => item.referenceId === null) && <details className="zen-meta">
          <summary>{interfaceLocale === "fr" ? "Proposer une ressource au catalogue (facultatif)" : "Propose a catalogue resource (optional)"}</summary>
          <ul>{concept.libraryReferences.filter(item => item.referenceId === null).map(item => <li key={item.citationKey}>
            <Link href={{ pathname: "/contributing/references", query: { concept: concept.slug, citation: item.citationKey } }}>{item.text}</Link>
          </li>)}</ul>
        </details>}
      </article>

      <aside className="concept-detail-rail">
        <nav className="problem-rail-actions concept-rail-actions" aria-label={t.conceptDetail.concept}>
          {user && canProposeConceptEdit(user) && (
            <Link href={`/concepts/${concept.slug}/edit`}>
              <span className="problem-rail-action-label">
                <Pencil size={16} aria-hidden="true" />
                <span>{publishesConceptEdits ? t.conceptDetail.edit : t.contentEditor.proposeEdit}</span>
              </span>
            </Link>
          )}
          {user && concept._count.practiceExercises < MAX_CONCEPT_EXERCISES && (
            <Link href={`/problems/new?exercise=1&concept=${encodeURIComponent(concept.slug)}&language=${encodeURIComponent(concept.language)}`}>
              <span className="problem-rail-action-label"><Plus size={16} aria-hidden="true" /><span>{t.conceptDetail.createExercise}</span></span>
            </Link>
          )}
          <Link href={`/concepts/${concept.slug}/talk`}>
            <span className="problem-rail-action-label"><MessageCircle size={16} aria-hidden="true" /><span>{t.conceptDetail.talk}</span></span>
            <span className="problem-rail-action-count">{concept._count.talkPosts}</span>
          </Link>
          <Link href={`/concepts/${concept.slug}/history`}>
            <span className="problem-rail-action-label"><History size={16} aria-hidden="true" /><span>{t.conceptDetail.history}</span></span>
          </Link>
          {user && (
            <ConceptShareLauncher
              className="problem-rail-challenge-trigger"
              concept={{
                domainLabel: conceptDomainLabel,
                slug: concept.slug,
                title: concept.title,
                titleHtml: conceptTitleHtml
              }}
              labels={t.social.conceptShare}
            />
          )}
          {user && (
            <Link href={`/concepts/${concept.slug}/merge` as never}>
              <span className="problem-rail-action-label"><GitMerge size={16} aria-hidden="true" /><span>{interfaceLocale === "fr" ? "Rapprocher" : "Merge or link"}</span></span>
            </Link>
          )}
        </nav>
        {downgradeTargets.length > 0 && (
          <details className="concept-status-controls">
            <summary>{t.conceptDetail.changeStatus}</summary>
            <form action={downgradeConceptStatusAction.bind(null, concept.id)}>
              <p>{t.conceptDetail.changeStatusHelp}</p>
              <label>
                <span>{t.conceptDetail.status}</span>
                <select name="status" defaultValue={downgradeTargets[0]} required>
                  {downgradeTargets.map((status) => (
                    <option key={status} value={status}>
                      {t.concepts.statuses[status]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t.conceptDetail.statusChangeReason}</span>
                <textarea
                  name="reason"
                  maxLength={240}
                  placeholder={t.conceptDetail.statusChangeReasonPlaceholder}
                  required
                />
              </label>
              <ConfirmSubmitButton className="secondary" message={t.conceptDetail.confirmStatusChange}>
                {t.conceptDetail.applyStatusChange}
              </ConfirmSubmitButton>
            </form>
          </details>
        )}
        {concept.aliases.length > 0 && (
          <details className="concept-rail-section concept-alias-list">
            <summary>{t.contentEditor.aliases} ({concept.aliases.length})</summary>
            <ul>{concept.aliases.map(({ alias }) => <li key={alias}><AsyncMarkdownInline markdown={alias} /></li>)}</ul>
          </details>
        )}
        {contributors.length > 0 && (
          <section className="concept-rail-section concept-contributors">
            <h2><Users size={16} aria-hidden="true" />{t.conceptDetail.contributors}</h2>
            <div className="concept-contributor-list">
              {contributors.map((contributor) => (
                <Link
                  key={contributor.id}
                  href={`/profile/${contributor.profileSlug}`}
                  className="concept-contributor-link"
                >
                  <UserName user={contributor} />
                </Link>
              ))}
            </div>
          </section>
        )}
        <RelatedArticles conceptGroup={concept.translationGroupId} language={preferredLanguage} />
        <section className="concept-report-surface">
          <details className="text-sm">
            <summary className="cursor-pointer font-medium"><Flag size={15} aria-hidden="true" />{t.conceptDetail.report}</summary>
            <form action={reportConceptAction.bind(null, concept.id)} className="mt-3 grid gap-2">
              <textarea name="reason" placeholder={t.conceptDetail.reportPlaceholder} required />
              <button type="submit" className="secondary">
                {t.conceptDetail.submit}
              </button>
            </form>
          </details>
        </section>

        <ConceptBacklinks labels={{ title: t.conceptDetail.backlinks, showMore: t.conceptDetail.moreBacklinks, showLess: t.conceptDetail.fewerBacklinks }}>
          {sortedBacklinks.map((link) => (
            <Link key={link.key} href={link.href as never} className="underline">
              <AsyncMarkdownInline markdown={link.title} />
              <ContentLanguageFallback language={link.language} expectedLanguage={concept.language} />
            </Link>
          ))}
        </ConceptBacklinks>

        {uniqueOutgoingLinks.length > 0 && (
        <section className="concept-rail-section">
          <h2 className="mb-3 font-semibold">{t.conceptDetail.outgoingLinks}</h2>
          <div className="grid gap-2 text-sm">
            {uniqueOutgoingLinks.map((link) => {
              const title = outgoingConceptTitleBySlug.get(link.targetSlug) ?? titleFromConceptSlug(link.targetSlug);
              const resolvedLink = outgoingConceptLinkBySlug.get(link.targetSlug);

              return (
                <Link
                  key={link.id}
                  href={(link.exists ? (resolvedLink?.href ?? `/concepts/${link.targetSlug}`) : missingConceptHref(title)) as never}
                  className={link.exists ? "wiki-link" : "wiki-link missing"}
                >
                  <AsyncMarkdownInline markdown={title} />
                  {link.exists && resolvedLink && <ContentLanguageFallback language={resolvedLink.language} expectedLanguage={concept.language} />}
                </Link>
              );
            })}
          </div>
        </section>
        )}
      </aside>
    </div>
    </ForestPageLayout>
  );
}
