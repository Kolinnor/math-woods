import type { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { LiveSearchForm } from "@/components/LiveSearchForm";
import { QuoteList, quoteListInclude } from "@/components/quotes/QuoteList";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { ACTIVE_CONTENT_LANGUAGES, contentLanguageLabel } from "@/lib/languages";
import { canUseModerationTools } from "@/lib/permissions";
import { quoteHref } from "@/lib/quote-links";
import { quoteSearch } from "@/lib/quote-search";
import { matchingSearchTextIds } from "@/lib/search-text-db";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { rankSearchMatches, searchMorphologyVariants } from "@/lib/search-ranking";
import { selectContentTranslationsByGroup } from "@/lib/translation-routing";

export const dynamic = "force-dynamic";

async function findQuotes(where: Prisma.QuoteWhereInput, selected?: string) {
  try {
    const [quotes, target] = await Promise.all([
      prisma.quote.findMany({
        where, orderBy: { createdAt: "desc" }, take: 60, include: quoteListInclude
      }),
      // Include the exact version from the link even outside the 60 most recent results.
      selected ? prisma.quote.findFirst({
        where: { ...where, slug: selected }, include: quoteListInclude
      }) : null
    ]);
    const rows = target ? [target, ...quotes.filter(row => row.translationGroupId !== target.translationGroupId)] : quotes;
    return { quotes: rows, unavailable: false };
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
  searchParams: Promise<{ q?: string; quote?: string }>;
}) {
  const [user, t, locale, preferredLanguage, params] = await Promise.all([
    getCurrentUser(), getTranslations(), getInterfaceLocale(), getPreferredContentLanguage(), searchParams
  ]);
  const labels = t.quotesPage;
  const query = typeof params.q === "string" ? params.q.trim() : "";
  const selected = !query && typeof params.quote === "string" ? params.quote : undefined;
  if (user && canUseModerationTools(user)) {
    if (selected) redirect(quoteHref(selected, true));
    redirect(query ? `/library/quotes?q=${encodeURIComponent(query)}` : "/library/quotes");
  }
  const normalizedIds = query ? await matchingSearchTextIds("quote", [query]) : [];
  const where: Prisma.QuoteWhereInput = {
    archivedAt: null, language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) },
    ...(query ? quoteSearch(query, normalizedIds) : {})
  };

  const { quotes: quoteRows, unavailable } = await findQuotes(where, selected);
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
    >
      <LiveSearchForm className="quote-search mb-6">
        <input type="hidden" name="quote" value="" />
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

      <QuoteList entries={quotes} user={user} locale={locale} selected={selected} />
      {quotes.length === 0 && <p className="empty-state">{labels.noMatches}</p>}
    </ForestPageLayout>
  );
}
