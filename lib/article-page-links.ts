import { encodeFigure, figureCaptions } from "./markdown-images.ts";
import { markdownLanguage } from "@codemirror/lang-markdown";

// Use the editor's Markdown parser so examples in code and ordinary URLs stay intact.
// Each old page number maps to its new number, or zero when that page is deleted.
export function articlePageLinkChanges(source: string, destinations: number[]) {
  const changes = pageLinks(source, destinations);
  for (const { from, to, figure, caption } of figureCaptions(source)) {
    let next = caption;
    for (const edit of pageLinks(caption, destinations).reverse()) {
      next = next.slice(0, edit.from) + edit.insert + next.slice(edit.to);
    }
    if (next !== caption) changes.push({ from, to, insert: encodeFigure({ ...figure, caption: next }) });
  }
  return changes.sort((a, b) => a.from - b.from);
}

function pageLinks(source: string, destinations: number[]) {
  const changes: { from: number; to: number; insert: string }[] = [];
  if (!source.includes("](#page-")) return changes;
  markdownLanguage.parser.parse(source).iterate({
    enter({ name, from, to }) {
      if (name !== "Link") return;
      const link = /^\[([\s\S]+)\]\(#page-([1-9]\d*)\)$/.exec(source.slice(from, to));
      if (!link) return;
      const page = Number(link[2]);
      const next = destinations[page - 1];
      if (next === 0) changes.push({ from, to, insert: link[1] });
      else if (next && next !== page) {
        changes.push({ from: to - 1 - link[2].length, to: to - 1, insert: String(next) });
      }
      return false;
    }
  });
  return changes;
}
