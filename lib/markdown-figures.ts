import { DomUtils, parseDocument } from "htmlparser2";
import { decodeFigure, figureInset, normalizeMarkdownImageWidth } from "./markdown-images.ts";
import { figureCaptionHtml } from "./figure-caption.ts";

// A single pass over the sanitized document, including nested folds. Preserve
// the original HTML of unrelated nodes (in particular KaTeX and code blocks).
export function layoutFigures(html: string) {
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
    const caption = figure.caption && !figure.hideCaption ? figureCaptionHtml(figure.caption) : "";
    const legend = [label, caption].filter(Boolean).join(" · ");
    const picture = html.slice(img.startIndex, img.endIndex + 1);
    // A span remains valid inside a Markdown paragraph, list item or link.
    const inset = figure.inset ? ";--mw-inset:" + figureInset(figure, width) + "%" : "";
    const rows = figure.rows ? ";--mw-rows:" + figure.rows : "";
    const value = '<span class="mw-figure mw-figure-' + side + '"' + id + ' style="width:' + width + '%' + inset + rows + '">' +
      picture + (legend ? '<span class="mw-figure-caption">' + legend + '</span>' : "") + '</span>';
    edits.push({ from: img.startIndex, to: img.endIndex + 1, value });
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
