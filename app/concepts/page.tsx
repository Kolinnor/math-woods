import { BrowseActions, BrowseFilters } from "@/components/BrowseControls";
import { Search, Shuffle } from "lucide-react";
import { matchingSearchTextIds } from "@/lib/search-text-db";
import { conceptDomainCodes, conceptDomainWhere } from "@/lib/concept-domains";
import { ConceptKind, ConceptStatus, MathDomain, Prisma } from "@prisma/client";
import type { Metadata } from "next";
import type { Route } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { preload } from "react-dom";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ConceptBrowserViewSwitch } from "@/components/ConceptBrowserViewSwitch";
import { ConceptMap } from "@/components/ConceptMap";
import { ConceptEditedBadge, ConceptStatusBadge } from "@/components/ConceptStatusBadge";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { ContributionRequestDialog } from "@/components/ContributionRequestDialog";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { LiveSearchForm } from "@/components/LiveSearchForm";
import { createContributionRequestAction } from "@/lib/actions/contribution-request-actions";
import { getCurrentUser } from "@/lib/auth";
import {
  CONCEPT_BROWSER_VIEW_COOKIE,
  conceptBrowserViewHref,
  conceptMapDataHref,
  resolveConceptBrowserView
} from "@/lib/concept-browser-view";
import {
  MAX_CONCEPT_EXERCISES,
  parseConceptExerciseCount,
  parseConceptExerciseCountMode
} from "@/lib/concept-exercises";
import { prisma } from "@/lib/db";
import { CONCEPTS_PER_PAGE, conceptPagination, conceptPageHref } from "@/lib/concept-pagination";
import {
  parseDomainCode,
  PROBLEM_DOMAINS,
  translatedDomainLabel as translatedDomainOptionLabel,
  translatedDomainOptions
} from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import type { Dictionary } from "@/lib/i18n/types";
import { missingConcepts } from "@/lib/internal-links";
import { ACTIVE_CONTENT_LANGUAGES } from "@/lib/languages";
import { canUseAdminTools } from "@/lib/permissions";
import { combineSearchFilters } from "@/lib/search-filters";
import { rankSearchMatches, searchDatabaseVariants, searchMorphologyVariants } from "@/lib/search-ranking";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { contentLanguageViewHref, selectContentTranslationsByGroup } from "@/lib/translation-routing";
import { conceptSearchAliases, matchingConceptAliasGroups } from "@/lib/concept-alias-search";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mathematical Concepts | Math Woods",
  description: "Explore a community-curated graph of mathematical definitions, theorems, examples, and exercises."
};

type SearchValue = string | string[] | undefined;
const ACTIVE_LANGUAGE_CODES = ACTIVE_CONTENT_LANGUAGES.map((language) => language.code);
const ACTIVE_LANGUAGE_CODE_SET = new Set(ACTIVE_LANGUAGE_CODES);

function sourceTypeLabel(sourceType: "PROBLEM" | "CONCEPT" | "PLAYLIST" | "PROOF", t: Dictionary["concepts"]) {
  return t.sourceTypes[sourceType];
}

function translatedDomainLabel(domain: MathDomain | string, t: Dictionary) {
  return translatedDomainOptionLabel(domain, t.home.domainLabels);
}

type ConceptSort = "updated" | "linked";
type ProblemLinkFilter = "all" | "with" | "without";
type MissingTranslationFilter = "fr" | "en" | "";

function parseConceptSort(value: string | undefined): ConceptSort {
  return value === "linked" ? "linked" : "updated";
}

function parseProblemLinkFilter(value: string | undefined): ProblemLinkFilter {
  if (value === "with" || value === "without") return value;
  return "all";
}

function parseMissingTranslationFilter(value: string | undefined): MissingTranslationFilter {
  return value === "fr" || value === "en" ? value : "";
}

function parseLanguageFilters(value: SearchValue, preferredLanguage: string) {
  const values = (Array.isArray(value) ? value : value ? [value] : [])
    .map((item) => item.trim().toLowerCase())
    .filter((item) => ACTIVE_LANGUAGE_CODE_SET.has(item));
  const uniqueValues = [...new Set(values)];
  if (uniqueValues.length) return uniqueValues;
  return ACTIVE_LANGUAGE_CODE_SET.has(preferredLanguage) ? [preferredLanguage] : ACTIVE_LANGUAGE_CODES;
}

export default async function ConceptsPage({
  searchParams
}: {
  searchParams: Promise<{
    q?: string;
    domain?: string;
    exerciseCount?: string;
    exerciseCountMode?: string;
    kind?: string;
    language?: SearchValue;
    minExercises?: string;
    missingTranslation?: string;
    problemLinks?: string;
    sort?: string;
    status?: string;
    page?: string;
    view?: string;
    viewLanguage?: string;
  }>;
}) {
  const [t, interfaceLocale] = await Promise.all([getTranslations(), getInterfaceLocale()]);
  const preferredLanguage = await getPreferredContentLanguage();
  const params = await searchParams;
  const view = resolveConceptBrowserView(params.view, (await cookies()).get(CONCEPT_BROWSER_VIEW_COOKIE)?.value);
  const heroActions = (
    <>
      <Link href="/concepts/random" prefetch={false} className="button secondary concept-browser-action-button browse-random-desktop">
        {t.concepts.random}
      </Link>
      <BrowseActions locale={interfaceLocale}>
        <Link href="/concepts/new" className="button concept-browser-action-button">
          {t.concepts.new}
        </Link>
        <ContributionRequestDialog
          action={createContributionRequestAction.bind(null, "CONCEPT", "/concepts")}
          buttonClassName="concept-browser-action-button"
          buttonLabel={t.concepts.requestConcept}
          closeLabel={t.contributingPage.closeRequestDialog}
          title={t.concepts.requestConcept}
          description={t.concepts.requestConceptDescription}
          placeholder={t.concepts.requestConceptPlaceholder}
          submitLabel={t.contributingPage.sendRequest}
        />
      </BrowseActions>
    </>
  );
  const viewSwitch = (
    <div className="concept-browser-toolbar">
      <ConceptBrowserViewSwitch
        view={view}
        labels={{ group: t.conceptMap.viewSwitchLabel, map: t.conceptMap.viewMap, list: t.conceptMap.viewList }}
      />
      <Link className="browse-random-mobile" href="/concepts/random" prefetch={false}>
        <Shuffle size={16} aria-hidden="true" />{t.concepts.random}
      </Link>
    </div>
  );

  if (view === "map") {
    // The map loads its graph from /api/concepts/map: no list query runs for this view. The
    // browser starts downloading the most important concepts while it parses the page.
    preload(conceptMapDataHref(preferredLanguage, 1), { as: "fetch", crossOrigin: "anonymous" });
    return (
      <ForestPageLayout
        className="concepts-page-shell concepts-map-shell"
        title={t.concepts.title}
        heroImage="/art/birch-grove.jpg"
        heroAlt="Ivan Shishkin, Birch Grove"
        actions={heroActions}
        workspaceClassName="concept-browser-workspace"
      >
        {viewSwitch}
        <ConceptMap
          language={preferredLanguage}
          copy={t.conceptMap}
          domainLabels={Object.fromEntries(PROBLEM_DOMAINS.map((item) => [item.value, translatedDomainLabel(item.value, t)]))}
          kindLabels={t.concepts.kinds}
          statusLabels={t.concepts.statuses}
          listHref={conceptBrowserViewHref("list")}
        />
      </ForestPageLayout>
    );
  }

  const {
    q = "",
    domain = "",
    exerciseCount = "",
    exerciseCountMode = "",
    kind = "",
    language,
    minExercises = "",
    missingTranslation = "",
    status = "",
    sort = "",
    problemLinks = ""
  } = params;
  const query = q.trim();
  const morphologyVariants = searchMorphologyVariants(query, preferredLanguage);
  const databaseSearchVariants = searchDatabaseVariants(query, morphologyVariants);
  const requestedLanguageValues = parseLanguageFilters(language, preferredLanguage);
  const missingTranslationValue = parseMissingTranslationFilter(missingTranslation);
  const sourceLanguageValues = missingTranslationValue
    ? requestedLanguageValues.filter((languageCode) => languageCode !== missingTranslationValue)
    : requestedLanguageValues;
  const languageValues = sourceLanguageValues.length
    ? sourceLanguageValues
    : ACTIVE_LANGUAGE_CODES.filter((languageCode) => languageCode !== missingTranslationValue);
  const sortValue = parseConceptSort(sort);
  const exerciseCountValue = parseConceptExerciseCount(exerciseCount || minExercises);
  const exerciseCountModeValue = parseConceptExerciseCountMode(exerciseCountMode);
  const user = await getCurrentUser();
  const canFilterByProblemLinks = Boolean(user && canUseAdminTools(user));
  const problemLinkFilter = canFilterByProblemLinks ? parseProblemLinkFilter(problemLinks) : "all";
  const domainValue = domain ? parseDomainCode(domain) : undefined;
  const domainWhere: Prisma.ConceptWhereInput = domainValue ? conceptDomainWhere(domainValue) : {};
  const statusValue = Object.values(ConceptStatus).includes(status as ConceptStatus)
    ? (status as ConceptStatus)
    : undefined;
  const kindValue = Object.values(ConceptKind).includes(kind as ConceptKind)
    ? (kind as ConceptKind)
    : undefined;
  const translatedGroupIds = missingTranslationValue
    ? (
        await prisma.concept.findMany({
          where: {
            language: missingTranslationValue,
            status: { not: ConceptStatus.MISSING }
          },
          distinct: ["translationGroupId"],
          select: { translationGroupId: true }
        })
      ).map((concept) => concept.translationGroupId)
    : [];
  const linkedConceptSlugs =
    problemLinkFilter === "all"
      ? []
      : (
          await prisma.internalLink.findMany({
            where: {
              sourceType: "PROBLEM",
              targetType: "CONCEPT",
              exists: true
            },
            distinct: ["targetSlug"],
            select: { targetSlug: true }
          })
        ).map((link) => link.targetSlug);
  const exerciseCountFilterActive = exerciseCountValue !== null && !(
    exerciseCountModeValue === "at-least" && exerciseCountValue === 0
  );
  const exerciseCountBoundaryConceptIds = !exerciseCountFilterActive || exerciseCountValue === null
    ? []
    : (
        await prisma.conceptExercise.groupBy({
          by: ["conceptId"],
          having: {
            conceptId: {
              _count: exerciseCountModeValue === "at-most"
                ? { gt: exerciseCountValue }
                : { gte: exerciseCountValue }
            }
          }
        })
      ).map((group) => group.conceptId);
  const [aliasGroups, normalizedIds] = await Promise.all([
    matchingConceptAliasGroups(query ? databaseSearchVariants : []),
    matchingSearchTextIds("concept", query ? databaseSearchVariants : [])
  ]);
  const where: Prisma.ConceptWhereInput = combineSearchFilters<Prisma.ConceptWhereInput>([
    { language: { in: languageValues } },
    query
      ? {
          OR: [{ id: { in: normalizedIds } }, { translationGroupId: { in: [...aliasGroups.keys()] } }, ...databaseSearchVariants.flatMap((variant) => [
            { title: { contains: variant, mode: "insensitive" as const } },
            { bodyMarkdown: { contains: variant, mode: "insensitive" as const } },
            { aliases: { some: { alias: { contains: variant, mode: "insensitive" as const } } } }
          ])]
        }
      : null,
    domainValue ? domainWhere : null,
    kindValue ? { kind: kindValue } : null,
    statusValue ? { status: statusValue } : null,
    missingTranslationValue
      ? {
          status: { not: ConceptStatus.MISSING },
          translationGroupId: { notIn: translatedGroupIds }
        }
      : null,
    !exerciseCountFilterActive
      ? null
      : exerciseCountModeValue === "at-most"
        ? { id: { notIn: exerciseCountBoundaryConceptIds } }
        : { id: { in: exerciseCountBoundaryConceptIds } },
    problemLinkFilter === "with"
      ? { slug: { in: linkedConceptSlugs } }
      : problemLinkFilter === "without"
        ? { slug: { notIn: linkedConceptSlugs } }
        : null
  ]);

  const conceptCandidateRows = await prisma.concept.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    // Rank and group all matches before paging, without loading rendered bodies.
    select: {
      id: true, slug: true, title: true, language: true, updatedAt: true,
      domainCode: true, domainCodes: true, status: true, kind: true, needsReviewAfterEdit: true,
      translationGroupId: true, translatedFromConceptId: true,
      bodyMarkdown: Boolean(query),
      aliases: { select: { alias: true } },
      _count: { select: { practiceExercises: true } }
    }
  });
  const conceptCandidates = selectContentTranslationsByGroup(
    conceptCandidateRows.map((concept) => ({
      ...concept,
      isSource: concept.translatedFromConceptId === null
    })),
    preferredLanguage
  );
  const candidateSlugs = conceptCandidates.map((concept) => concept.slug);

  const [incomingLinkGroups, missing, featuredConcepts] = await Promise.all([
    candidateSlugs.length
      ? prisma.internalLink.groupBy({
          by: ["targetSlug"],
          where: { exists: true, targetSlug: { in: candidateSlugs } },
          _count: { targetSlug: true }
        })
      : Promise.resolve([]),
    missingConcepts({ languages: languageValues, limit: 30 }),
    prisma.concept.findMany({
      where: {
        language: { in: languageValues },
        canAppearInConceptBrowser: true
      },
      orderBy: { updatedAt: "desc" },
      take: 8,
      select: {
        id: true,
        slug: true,
        title: true,
        language: true,
        domain: true,
        domainCode: true, domainCodes: true,
        status: true,
        translationGroupId: true,
        translatedFromConceptId: true,
        needsReviewAfterEdit: true
      }
    }).then((concepts) => selectContentTranslationsByGroup(
      concepts.map((concept) => ({
        ...concept,
        isSource: concept.translatedFromConceptId === null
      })),
      preferredLanguage
    ))
  ]);
  const incomingLinkCountBySlug = new Map(
    incomingLinkGroups.map((item) => [item.targetSlug, item._count.targetSlug])
  );
  const sortedConcepts =
    sortValue === "linked"
      ? [...conceptCandidates]
          .sort((left, right) => {
            const rightCount = incomingLinkCountBySlug.get(right.slug) ?? 0;
            const leftCount = incomingLinkCountBySlug.get(left.slug) ?? 0;
            if (rightCount !== leftCount) return rightCount - leftCount;
            return right.updatedAt.getTime() - left.updatedAt.getTime() || right.id - left.id;
          })
      : conceptCandidates;
  const conceptOrder = new Map(sortedConcepts.map((concept, index) => [concept.id, index]));
  const matchingConcepts = query
    ? rankSearchMatches(
        sortedConcepts.map((concept) => ({
          item: concept,
          title: concept.title,
          slug: concept.slug,
          aliases: conceptSearchAliases(concept, aliasGroups),
          language: concept.language,
          searchText: [concept.bodyMarkdown]
        })),
        query,
        preferredLanguage,
        morphologyVariants,
        (left, right) => (conceptOrder.get(left.item.id) ?? 0) - (conceptOrder.get(right.item.id) ?? 0)
      ).map(({ item }) => item)
    : sortedConcepts;
  const pagination = conceptPagination(params.page, matchingConcepts.length);
  const concepts = matchingConcepts.slice(pagination.skip, pagination.skip + CONCEPTS_PER_PAGE);
  const paginationLinks = pagination.totalPages > 1 && (
    <nav className="pagination" aria-label={t.concepts.paginationLabel}>
      {pagination.page > 1 ? <Link prefetch={false} href={conceptPageHref(params, pagination.page - 1) as Route} aria-label={t.concepts.previousPage}>←</Link> : <span aria-disabled="true">←</span>}
      <span className="pagination-status">{t.concepts.pageStatus(pagination.page, pagination.totalPages)}</span>
      {pagination.page < pagination.totalPages ? <Link prefetch={false} href={conceptPageHref(params, pagination.page + 1) as Route} aria-label={t.concepts.nextPage}>→</Link> : <span aria-disabled="true">→</span>}
    </nav>
  );

  return (
    <ForestPageLayout
      className="concepts-page-shell"
      title={t.concepts.title}
      heroImage="/art/birch-grove.jpg"
      heroAlt="Ivan Shishkin, Birch Grove"
      actions={heroActions}
      workspaceClassName="concept-browser-workspace"
    >
      {viewSwitch}
      <div className="concept-browser-layout">
        <aside className="concept-filter-panel">
          <LiveSearchForm className="concept-filter-form" persistKey="concepts">
            <label className="concept-filter-search">
              <span>{t.common.search}</span>
              <Search size={17} aria-hidden="true" />
              <input type="search" name="q" defaultValue={query} aria-label={t.concepts.searchPlaceholder} placeholder={interfaceLocale === "fr" ? "Mot-clé ou alias…" : "Keyword or alias…"} />
            </label>
            <BrowseFilters locale={interfaceLocale} active={[
              domainValue && translatedDomainLabel(domainValue, t),
              problemLinkFilter !== "all" && (problemLinkFilter === "with" ? t.concepts.withLinkedProblems : t.concepts.withoutLinkedProblems),
              kindValue && t.concepts.kinds[kindValue],
              statusValue && t.concepts.statuses[statusValue],
              languageValues.join() !== preferredLanguage && languageValues.join(", ").toUpperCase(),
              missingTranslationValue && (missingTranslationValue === "fr" ? t.concepts.missingFrenchTranslation : t.concepts.missingEnglishTranslation),
              exerciseCountFilterActive && `${t.concepts.exerciseCountLabel} ${exerciseCountModeValue === "at-most" ? "≤" : "≥"} ${exerciseCountValue}`,
              sortValue === "linked" && t.concepts.sortMostLinked
            ]}>
              <div className="concept-filter-section">
                <select name="domain" defaultValue={domainValue ?? ""} aria-label={t.concepts.anyDomain}>
                  <option value="">{t.concepts.anyDomain}</option>
                  {translatedDomainOptions(PROBLEM_DOMAINS, t.home.domainLabels).flatMap((item) => [
                    <option key={item.value} value={item.value}>{item.label}</option>,
                    ...(item.children ?? []).map((subdomain) => (
                      <option key={subdomain.value} value={subdomain.value}>
                        {"  - "}{subdomain.label}
                      </option>
                    ))
                  ])}
                </select>
                <select name="kind" defaultValue={kindValue ?? ""} aria-label={t.concepts.kind}>
                  <option value="">{t.concepts.anyKind}</option>
                  <option value="DEFINITION">{t.concepts.kinds.DEFINITION}</option>
                  <option value="THEOREM">{t.concepts.kinds.THEOREM}</option>
                  <option value="INTUITIVE_NOTION">{t.concepts.kinds.INTUITIVE_NOTION}</option>
                  <option value="NOTATION">{t.concepts.kinds.NOTATION}</option>
                </select>
                <select name="status" defaultValue={statusValue ?? ""}>
                  <option value="">{t.concepts.anyStatus}</option>
                  <option value="STUB">{t.concepts.statuses.STUB}</option>
                  <option value="USABLE">{t.concepts.statuses.USABLE}</option>
                  <option value="REVIEWED">{t.concepts.statuses.REVIEWED}</option>
                  <option value="EXCELLENT">{t.concepts.statuses.EXCELLENT}</option>
                  <option value="CONTROVERSIAL">{t.concepts.statuses.CONTROVERSIAL}</option>
                </select>
                {canFilterByProblemLinks && (
                  <select name="problemLinks" defaultValue={problemLinkFilter} aria-label={t.concepts.problemLinksFilter}>
                    <option value="all">{t.concepts.allProblemLinks}</option>
                    <option value="with">{t.concepts.withLinkedProblems}</option>
                    <option value="without">{t.concepts.withoutLinkedProblems}</option>
                  </select>
                )}
              </div>
              <div className="concept-filter-section">
                <select
                  name="missingTranslation"
                  defaultValue={missingTranslationValue}
                  aria-label={t.concepts.missingTranslationFilter}
                >
                  <option value="">{t.concepts.anyTranslationCoverage}</option>
                  <option value="fr">{t.concepts.missingFrenchTranslation}</option>
                  <option value="en">{t.concepts.missingEnglishTranslation}</option>
                </select>
                <fieldset className="problem-language-filter concept-language-filter">
                  <legend>{t.concepts.languages}</legend>
                  {ACTIVE_CONTENT_LANGUAGES.map((languageOption) => (
                    <label key={languageOption.code}>
                      <input
                        name="language"
                        type="checkbox"
                        value={languageOption.code}
                        defaultChecked={languageValues.includes(languageOption.code)}
                      />
                      <span>{languageOption.code.toUpperCase()}</span>
                    </label>
                  ))}
                </fieldset>
              </div>
              <div className="concept-filter-section">
                <span className="concept-filter-section-title">{t.concepts.exerciseCountLabel}</span>
                <div className="concept-exercise-count-filter">
                  <div className="concept-exercise-count-controls">
                    <select aria-label={t.concepts.exerciseCountModeAriaLabel} defaultValue={exerciseCountModeValue} name="exerciseCountMode">
                      <option value="at-least">{t.concepts.exerciseCountAtLeast}</option>
                      <option value="at-most">{t.concepts.exerciseCountAtMost}</option>
                    </select>
                    <input aria-label={t.concepts.exerciseCountAriaLabel} defaultValue={exerciseCountValue ?? 0} max={MAX_CONCEPT_EXERCISES} min={0} name="exerciseCount" type="number" />
                  </div>
                </div>
              </div>
              <div className="concept-filter-section">
                <select name="sort" defaultValue={sortValue === "linked" ? "linked" : ""} aria-label={t.concepts.sortAriaLabel}>
                  <option value="">{t.concepts.sortUpdated}</option>
                  <option value="linked">{t.concepts.sortMostLinked}</option>
                </select>
              </div>
              <button type="submit">{t.common.search}</button>
            </BrowseFilters>
          </LiveSearchForm>
        </aside>

        <section id="concept-results" className="concept-ledger scroll-mt-24" aria-label={t.concepts.title}>
          <header className="concept-ledger-header">
            <p className="result-summary" role="status">{t.concepts.resultsRange(pagination.from, pagination.to, matchingConcepts.length)}</p>
          </header>
          {paginationLinks}
          <div className="concept-ledger-list">
            {concepts.map((concept) => (
              <Link
                key={concept.id}
                href={contentLanguageViewHref("/concepts", concept.slug, concept.language) as Route}
                className={`concept-ledger-row concept-ledger-status-${concept.status.toLowerCase()}`}
              >
                <div className="concept-ledger-main">
                  <div className="concept-ledger-title-row">
                    <h2><AsyncMarkdownInline markdown={concept.title} /><ContentLanguageFallback language={concept.language} expectedLanguage={preferredLanguage} /></h2>
                    <ConceptStatusBadge
                      status={concept.status}
                      label={t.concepts.statuses[concept.status] ?? concept.status.toLowerCase()}
                    />
                    {concept.needsReviewAfterEdit && (
                      <ConceptEditedBadge label={t.conceptDetail.editedSinceReview} />
                    )}
                  </div>
                  <p className="concept-ledger-meta">
                    <span>{t.concepts.kinds[concept.kind]}</span>
                    <span>{conceptDomainCodes(concept).map(code => translatedDomainLabel(code, t)).join(" · ")}</span>
                    <span>{t.concepts.incomingLinks(incomingLinkCountBySlug.get(concept.slug) ?? 0)}</span>
                    <span>{t.concepts.exerciseCountLabel}: {concept._count.practiceExercises}</span>
                  </p>
                  {concept.aliases.length > 0 && (
                    <p className="concept-ledger-aliases"><AsyncMarkdownInline markdown={concept.aliases.map((alias) => alias.alias).join(", ")} /></p>
                  )}
                </div>
                <span className="concept-ledger-updated">{t.common.updated} {concept.updatedAt.toLocaleDateString(interfaceLocale)}</span>
              </Link>
            ))}
            {concepts.length === 0 && <p className="empty-state">{t.concepts.noMatches}</p>}
          </div>
          {paginationLinks}
        </section>

        <aside className="concept-discovery-panel">
          {featuredConcepts.length > 0 && (
            <section className="concept-discovery-section">
              <h2>{t.concepts.featuredConcepts}</h2>
              <p>{t.concepts.featuredConceptsDescription}</p>
              <div className="concept-discovery-links">
                {featuredConcepts.map((concept) => (
                  <Link
                    key={concept.id}
                    href={contentLanguageViewHref("/concepts", concept.slug, concept.language) as Route}
                    className="featured-concept-link"
                  >
                    <strong><AsyncMarkdownInline markdown={concept.title} /><ContentLanguageFallback language={concept.language} expectedLanguage={preferredLanguage} /></strong>
                    <span>{conceptDomainCodes(concept).map(code => translatedDomainLabel(code, t)).join(" · ")} / {t.concepts.statuses[concept.status] ?? concept.status.toLowerCase()}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
          <section className="concept-discovery-section">
            <h2>{t.concepts.missingConcepts}</h2>
            <p>{t.concepts.missingConceptsDescription}</p>
            <div className="concept-discovery-links">
              {missing.map((item) => {
                const hiddenSourceCount = Math.max(0, item.count - item.sources.length);
                return (
                  <div key={item.slug} className="missing-concept-card">
                    <Link href={`/concepts/new?title=${encodeURIComponent(item.title)}`} className="missing-concept-main">
                      <span className="wiki-link missing"><AsyncMarkdownInline markdown={item.title} /></span>
                      <span className="muted text-sm">{item.count}</span>
                    </Link>
                    {item.sources.length > 0 && (
                      <details className="missing-concept-sources">
                        <summary>{t.concepts.citedIn(item.count)}</summary>
                        <div>
                          {item.sources.map((source) => (
                            <Link key={`${source.sourceType}-${source.href}`} href={source.href as Route}>
                              <span>{sourceTypeLabel(source.sourceType, t.concepts)}</span>
                              <strong><AsyncMarkdownInline markdown={source.title} /></strong>
                              {source.label && <small>as "{source.label}"</small>}
                            </Link>
                          ))}
                          {hiddenSourceCount > 0 && <p className="muted text-xs">{t.concepts.moreCitations(hiddenSourceCount)}</p>}
                        </div>
                      </details>
                    )}
                  </div>
                );
              })}
              {missing.length === 0 && <p className="muted text-sm">{t.concepts.noMissingConcepts}</p>}
            </div>
          </section>
        </aside>
      </div>
    </ForestPageLayout>
  );
}
