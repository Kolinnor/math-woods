import { prisma } from "@/lib/db";
import { QuoteFace } from "@/components/quotes/QuoteFace";
import { selectContentTranslationsByGroup } from "@/lib/translation-routing";

export async function RelatedQuotes({ locale, ...where }: { locale: "fr" | "en" } & (
  { mathematicianId: number } | { referenceId: number }
)) {
  const entries = await prisma.quote.findMany({
    where: { ...where, archivedAt: null },
    select: { language: true, translationGroupId: true, slug: true, text: true, attribution: true,
      mathematician: { select: { slug: true, status: true } },
      attributedTo: true, dateLabel: true, passage: true, provenance: true, createdAt: true },
    orderBy: { createdAt: "desc" }
  });
  const quotes = selectContentTranslationsByGroup(entries, locale);
  if (!quotes.length) return null;
  return <section className="mw-quote-extra mw-quote-related">
    <h2>{locale === "fr" ? "Citations" : "Quotes"}</h2>
    {quotes.map(entry => <QuoteFace key={entry.slug} locale={locale} quote={entry}
      authorSlug={entry.mathematician?.status === "PUBLISHED" ? entry.mathematician.slug : undefined} />)}
  </section>;
}
