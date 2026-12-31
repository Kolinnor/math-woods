import katex from "katex";
import { Lexer, Marked, type Token } from "marked";
import { findLatexRanges } from "./latex-ranges.ts";
import { MATH_WOODS_KATEX_MACROS } from "./latex-macros.ts";
import { imageSourceUrl } from "./markdown-images.ts";
import { escapeHtml, replaceWikiLinks, type ResolvedWikiLink } from "./wikilinks.ts";

// Use an isolated inline lexer. The site's block renderer (including embeds)
// must never run inside a caption, which is inserted after HTML sanitization.
const captionMarkdown = new Marked({ gfm: false, extensions: [{
  name: "concept",
  level: "inline",
  start: value => value.match(/\[\[/)?.index,
  tokenizer(value) {
    const raw = /^\[\[[^\]\n]+\]\]/.exec(value)?.[0];
    if (raw) return { type: "concept", raw };
  }
}] });

function captionHref(value: string) {
  if (/[\s\\\u0000-\u001f\ue000]/.test(value)) return;
  if (/^\/(?!\/)/.test(value) || /^#(?:page-[1-9]\d*(?:-section-[a-z0-9-]+)?|section-[a-z0-9-]+)$/.test(value)) return value;
  return imageSourceUrl(value);
}

export function figureCaptionHtml(
  value: string,
  missingSlugs = new Set<string>(),
  resolveWikiHref: (link: { targetSlug: string }) => string | ResolvedWikiLink = link => "/concepts/" + link.targetSlug
) {
  // Protect delimiters inside math, restoring the result in text nodes only.
  const formulas: string[] = [];
  value = value.replaceAll("\ue000", "\ufffd");
  let offset = 0, source = "";
  for (const range of findLatexRanges(value)) {
    source += value.slice(offset, range.from) + "\ue000" + formulas.length + "\ue001";
    try {
      formulas.push(katex.renderToString(range.formula, {
        displayMode: false, trust: false, maxExpand: 300, maxSize: 8,
        macros: { ...MATH_WOODS_KATEX_MACROS }
      }));
    } catch { formulas.push(escapeHtml(value.slice(range.from, range.to))); }
    offset = range.to;
  }
  source += value.slice(offset);
  const text = (raw: string) => escapeHtml(raw).replace(/\ue000(\d+)\ue001/g, (_, n) => formulas[Number(n)]);
  const lex = (raw: string) => Lexer.lexInline(raw, { ...captionMarkdown.defaults });

  function render(tokens: Token[], links: boolean): string {
    return tokens.map(token => {
      if (token.type === "strong" || token.type === "em") {
        const tag = token.raw.startsWith("_") ? "u" : token.type;
        return "<" + tag + ">" + render(token.tokens ?? [], links) + "</" + tag + ">";
      }
      if (token.type === "concept" && links) {
        const html = replaceWikiLinks(token.raw, resolveWikiHref, missingSlugs, label => render(lex(label), false));
        return html === token.raw ? text(token.raw) : html;
      }
      if (token.type === "link") {
        const label = render(token.tokens ?? [], false);
        const href = links && captionHref(token.href);
        if (!href) return label;
        const attrs = href.startsWith("http") ? ' target="_blank" rel="noopener noreferrer nofollow ugc"'
          : href.startsWith("/problems/") ? ' class="markdown-problem-link"' : "";
        return '<a href="' + escapeHtml(href) + '"' + attrs + '>' + label + "</a>";
      }
      return text(token.type === "escape" ? token.text : token.raw);
    }).join("");
  }
  return render(lex(source), true);
}
