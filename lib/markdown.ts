import katex from "katex";
import { marked, Renderer, Tokenizer, type Token, type Tokens, type TokenizerAndRendererExtension } from "marked";
import sanitizeHtml from "sanitize-html";
import { MATH_WOODS_KATEX_MACROS } from "./latex-macros.ts";
import { findLatexRanges } from "./latex-ranges.ts";
import { withLatexRenderFallback } from "./safe-latex-render.ts";
import { jsxGraphCodeBlockHtml } from "./jsxgraph.ts";
import { extractMarkdownFolds } from "./markdown-folds.ts";
import { encodeFigure, markdownImageSizingFromSrc } from "./markdown-images.ts";
import { layoutFigures } from "./markdown-figures.ts";
import { normalizeMarkdownQuestionMarkers } from "./markdown-question-markers.ts";
import { replaceWikiLinks, type ResolvedWikiLink } from "./wikilinks.ts";

function externalLinkAttributes(href: string | undefined): Record<string, string> {
  if (!href) return {};
  if (!/^https?:\/\//i.test(href)) return {};

  return {
    target: "_blank",
    rel: "noopener noreferrer nofollow ugc"
  };
}

function latexTokenMarkdown(input: string, range: ReturnType<typeof findLatexRanges>[number], token: string) {
  if (!range.displayMode) return token;

  const lineStart = input.lastIndexOf("\n", Math.max(0, range.from - 1)) + 1;
  const nextBreak = input.indexOf("\n", range.to);
  const lineEnd = nextBreak === -1 ? input.length : nextBreak;
  const beforeOnLine = input.slice(lineStart, range.from);
  const afterOnLine = input.slice(range.to, lineEnd);
  const leadingBreak = beforeOnLine.trim() === "" ? "" : "\n\n";
  const trailingBreak = afterOnLine.trim() === "" ? "" : "\n\n";

  return `${leadingBreak}${token}${trailingBreak}`;
}

function protectLatex(input: string, blockDisplayMath = true) {
  const replacements = new Map<string, string>();
  const ranges = findLatexRanges(input);
  let output = input;

  for (let index = ranges.length - 1; index >= 0; index -= 1) {
    const range = ranges[index];
    const token = `@@MATHHILLSLATEX${input.length}TOKEN${index}@@`;
    const source = input.slice(range.from, range.to);
    replacements.set(token, withLatexRenderFallback(
      () => katex.renderToString(range.formula, {
        displayMode: range.displayMode,
        macros: MATH_WOODS_KATEX_MACROS,
        throwOnError: false
      }),
      () => `<span class="katex-error">${escapeHtml(source)}</span>`
    ));
    const markdownToken = blockDisplayMath ? latexTokenMarkdown(input, range, token) : token;
    output = `${output.slice(0, range.from)}${markdownToken}${output.slice(range.to)}`;
  }

  return { markdown: output, replacements };
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function restoreLatex(html: string, replacements: Map<string, string>) {
  let output = html;

  for (const [token, latexHtml] of replacements) {
    if (latexHtml.startsWith('<span class="katex-display"')) {
      const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      output = output.replace(new RegExp(`${escapedToken}\\s*<br\\s*\\/?>`, "g"), token);
    }
    output = output.replaceAll(token, latexHtml);
  }

  return output;
}

function normalizeLatexLists(markdown: string) {
  return markdown.replace(
    /\\begin\{(itemize|enumerate)\}([\s\S]*?)\\end\{\1\}/g,
    (_match: string, listType: "itemize" | "enumerate", content: string) => {
      const marker = listType === "enumerate" ? "1." : "-";
      const items = content
        .split(/\\item\b/g)
        .slice(1)
        .map((item) => item.trim())
        .filter(Boolean);

      if (!items.length) return "";

      return items
        .map((item) => {
          const normalizedItem = item.replace(/\n+/g, "\n  ");
          return `${marker} ${normalizedItem}`;
        })
        .join("\n");
    }
  );
}

function isWordChar(char: string) {
  return /[\p{L}\p{N}]/u.test(char);
}

const UNDERLINE_RULE = /^(_+)(?!\s)([\s\S]*?[^_\s])\1(?!_)(?![\p{L}\p{N}])/u;
const defaultTokenizer = new Tokenizer();

marked.use({
  tokenizer: {
    emStrong(src, maskedSrc, prevChar) {
      if (src[0] === "_") return undefined;
      return defaultTokenizer.emStrong.call(this, src, maskedSrc, prevChar);
    }
  }
});

const underlineExtension: TokenizerAndRendererExtension = {
  name: "underline",
  level: "inline",
  start(src) {
    return src.match(/_/)?.index;
  },
  tokenizer(src, tokens) {
    const match = UNDERLINE_RULE.exec(src);
    if (!match) return undefined;

    const prevToken = tokens.at(-1) as { raw?: string } | undefined;
    const prevChar = prevToken?.raw?.slice(-1) ?? "";
    if (prevChar && isWordChar(prevChar)) return undefined;

    const text = match[2];
    return {
      type: "underline",
      raw: match[0],
      text,
      tokens: this.lexer.inlineTokens(text)
    };
  },
  renderer(token) {
    return `<u>${this.parser.parseInline((token as Tokens.Generic & { tokens: Token[] }).tokens)}</u>`;
  }
};

marked.use({ extensions: [underlineExtension] });

const markdownRenderer = new Renderer();
const defaultCodeRenderer = markdownRenderer.code.bind(markdownRenderer);
markdownRenderer.code = (token) => {
  const language = token.lang?.trim().split(/\s+/)[0]?.toLowerCase();
  return language === "jsxgraph" ? jsxGraphCodeBlockHtml(token.text) : defaultCodeRenderer(token);
};

export type MarkdownLayout = { preserveParagraphGaps?: boolean };

// Keep spacing local to the requested document. Marked emits space tokens
// between blocks, after math and fenced code have been protected.
const spacedRenderer = new Renderer();
spacedRenderer.code = markdownRenderer.code;
spacedRenderer.space = ({ raw }) => {
  // Two newlines already give the normal 1rem paragraph margin.
  const extra = raw.split("\n").length - 3;
  return extra > 0 ? `<span class="mw-paragraph-gap" aria-hidden="true" style="height:${extra}rem"></span>` : "";
};

function unwrapSingleParagraph(html: string) {
  const trimmed = html.trim();
  const singleParagraph = trimmed.match(/^<p>([\s\S]*)<\/p>$/);
  return singleParagraph ? singleParagraph[1] : trimmed;
}

async function renderMarkdownContent(
  markdown: string,
  missingSlugs = new Set<string>(),
  blockDisplayMath = true,
  resolveWikiHref: (link: { targetSlug: string }) => string | ResolvedWikiLink = (link) => `/concepts/${link.targetSlug}`,
  allowFolds = true,
  layout?: MarkdownLayout
) {
  const extracted = allowFolds && blockDisplayMath
    ? extractMarkdownFolds(markdown)
    : { folds: [], markdown };
  const normalizedMarkdown = normalizeMarkdownQuestionMarkers(normalizeLatexLists(extracted.markdown));
  const { markdown: withLatexTokens, replacements } = protectLatex(normalizedMarkdown, blockDisplayMath);
  const withWikiLinks = replaceWikiLinks(
    withLatexTokens,
    resolveWikiHref,
    missingSlugs
  );
  const html = await marked.parse(withWikiLinks, {
    async: true,
    breaks: true,
    gfm: true,
    renderer: layout?.preserveParagraphGaps ? spacedRenderer : markdownRenderer
  });
  let htmlWithLatex = restoreLatex(html, replacements);

  for (const fold of extracted.folds) {
    const [summaryHtml, bodyHtml] = await Promise.all([
      renderMarkdownContent(fold.title, missingSlugs, false, resolveWikiHref, false).then(unwrapSingleParagraph),
      renderMarkdownContent(fold.body, missingSlugs, true, resolveWikiHref, false)
    ]);
    const foldHtml = `<details class="markdown-fold"><summary>${summaryHtml}</summary><div class="markdown-fold-body">${bodyHtml}</div></details>`;
    const escapedToken = fold.token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    htmlWithLatex = htmlWithLatex
      .replace(new RegExp(`<p>\\s*${escapedToken}\\s*</p>`), foldHtml)
      .replace(fold.token, foldHtml);
  }

  return sanitizeHtml(htmlWithLatex, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
      "span",
      "details",
      "summary",
      "math",
      "semantics",
      "annotation",
      "annotation-xml",
      "maligngroup",
      "malignmark",
      "menclose",
      "mrow",
      "mi",
      "mn",
      "mo",
      "mover",
      "mpadded",
      "msup",
      "msub",
      "msubsup",
      "mfrac",
      "mroot",
      "msqrt",
      "mspace",
      "mstyle",
      "mtext",
      "mtable",
      "mtr",
      "mtd",
      "munder",
      "munderover",
      "none",
      "img",
      "svg",
      "path",
      "line"
    ]),
    allowedAttributes: {
      th: [{ name: "align", values: ["left", "center", "right"] }],
      td: [{ name: "align", values: ["left", "center", "right"] }],
      a: ["href", "class", "rel", "target"],
      code: ["class"],
      details: ["class"],
      div: ["aria-busy", "aria-label", "class", "data-jsxgraph", "role"],
      img: ["src", "alt", "title", "loading", "decoding", "style", "data-border", "data-mw-figure", "data-mw-width"],
      ol: ["start"],
      span: ["class", "style"],
      sup: ["aria-label", "class", "lang", "title"],
      math: ["xmlns", "display"],
      annotation: ["encoding"],
      svg: ["xmlns", "width", "height", "viewBox", "viewbox", "preserveAspectRatio", "preserveaspectratio", "style"],
      path: ["d"],
      line: ["x1", "y1", "x2", "y2", "stroke-width"],
      "*": ["aria-hidden"]
    },
    transformTags: {
      a: (_tagName, attribs) => {
        const isProblemLink = /^\/problems\/[^/?#]+(?:[/?#]|$)/.test(attribs.href ?? "");
        const classes = new Set((attribs.class ?? "").split(/\s+/).filter(Boolean));
        if (isProblemLink) classes.add("markdown-problem-link");

        return {
          tagName: "a",
          attribs: {
            ...attribs,
            ...(classes.size ? { class: [...classes].join(" ") } : {}),
            ...externalLinkAttributes(attribs.href)
          }
        };
      },
      img: (_tagName, attribs) => {
        const sizing = markdownImageSizingFromSrc(attribs.src ?? "");
        const imageAttribs: Record<string, string> = {
          ...attribs,
          src: sizing.src,
          alt: attribs.alt ?? "",
          loading: "lazy",
          decoding: "async"
        };

        // Only accept metadata from our bounded fragment parser. During fold
        // rendering an inner image may already have passed through this filter.
        if (sizing.figure) {
          imageAttribs["data-mw-figure"] = encodeFigure(sizing.figure);
          imageAttribs["data-mw-width"] = String(sizing.width);
          delete imageAttribs.style;
        } else if (sizing.width < 100) {
          imageAttribs.style = `width:${sizing.width}%;max-width:100%;height:auto;`;
        }
        if (sizing.bordered) {
          imageAttribs["data-border"] = "true";
        } else {
          delete imageAttribs["data-border"];
        }

        return {
          tagName: "img",
          attribs: imageAttribs
        };
      }
    },
    exclusiveFilter: (frame) => {
      if (frame.tag !== "img") return false;
      return !/^https?:\/\//i.test(frame.attribs.src ?? "");
    },
    allowedStyles: {
      // KaTeX's vector accent needs this inline width to override its SVG CSS.
      // Cancellation strokes use <line>; neither needs executable SVG features.
      svg: {
        width: [/^\d+(\.\d+)?(em|ex|px|rem|%)$/]
      },
      span: {
        color: [/^(?:#[\da-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))$/i],
        "border-bottom-width": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "border-left-width": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "border-right-width": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "border-top-width": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        height: [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        left: [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "margin-left": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "margin-right": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "min-width": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "padding-left": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "padding-right": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        right: [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        top: [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        "vertical-align": [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/],
        width: [/^-?\d+(\.\d+)?(em|ex|px|rem|%)$/]
      },
      img: {
        height: [/^auto$/],
        "max-width": [/^100%$/],
        width: [/^(?:[5-9]|[1-9]\d|100)%$/]
      }
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowProtocolRelative: false
  });
}

export async function renderMarkdown(
  markdown: string,
  missingSlugs = new Set<string>(),
  blockDisplayMath = true,
  resolveWikiHref: (link: { targetSlug: string }) => string | ResolvedWikiLink = (link) => `/concepts/${link.targetSlug}`,
  layout?: MarkdownLayout
) {
  return layoutFigures(await renderMarkdownContent(markdown, missingSlugs, blockDisplayMath, resolveWikiHref, true, layout),
    missingSlugs, resolveWikiHref);
}

export async function renderInlineMarkdown(markdown: string, missingSlugs = new Set<string>()) {
  const html = await renderMarkdown(markdown, missingSlugs, false);
  return unwrapSingleParagraph(html);
}

// For text shown inside a link: HTML does not allow a link in another one, and browsers then rebuild the page differently.
export function withoutLinks(html: string) {
  return html.replace(/<\/?a(?:\s(?:"[^"]*"|[^">])*)?>/g, "");
}
