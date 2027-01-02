import type { ReactNode } from "react";
import type { QuoteAttribution } from "@prisma/client";
import Link from "next/link";
import katex from "katex";
import { PortraitImage } from "@/components/library/PortraitImage";
import { findLatexRanges } from "@/lib/latex-ranges";
import { MATH_WOODS_KATEX_MACROS } from "@/lib/latex-macros";
import { withLatexRenderFallback } from "@/lib/safe-latex-render";
import "./quotes.css";

export type QuoteContent = {
  language?: string;
  text: string;
  attribution: QuoteAttribution;
  attributedTo: string | null;
  provenance: string;
  dateLabel: string | null;
  passage: string | null;
};

type Credit = Pick<QuoteContent, "attribution" | "attributedTo">;

function authorHref(quote: Credit, slug?: string) {
  return slug && quote.attributedTo && quote.attribution !== "ANONYMOUS"
    ? `/library/mathematicians/${slug}` as const : null;
}

export function QuoteAuthor({ quote, locale, authorSlug }: { quote: Credit; locale: string; authorSlug?: string }) {
  const fr = locale === "fr";
  if (quote.attribution === "ANONYMOUS") return fr ? "Anonyme" : "Anonymous";
  if (!quote.attributedTo) return fr ? "Auteur inconnu" : "Unknown author";
  const href = authorHref(quote, authorSlug);
  return <>
    {quote.attribution === "ATTRIBUTED" && (fr ? "Attribuée à " : "Attributed to ")}
    {href ? <Link className="mw-quote-author" href={href}>{quote.attributedTo}</Link> : quote.attributedTo}
    {quote.attribution === "UNCERTAIN" && (fr ? " (attribution incertaine)" : " (uncertain attribution)")}
  </>;
}

// Existing quotes are plain text. Interpret only math, never arbitrary markup or media.
export function QuoteText({ text }: { text: string }) {
  const pieces: ReactNode[] = [];
  let start = 0;
  for (const range of findLatexRanges(text)) {
    pieces.push(text.slice(start, range.from));
    const html = withLatexRenderFallback(() => katex.renderToString(range.formula, {
      displayMode: range.displayMode, throwOnError: false, trust: false, maxSize: 20,
      macros: { ...MATH_WOODS_KATEX_MACROS }
    }), () => "");
    pieces.push(html ? <span key={range.from} dangerouslySetInnerHTML={{ __html: html }} /> : text.slice(range.from, range.to));
    start = range.to;
  }
  return <>{pieces}{text.slice(start)}</>;
}

export function QuoteFace({ quote, locale, authorSlug, daily = false, portrait }: {
  quote: QuoteContent; locale: "fr" | "en"; authorSlug?: string; daily?: boolean;
  portrait?: { portraitUrl?: string | null; portraitCrop?: unknown } | null;
}) {
  const fr = locale === "fr";
  const source = [quote.provenance !== "Unknown" && quote.provenance, !daily && quote.passage, quote.dateLabel].filter(Boolean).join(" · ");
  const href = authorHref(quote, authorSlug);
  const photo = quote.attribution !== "ANONYMOUS" && portrait?.portraitUrl &&
    <PortraitImage src={portrait.portraitUrl} alt="" crop={portrait.portraitCrop ?? { x: 50, y: 0, zoom: 1 }} />;
  const image = photo && href
    ? <Link className="mw-quote-portrait" href={href} aria-label={quote.attributedTo ?? undefined}>{photo}</Link>
    : photo;
  const body = <>
    {daily && <span className="sr-only">{fr ? "Citation du jour" : "Quote of the day"}</span>}
    <blockquote lang={quote.language}>
      {fr ? "« " : "“"}<QuoteText text={quote.text} />{fr ? " »" : "”"}
    </blockquote>
    <div className="mw-quote-credit">
      {!daily && image}
      <div><strong><QuoteAuthor quote={quote} locale={locale} authorSlug={authorSlug} /></strong>{source && <cite>{source}</cite>}</div>
    </div>
  </>;
  const content = daily ? <div className="mw-quote-interlude">{image}<div>{body}</div></div> : body;
  return <div className={daily ? "mw-quote mw-quote-daily" : "mw-quote"}>
    {content}
  </div>;
}
