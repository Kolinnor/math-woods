import katex from "katex";
import { findLatexRanges } from "./latex-ranges.ts";
import { MATH_WOODS_KATEX_MACROS } from "./latex-macros.ts";

function text(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Captions are text and inline mathematics only, never raw HTML or nested images.
export function figureCaptionHtml(value: string) {
  let offset = 0, html = "";
  for (const range of findLatexRanges(value)) {
    html += text(value.slice(offset, range.from));
    try {
      html += katex.renderToString(range.formula, {
        displayMode: false, trust: false, maxExpand: 300, maxSize: 8,
        macros: { ...MATH_WOODS_KATEX_MACROS }
      });
    } catch { html += text(value.slice(range.from, range.to)); }
    offset = range.to;
  }
  return html + text(value.slice(offset));
}
