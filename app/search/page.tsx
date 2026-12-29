import { matchingSearchTextIds } from "@/lib/search-text-db";
import { conceptDomainCodes } from "@/lib/concept-domains";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import Link from "next/link";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { LiveSearchForm } from "@/components/LiveSearchForm";
import { QuoteAuthor } from "@/components/quotes/QuoteFace";
import { canUseModerationTools } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { translatedDomainLabel } from "@/lib/domains";
import { articleLink, articleUrl, canAccessArticles, publicArticle } from "@/lib/articles";
import { getTranslations } from "@/lib/i18n/server";
import { ACTIVE_CONTENT_LANGUAGES } from "@/lib/languages";
import { problemLinkClass } from "@/lib/problem-link";
import { matchingProblemReferences } from "@/lib/problem-reference-search";
import { matchingConceptReferences } from "@/lib/concept-reference-search";
import { visibleProblemWhere } from "@/lib/problem-visibility";
import { rankSearchMatches, searchDatabaseVariants, searchMorphologyVariants } from "@/lib/search-ranking";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { selectContentTranslationsByGroup } from "@/lib/translation-routing";
import { conceptSearchAliases, matchingConceptAliasGroups } from "@/lib/concept-alias-search";

export const dynamic = "force-dynamic";

async function searchQuotes(query: string, language: string, databaseSearchVariants: readonly string[]) {
  try {
    const quotes = await prisma.quote.findMany({
      where: {
        archivedAt: null,
        language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) },
        OR: [{ id: { in: await matchingSearchTextIds("quote", databaseSearchVariants) } }, ...databaseSearchVariants.flatMap((variant) => [
          { text: { contains: variant, mode: "insensitive" as const } },
          { attributedTo: { contains: variant, mode: "insensitive" as const } },
          { provenance: { contains: variant, mode: "insensitive" as const } }
        ])]
      },
      include: { mathematician: { select: { status: true, slug: true } } },
      take: 100
    });
    return selectContentTranslationsByGroup(quotes, language);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2021") {
      return [];
    }
    throw error;
  }
}

export default async function SearchPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const query = (await searchParams).q?.trim() ?? "";
  const user = await getCurrentUser();
  const t = await getTranslations();
  const preferredLanguage = await getPreferredContentLanguage();
  const morphologyVariants = searchMorphologyVariants(query, preferredLanguage);
  const databaseSearchVariants = searchDatabaseVariants(query, morphologyVariants);
  const [referenceMatches, conceptReferenceMatches] = await Promise.all([
    matchingProblemReferences(prisma, query, user),
    matchingConceptReferences(prisma, query)
  ]);
  const conceptReferenceLabelById = new Map(conceptReferenceMatches.map(row => [row.id, row.label]));
  const referenceLabelById = new Map(referenceMatches.map(row => [row.id, row.label]));
  const referenceLabelByGroup = new Map(referenceMatches.map(row => [row.translationGroupId, row.label]));
  const aliasGroups = await matchingConceptAliasGroups(query ? databaseSearchVariants : []);
  const [conceptIds, problemIds] = await Promise.all([
    matchingSearchTextIds("concept", query ? databaseSearchVariants : []),
    matchingSearchTextIds("problem", query ? databaseSearchVariants : [])
  ]);
  const [conceptRows, problemRows, explorationRows, quotes] = query
    ? await Promise.all([
        prisma.concept.findMany({
          where: {
            language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) },
            OR: [{ id: { in: conceptIds } }, ...databaseSearchVariants.flatMap((variant) => [
              { title: { contains: variant, mode: "insensitive" as const } },
              { bodyMarkdown: { contains: variant, mode: "insensitive" as const } },
              { aliases: { some: { alias: { contains: variant, mode: "insensitive" as const } } } }
            ]), { id: { in: conceptReferenceMatches.map(row => row.id) } },
            { translationGroupId: { in: [...aliasGroups.keys()] } }]
          },
          include: { aliases: true },
          take: 100
        }),
        prisma.problem.findMany({
          where: {
            status: "PUBLISHED",
            listed: true,
            language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) },
            ...visibleProblemWhere(user),
            OR: [
              { id: { in: problemIds } },
              ...databaseSearchVariants.flatMap((variant) => [
                { title: { contains: variant, mode: "insensitive" as const } },
                { bodyMarkdown: { contains: variant, mode: "insensitive" as const } }
              ]),
              { id: { in: referenceMatches.map(row => row.id) } }
            ]
          },
          take: 100
        }),
        canAccessArticles(user) ? prisma.explorationArticle.findMany({
          where: {
            ...publicArticle,
            OR: databaseSearchVariants.flatMap(variant => [
              { title: { contains: variant, mode: "insensitive" as const } },
              { summary: { contains: variant, mode: "insensitive" as const } },
              { bodyMarkdown: { contains: variant, mode: "insensitive" as const } }
            ])
          },
          select: { ...articleLink, summary: true, bodyMarkdown: true },
          take: 100
        }) : [],
        searchQuotes(query, preferredLanguage, databaseSearchVariants)
      ])
    : [[], [], [], []];
  const selectedConcepts = selectContentTranslationsByGroup(
    conceptRows.map((concept) => ({
      ...concept,
      isSource: concept.translatedFromConceptId === null
    })),
    preferredLanguage
  );
  const selectedProblems = selectContentTranslationsByGroup(
    problemRows.map((problem) => ({
      ...problem,
      isSource: problem.translatedFromProblemId === null
    })),
    preferredLanguage
  );
  const selectedExplorations = selectContentTranslationsByGroup(explorationRows, preferredLanguage);
  const concepts = query
    ? rankSearchMatches(
        selectedConcepts.map((concept) => ({
          item: concept,
          title: concept.title,
          slug: concept.slug,
          aliases: conceptSearchAliases(concept, aliasGroups),
          language: concept.language,
          searchText: [concept.bodyMarkdown, conceptReferenceLabelById.get(concept.id)]
        })),
        query,
        preferredLanguage,
        morphologyVariants
      ).slice(0, 20).map(({ item }) => item)
    : selectedConcepts;
  const problems = query
    ? rankSearchMatches(
        selectedProblems.map((problem) => ({
          item: problem,
          title: problem.title,
          slug: problem.slug,
          language: problem.language,
          searchText: [problem.bodyMarkdown, referenceLabelById.get(problem.id)]
        })),
        query,
        preferredLanguage,
        morphologyVariants
      ).slice(0, 20).map(({ item }) => item)
    : selectedProblems;
  const explorations = query
    ? rankSearchMatches(
        selectedExplorations.map((exploration) => ({
          item: exploration,
          title: exploration.title,
          slug: exploration.slug,
          language: exploration.language,
          searchText: [exploration.summary, exploration.bodyMarkdown]
        })),
        query,
        preferredLanguage,
        morphologyVariants
      ).slice(0, 20).map(({ item }) => item)
    : selectedExplorations;
  const rankedQuotes = query
    ? rankSearchMatches(
        quotes.map((quote) => ({
          item: quote,
          title: quote.text,
          slug: quote.slug,
          language: quote.language,
          searchText: [quote.attributedTo ?? "", quote.provenance ?? ""]
        })),
        query,
        preferredLanguage,
        morphologyVariants
      ).slice(0, 20).map(({ item }) => item)
    : quotes;
  const solvedAttempts = user
    ? await prisma.problemAttempt.findMany({
        where: {
          userId: user.id,
          status: "SOLVED",
          problem: { translationGroupId: { in: problems.map((problem) => problem.translationGroupId) } }
        },
        select: { problem: { select: { translationGroupId: true } } }
      })
    : [];
  const solvedGroupIds = new Set(solvedAttempts.map((attempt) => attempt.problem.translationGroupId));
  const solvedIds = new Set(
    problems.filter((problem) => solvedGroupIds.has(problem.translationGroupId)).map((problem) => problem.id)
  );

  const total = concepts.length + problems.length + explorations.length + rankedQuotes.length;

  const categories = [
    { id: "concepts", label: t.searchPage.concepts, count: concepts.length },
    { id: "problems", label: t.searchPage.problems, count: problems.length },
    { id: "explorations", label: t.searchPage.explorations, count: explorations.length },
    { id: "quotes", label: t.searchPage.quotes, count: rankedQuotes.length }
  ].filter(({ count }) => count > 0);

  return (
    <ForestPageLayout
      title={t.searchPage.title}
      eyebrow={t.searchPage.eyebrow}
      heroImage="/art/brook-in-the-forest.jpg"
      heroAlt="Ivan Shishkin, Brook in the Forest"
      description={t.searchPage.description}
      meta={query ? null : <p>{t.searchPage.enterTerm}</p>}
    >
      <div className="mb-6">
        <LiveSearchForm className="mt-4 flex gap-2">
          <input name="q" type="search" aria-label={t.common.search} defaultValue={query} placeholder={t.searchPage.placeholder} autoFocus />
          <button type="submit">{t.common.search}</button>
        </LiveSearchForm>
        {query && (
          <p className="muted mt-3 text-sm" role="status" aria-live="polite">
            {t.searchPage.resultsFor(total, preferredLanguage, query)}
          </p>
        )}
      </div>

      {categories.length > 1 && <nav className="search-jumps" aria-label={t.searchPage.title}>
        {categories.map(({ id, label, count }) => <a key={id} href={`#results-${id}`}>{label} · {count}</a>)}
      </nav>}
      <div className="search-groups grid gap-7">
        {concepts.length > 0 && <section id="results-concepts">
          <h2 className="mb-3 font-semibold">{t.searchPage.concepts}</h2>
          <div className="grid gap-3">
            {concepts.map((concept) => (
              <Link key={concept.id} href={`/concepts/${concept.slug}`} className="panel block p-4">
                <div className="font-medium"><AsyncMarkdownInline markdown={concept.title} /><ContentLanguageFallback language={concept.language} expectedLanguage={preferredLanguage} /></div>
                <div className="muted mt-1 text-xs">
                  {conceptDomainCodes(concept).map(code => translatedDomainLabel(code, t.home.domainLabels)).join(" · ")} / {t.concepts.statuses[concept.status]}
                </div>
                {concept.aliases.length > 0 && (
                  <div className="muted mt-1 text-xs"><AsyncMarkdownInline markdown={concept.aliases.map((alias) => alias.alias).join(", ")} /></div>
                )}
              </Link>
            ))}
          </div>
        </section>}

        {problems.length > 0 && <section id="results-problems">
          <h2 className="mb-3 font-semibold">{t.searchPage.problems}</h2>
          <div className="grid gap-3">
            {problems.map((problem) => (
              <Link
                key={problem.id}
                href={`/problems/${problem.slug}`}
                className={problemLinkClass("panel block p-4", solvedIds.has(problem.id))}
              >
                <div className="font-medium">
                  <AsyncMarkdownInline markdown={problem.title} />
                  <ContentLanguageFallback language={problem.language} expectedLanguage={preferredLanguage} />
                </div>
                <div className="muted mt-1 text-xs">{translatedDomainLabel(problem.domain, t.home.domainLabels)}</div>
                {referenceLabelByGroup.has(problem.translationGroupId) && (
                  <p className="muted mt-1 text-xs break-words">
                    {t.problems.matchingReference}: {referenceLabelByGroup.get(problem.translationGroupId)}
                  </p>
                )}
              </Link>
            ))}
          </div>
        </section>}

        {explorations.length > 0 && <section id="results-explorations">
          <h2 className="mb-3 font-semibold">{t.searchPage.explorations}</h2>
          <div className="grid gap-3">
            {explorations.map((exploration) => (
              <Link key={exploration.id} href={articleUrl(exploration) as never} className="panel block p-4">
                <div className="font-medium"><AsyncMarkdownInline markdown={exploration.title} /><ContentLanguageFallback language={exploration.language} expectedLanguage={preferredLanguage} /></div>
              </Link>
            ))}
          </div>
        </section>}

        {rankedQuotes.length > 0 && <section id="results-quotes">
          <h2 className="mb-3 font-semibold">{t.searchPage.quotes}</h2>
          <div className="grid gap-3">
            {rankedQuotes.map((quote) => (
              <div key={quote.id} className="panel block p-4">
                <div className="font-medium">"{quote.text}"<ContentLanguageFallback language={quote.language} expectedLanguage={preferredLanguage} /></div>
                <div className="muted mt-1 text-xs">
                  <QuoteAuthor quote={quote} locale={preferredLanguage}
                    authorSlug={user && canUseModerationTools(user) && quote.mathematician?.status === "PUBLISHED" ? quote.mathematician.slug : undefined} />
                </div>
              </div>
            ))}
          </div>
        </section>}
      </div>

      {query && total === 0 && (
        <p className="muted panel mt-6 p-5">
          {t.searchPage.noResults}
        </p>
      )}
    </ForestPageLayout>
  );
}
