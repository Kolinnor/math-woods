import { Parser } from "htmlparser2";
import { lexer, walkTokens } from "marked";
import { ensureSlug } from "./slug.ts";

function problemSlug(href: string) {
  return /^(?:https:\/\/(?:www\.)?mathwoods\.org)?\/problems\/([a-z0-9-]+)\/?(?:[?#].*)?$/i.exec(href)?.[1];
}

export function linkedProblems(markdown: string) {
  const slugs = new Set<string>();
  walkTokens(lexer(markdown), token => {
    if (token.type !== "link") return;
    const slug = problemSlug(token.href);
    if (slug) slugs.add(slug);
  });
  return [...slugs];
}

// Operate on already sanitized Markdown. Only top-level paragraphs consisting of
// a single problem link become cards. Never split math, quotes, lists or folds.
export function articleStructure(html: string) {
  const headings: { id: string; label: string; level: number }[] = [];
  const parts: { html: string; problem?: string }[] = [];
  const ids = new Set<string>();
  let depth = 0, start = 0, cursor = 0, ignored = 0;
  let paragraph = false, candidate: string | undefined, single = false;
  let level = 0, label = "";
  const parser = new Parser({
    onopentag(name, attrs) {
      if (!depth) {
        start = parser.startIndex;
        paragraph = name === "p";
        candidate = undefined;
        single = true;
        level = /^h[123]$/.test(name) ? Number(name[1]) : 0;
        label = "";
      } else if (paragraph && depth === 1) {
        if (name === "a" && !candidate) candidate = problemSlug(attrs.href ?? "");
        else single = false;
      }
      depth++;
      if (!ignored && (attrs["aria-hidden"] === "true" || name === "annotation")) ignored = depth;
    },
    ontext(text) {
      if (level && !ignored) label += text;
      if (paragraph && depth === 1 && text.trim()) single = false;
    },
    onclosetag(name) {
      if (ignored === depth) ignored = 0;
      if (--depth) return;
      const end = parser.endIndex + 1;
      if (paragraph && candidate && single) {
        if (cursor < start) parts.push({ html: html.slice(cursor, start) });
        parts.push({ html: html.slice(start, end), problem: candidate });
        cursor = end;
      } else if (level && label.trim()) {
        const base = "section-" + ensureSlug(label, "math");
        let id = base;
        for (let n = 2; ids.has(id); n++) id = base + "-" + n;
        ids.add(id);
        headings.push({ id, label: label.trim(), level });
        parts.push({ html: html.slice(cursor, start) + html.slice(start, end).replace("<" + name, "<" + name + ' id="' + id + '"') });
        cursor = end;
      }
      level = 0;
      paragraph = false;
    }
  });
  parser.end(html);
  if (cursor < html.length) parts.push({ html: html.slice(cursor) });
  const blocks: typeof parts = [];
  for (const part of parts) {
    if (!part.html.trim()) continue;
    const previous = blocks.at(-1);
    if (!part.problem && previous && !previous.problem) previous.html += part.html;
    else blocks.push(part);
  }
  return { headings, parts: blocks };
}
