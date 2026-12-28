import { matchingSearchTextIds } from "@/lib/search-text-db";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { Prisma } from "@prisma/client";
import Link from "next/link";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { LiveSearchForm } from "@/components/LiveSearchForm";
import { UserName } from "@/components/UserName";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "@/lib/i18n/server";
import { ACTIVE_CONTENT_LANGUAGES, contentLanguageLabel } from "@/lib/languages";
import { canUseModerationTools } from "@/lib/permissions";
import { QuoteFace } from "@/components/quotes/QuoteFace";
import { quoteSearch } from "@/lib/quote-search";
import { canViewProblem } from "@/lib/problem-visibility";
import { visibleProblemWhere } from "@/lib/problem-visibility";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { rankSearchMatches, searchMorphologyVariants } from "@/lib/search-ranking";
import { selectContentTranslationsByGroup } from "@/lib/translation-routing";
import {
  resolveConceptLinksForLanguage,
  resolveConceptTitlesForLanguage,
  resolveProblemLinksForLanguage
} from "@/lib/translated-markdown";

export const dynamic = "force-dynamic";

async function findQuotes(where: Prisma.QuoteWhereInput, user: Awaited<ReturnType<typeof getCurrentUser>>) {
  try {
    const quotes = await prisma.quote.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 60,
      include: {
        contributor: true,
        relatedProblems: { where: { problem: { status: "PUBLISHED", listed: true } }, include: { problem: true }, take: 4 },
        relatedConcepts: { where: { concept: { canAppearInConceptBrowser: true } }, include: { concept: true }, take: 4 },
        _count: { select: { relatedProblems: true, relatedConcepts: true } }
      }
    });
    return {
      quotes: quotes.map((quote) => ({
        ...quote,
        relatedProblems: quote.relatedProblems.filter(({ problem }) => canViewProblem(user, problem))
      })),
      unavailable: false
    };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2021") {
      return { quotes: [], unavailable: true };
    }
    throw error;
  }
}

export default async function QuotesPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await getCurrentUser();
  const t = await getTranslations();
  const labels = t.quotesPage;
  const preferredLanguage = await getPreferredContentLanguage();
  const canContribute = Boolean(user && canUseModerationTools(user));
  const { q = "" } = await searchParams;
  const query = q.trim();
  const normalizedIds = query ? await matchingSearchTextIds("quote", [query]) : [];
  const where: Prisma.QuoteWhereInput = {
    archivedAt: null, language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) },
    ...(query ? quoteSearch(query, normalizedIds) : {})
  };

  const { quotes: quoteRows, unavailable } = await findQuotes(where, user);
  const selectedQuotes = selectContentTranslationsByGroup(quoteRows, preferredLanguage);
  const quotes = query
    ? rankSearchMatches(
        selectedQuotes.map((quote) => ({
          item: quote,
          title: quote.text,
          slug: quote.slug,
          language: quote.language,
          searchText: [quote.attributedTo, quote.provenance, quote.provenanceDetails]
        })),
        query,
        preferredLanguage,
        searchMorphologyVariants(query, preferredLanguage),
        (left, right) => right.item.createdAt.getTime() - left.item.createdAt.getTime()
      ).map(({ item }) => item)
    : selectedQuotes;
  const relatedProblemSlugs = quotes.flatMap((quote) => quote.relatedProblems.map(({ problem }) => problem.slug));
  const relatedConceptSlugs = quotes.flatMap((quote) => quote.relatedConcepts.map(({ concept }) => concept.slug));
  const [problemLinkBySlug, conceptLinkBySlug, conceptTitleBySlug] = await Promise.all([
    resolveProblemLinksForLanguage(relatedProblemSlugs, preferredLanguage, {
      status: "PUBLISHED",
      listed: true,
      ...visibleProblemWhere(user)
    }),
    resolveConceptLinksForLanguage(relatedConceptSlugs, preferredLanguage),
    resolveConceptTitlesForLanguage(relatedConceptSlugs, preferredLanguage)
  ]);

  return (
    <ForestPageLayout
      title={labels.title}
      eyebrow={labels.eyebrow}
      heroImage="/art/pine-forest.jpg"
      heroAlt="Ivan Shishkin, Pine Forest"
      description={labels.description}
      meta={
        <>
          <p>{labels.shown(quotes.length)}</p>
          <p>{contentLanguageLabel(preferredLanguage)}</p>
        </>
      }
      actions={canContribute && <div className="mw-quote-tools">
        <Link className="button secondary" href="/library/quotes">{t.nav.library}</Link>
        <Link className="button" href="/library/quotes/new">{labels.addQuote}</Link>
      </div>}
    >
      <LiveSearchForm className="quote-search mb-6">
        <label className="grid gap-2">
          <span className="text-sm font-medium">{labels.searchQuotes}</span>
          <input name="q" defaultValue={query} placeholder={labels.searchPlaceholder} />
        </label>
        <button type="submit">{labels.search}</button>
      </LiveSearchForm>

      {unavailable && (
        <p className="quality-banner quality-needs-work mb-4">
          {labels.missingTable}
        </p>
      )}

      <div className="quote-list">
        {quotes.map((quote) => (
          <article key={quote.id} className="quote-card">
            <QuoteFace locale={preferredLanguage === "fr" ? "fr" : "en"} quote={quote} slug={quote.slug} />
            <div className="quote-meta-row">
              <ContentLanguageFallback language={quote.language} expectedLanguage={preferredLanguage} />
              <span>{labels.addedBy} {quote.contributor ? <UserName user={quote.contributor} /> : labels.formerUser}</span>
            </div>
            <details className="quote-provenance">
              <summary>
                <span>{labels.provenance}</span>
                <strong>{quote.provenance}</strong>
              </summary>
              <p>{quote.provenanceDetails || labels.noDetails}</p>
            </details>
            <div className="quote-related">
              {quote.relatedProblems.map(({ problem }) => (
                <Link key={problem.id} href={(problemLinkBySlug.get(problem.slug)?.href ?? `/problems/${problem.slug}`) as never}>
                  <AsyncMarkdownInline markdown={problemLinkBySlug.get(problem.slug)?.title ?? problem.title} />
                  <ContentLanguageFallback language={problemLinkBySlug.get(problem.slug)?.language ?? problem.language} expectedLanguage={preferredLanguage} />
                </Link>
              ))}
              {quote.relatedConcepts.map(({ concept }) => (
                <Link key={concept.id} href={(conceptLinkBySlug.get(concept.slug)?.href ?? `/concepts/${concept.slug}`) as never}>
                  <AsyncMarkdownInline markdown={conceptTitleBySlug.get(concept.slug) ?? concept.title} />
                  <ContentLanguageFallback language={conceptLinkBySlug.get(concept.slug)?.language ?? concept.language} expectedLanguage={preferredLanguage} />
                </Link>
              ))}
              {quote._count.relatedProblems + quote._count.relatedConcepts === 0 && (
                <span className="muted">{labels.noRelatedPages}</span>
              )}
            </div>
          </article>
        ))}
        {quotes.length === 0 && <p className="empty-state">{labels.noMatches}</p>}
      </div>
    </ForestPageLayout>
  );
}
