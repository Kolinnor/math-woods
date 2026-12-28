import type { Route } from "next";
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

export function quoteCredit(quote: Pick<QuoteContent, "attribution" | "attributedTo">, locale: string) {
  const fr = locale === "fr";
  if (quote.attribution === "ANONYMOUS") return fr ? "Anonyme" : "Anonymous";
  if (!quote.attributedTo) return fr ? "Auteur inconnu" : "Unknown author";
  if (quote.attribution === "UNCERTAIN") return quote.attributedTo + (fr ? " (attribution incertaine)" : " (uncertain attribution)");
  if (quote.attribution === "ATTRIBUTED") return (fr ? "Attribuée à " : "Attributed to ") + quote.attributedTo;
  return quote.attributedTo;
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

export function QuoteFace({ quote, locale, href, daily = false, portrait }: {
  quote: QuoteContent; locale: "fr" | "en"; href?: Route; daily?: boolean;
  portrait?: { portraitUrl?: string | null; portraitCrop?: unknown } | null;
}) {
  const fr = locale === "fr";
  const source = [quote.provenance !== "Unknown" && quote.provenance, quote.passage, quote.dateLabel].filter(Boolean).join(" · ");
  const image = quote.attribution !== "ANONYMOUS" && portrait?.portraitUrl &&
    <PortraitImage src={portrait.portraitUrl} alt="" crop={portrait.portraitCrop ?? { x: 50, y: 0, zoom: 1 }} />;
  const body = <>
    {daily && <span className="sr-only">{fr ? "Citation du jour" : "Quote of the day"}</span>}
    <blockquote lang={quote.language}>
      {fr ? "« " : "“"}<QuoteText text={quote.text} />{fr ? " »" : "”"}
    </blockquote>
    <div className="mw-quote-credit">
      {!daily && image}
      <div><strong>{quoteCredit(quote, locale)}</strong>{source && <cite>{source}</cite>}</div>
    </div>
  </>;
  const content = daily ? <div className="mw-quote-interlude">{image}<div>{body}</div></div> : body;
  return <div className={daily ? "mw-quote mw-quote-daily" : "mw-quote"}>
    {href ? <Link className="mw-quote-link" href={href}>{content}</Link> : content}
  </div>;
}
