import { Marked, type Token } from "marked";
import { extractMarkdownFolds } from "./markdown-folds.ts";
import { ensureSlug } from "./slug.ts";

export type ArticleChapter = { id: string; label: string; level: number };

export function sectionId(label: string, ids: Set<string>) {
  const base = "section-" + ensureSlug(label, "math");
  let id = base;
  for (let n = 2; ids.has(id); n++) id = base + "-" + n;
  ids.add(id);
  return id;
}

// Keep the picker and reader independent of the global Markdown renderer.
// Walk only top-level headings, never examples in code, folds, lists or quotes.
const markdown = new Marked();
function plainText(tokens: Token[]): string {
  return tokens.map(token => {
    if (token.type === "html") return "";
    if ("tokens" in token && token.tokens) return plainText(token.tokens);
    return "text" in token ? token.text : token.raw;
  }).join("");
}

export function articleChapters(source: string): ArticleChapter[] {
  const ids = new Set<string>();
  const chapters: ArticleChapter[] = [];
  for (const token of markdown.lexer(extractMarkdownFolds(source).markdown)) {
    if (token.type !== "heading" || !token.tokens) continue;
    const label = plainText(token.tokens).replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1").replace(/\s+/g, " ").trim();
    if (label) chapters.push({ id: sectionId(label, ids), label, level: token.depth });
  }
  return chapters;
}
