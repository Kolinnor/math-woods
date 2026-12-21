import { Parser } from "htmlparser2";
import { displayTypography } from "./display-typography.ts";

const media = new Set(["figure", "picture", "img", "iframe", "video", "audio", "canvas", "object", "embed"]);

// Only pre-sanitized statements. Omit media before sending the HTML to the
// browser, keeping complete text blocks and the original KaTeX markup.
export function contributionPreviewHtml(html: string) {
  const maxLength = 24_000;
  let depth = 0, skipDepth = 0, offset = 0;
  let block = "", hasText = false;
  const blocks: string[] = [];
  const parser = new Parser({
    onopentag(tag, attrs) {
      depth++;
      if (skipDepth) return;
      if (media.has(tag) || "data-jsxgraph" in attrs || /(?:^|\s)(?:jxgbox|jsxgraph-embed)(?:\s|$)/.test(attrs.class ?? "")) {
        block += html.slice(offset, parser.startIndex);
        skipDepth = depth;
      }
    },
    ontext(text) {
      if (!skipDepth && text.trim()) hasText = true;
    },
    onclosetag() {
      if (depth === skipDepth) {
        skipDepth = 0;
        offset = parser.endIndex + 1;
      }
      if (--depth !== 0) return;
      const end = parser.endIndex + 1;
      if (hasText) blocks.push(block + html.slice(offset, end));
      block = "";
      hasText = false;
      offset = end;
      if (blocks.length === 6) parser.pause();
    }
  }, { decodeEntities: false });
  // Do not synthesize closing tags for a block truncated by the input limit.
  parser.write(html.slice(0, maxLength));
  if (!depth && hasText && html.length <= maxLength) blocks.push(block + html.slice(offset));
  return displayTypography(blocks.join(""));
}
