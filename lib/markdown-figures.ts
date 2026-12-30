import { DomUtils, parseDocument } from "htmlparser2";
import { decodeFigure, figureInset, normalizeMarkdownImageWidth } from "./markdown-images.ts";
import { figureCaptionHtml } from "./figure-caption.ts";
import type { ResolvedWikiLink } from "./wikilinks.ts";

// A single pass over the sanitized document, including nested folds. Preserve
// the original HTML of unrelated nodes (in particular KaTeX and code blocks).
export function layoutFigures(html: string, missingSlugs?: Set<string>,
  resolveWikiHref?: (link: { targetSlug: string }) => string | ResolvedWikiLink) {
  if (!html.includes("data-mw-figure=")) return html;
  const document = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  const targets = DomUtils.findAll(el => el.name === "img" || el.name === "a", document.children);
  const numbers = new Map<string, number>();
  const edits: { from: number; to: number; value: string }[] = [];
  let count = 0;
  for (const img of targets) {
    if (img.name !== "img" || img.startIndex == null || img.endIndex == null) continue;
    const figure = decodeFigure(img.attribs["data-mw-figure"]);
    if (!figure) continue;
    const side = figure.placement ?? "center";
    const width = normalizeMarkdownImageWidth(img.attribs["data-mw-width"]);
    const number = figure.key ? ++count : null;
    const first = figure.key && !numbers.has(figure.key);
    if (first) numbers.set(figure.key!, count);
    const id = first ? ' id="mw-figure-' + figure.key + '"' : "";
    const label = number ? '<strong>Figure ' + number + '</strong>' : "";
    let caption = figure.caption ? figureCaptionHtml(figure.caption, missingSlugs, resolveWikiHref) : "";
    let from = img.startIndex, to = img.endIndex + 1;
    // Keep an authored link around the image alone, never around a second link.
    let parentLink = img.parent;
    while (parentLink && !("name" in parentLink && parentLink.name === "a")) parentLink = parentLink.parent;
    if (parentLink && caption.includes("<a ")) {
      if (parentLink.children.length === 1 && img.parent === parentLink &&
        parentLink.startIndex != null && parentLink.endIndex != null) {
        from = parentLink.startIndex;
        to = parentLink.endIndex + 1;
      } else {
        caption = caption.replace(/<\/?a\b[^>]*>/g, "");
      }
    }
    const legend = [label, figure.hideCaption ? "" : caption].filter(Boolean).join(" · ");
    const hidden = figure.hideCaption && caption ? '<span class="mw-viewer-caption" hidden>' + caption + '</span>' : "";
    const picture = html.slice(from, to);
    const inset = figure.inset ? ";--mw-inset:" + figureInset(figure, width) + "%" : "";
    const rows = figure.rows ? ";--mw-rows:" + figure.rows : "";
    const value = '<span class="mw-figure mw-figure-' + side + '"' + id + ' style="width:' + width + '%' + inset + rows + '">' +
      picture + (legend ? '<span class="mw-figure-caption">' + legend + '</span>' : "") + hidden + '</span>';
    edits.push({ from, to, value });
  }
  for (const link of targets) {
    if (link.name !== "a" || link.startIndex == null || link.endIndex == null) continue;
    const key = link.attribs.href?.match(/^#mw-figure-([a-z0-9-]{8,48})$/)?.[1];
    if (!key || link.children.length !== 1 || link.children[0].type !== "text") continue;
    const number = numbers.get(key);
    if (!number) continue;
    const label = link.children[0].data.trim();
    if (!/^figure$/i.test(label)) continue;
    edits.push({ from: link.startIndex, to: link.endIndex + 1,
      value: '<a href="#mw-figure-' + key + '" class="mw-figure-link">' + label + ' ' + number + '</a>' });
  }
  let offset = 0, result = "";
  for (const edit of edits.sort((a, b) => a.from - b.from)) {
    result += html.slice(offset, edit.from) + edit.value;
    offset = edit.to;
  }
  return result + html.slice(offset);
}
