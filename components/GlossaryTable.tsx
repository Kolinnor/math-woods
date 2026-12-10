import katex from "katex";
import type { ReactNode } from "react";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { translatedDomainLabel } from "@/lib/domains";
import { glossaryCopy, glossaryInitial, glossaryMeaning, type GlossaryEntryLike } from "@/lib/glossary";
import { en } from "@/lib/i18n/dictionaries/en";
import { fr } from "@/lib/i18n/dictionaries/fr";
import { MATH_WOODS_KATEX_MACROS } from "@/lib/latex-macros";
import { withLatexRenderFallback } from "@/lib/safe-latex-render";

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function renderSymbol(latex: string) {
  return withLatexRenderFallback(
    () => katex.renderToString(latex, { displayMode: false, macros: { ...MATH_WOODS_KATEX_MACROS }, throwOnError: false }),
    () => `<span class="katex-error">${escapeHtml(latex)}</span>`
  );
}

export function GlossaryTable({
  entries,
  locale,
  groupByInitial = false,
  rowExtras
}: {
  entries: readonly GlossaryEntryLike[];
  locale: string;
  groupByInitial?: boolean;
  rowExtras?: (entry: GlossaryEntryLike) => ReactNode;
}) {
  const copy = glossaryCopy(locale);
  let previousInitial: string | null = null;

  return (
    <div className="glossary-table" role="table" aria-label={copy.title}>
      <div className="glossary-row glossary-head" role="row">
        <span role="columnheader">{copy.rendered}</span>
        <span role="columnheader">{copy.code}</span>
        <span role="columnheader">{copy.meaning}</span>
      </div>
      {entries.map((entry) => {
        const meaning = glossaryMeaning(entry, locale);
        const initial = groupByInitial ? glossaryInitial(meaning, locale) : null;
        const showInitial = initial !== null && initial !== previousInitial;
        previousInitial = initial;

        return (
          <div key={entry.id} className="glossary-row-group" role="rowgroup">
            {showInitial && (
              <div className="glossary-initial" role="row" id={`glossary-${initial}`}>
                <span role="cell">{initial}</span>
              </div>
            )}
            <div className="glossary-row" role="row" id={`notation-${entry.id}`}>
              <span role="cell" className="glossary-symbol" dangerouslySetInnerHTML={{ __html: renderSymbol(entry.latex) }} />
              <span role="cell" className="glossary-code">
                <code>{entry.latex}</code>
                <span className="glossary-domain" title={copy.domainLabel}>
                  {translatedDomainLabel(entry.domainCode, (locale === "fr" ? fr : en).home.domainLabels)}
                </span>
              </span>
              <span role="cell" className="glossary-meaning">
                <AsyncMarkdownInline markdown={meaning} />
              </span>
            </div>
            {rowExtras?.(entry)}
          </div>
        );
      })}
    </div>
  );
}
