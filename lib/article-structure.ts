import { Parser } from "htmlparser2";
import { lexer, walkTokens } from "marked";
import { sectionId, type ArticleChapter } from "./article-chapters.ts";
import { euclidEmbed } from "./euclid-embed.ts";
import { articleLinkTarget } from "./article-links.ts";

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

// Resolve the same Markdown link in a draft preview, an archived revision or a translation.
// The relative query keeps the current route. Only URL-encoded parameters enter the HTML.
export function resolveArticlePageLinks(html: string, count: number, query: Record<string, string>, current = 1) {
  return html.replace(/(<a\b[^>]*?\s)href="#page-([1-9]\d*)(?:-(section-[a-z0-9-]+))?"/g, (_, tag, page, chapter) => {
    if (Number(page) > count) return tag;
    if (chapter && Number(page) === current) return `${tag}href="#${chapter}"`;
    const params = new URLSearchParams(query);
    params.set("page", page);
    return `${tag}href="?${params.toString().replaceAll("&", "&amp;")}#${chapter || "exploration-text"}"`;
  });
}

// Operate on already sanitized Markdown. Only top-level paragraphs consisting of
// a single problem link become cards. Never split math, quotes, lists or folds.
export function articleStructure(html: string, language?: string, outline?: ArticleChapter[], folds: { id: string }[] = []) {
  const headings: ArticleChapter[] = [];
  const parts: { html: string; problem?: string; euclid?: NonNullable<ReturnType<typeof euclidEmbed>> & { anchor: string } }[] = [];
  let map: ReturnType<typeof euclidEmbed>, maps = 0;
  const ids = new Set<string>();
  let depth = 0, start = 0, cursor = 0, ignored = 0;
  let paragraph = false, candidate: string | undefined, single = false;
  let level = 0, label = "", foldIndex = 0;
  let foldId: string | undefined;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (!depth) {
        start = parser.startIndex;
        paragraph = name === "p";
        foldId = name === "details" && attrs.class === "markdown-fold" ? folds[foldIndex++]?.id : undefined;
        candidate = undefined;
        map = undefined;
        single = true;
        level = /^h[1-6]$/.test(name) ? Number(name[1]) : 0;
        label = "";
      } else if (paragraph && depth === 1) {
        const target = name === "a" && articleLinkTarget(attrs.href ?? "");
        const embed = name === "a" && euclidEmbed(attrs.href ?? "");
        if (embed && !candidate && !map) map = embed;
        else if (target && target.type === "problem" && !candidate && !map &&
            (!language || !target.language || target.language === language)) candidate = target.slug;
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
      if (foldId) {
        parts.push({ html: html.slice(cursor, start) + html.slice(start, end).replace("<details", '<details id="' + foldId + '"') });
        cursor = end;
      } else if (paragraph && (candidate || map) && single) {
        if (cursor < start) parts.push({ html: html.slice(cursor, start) });
        const block = html.slice(start, end);
        if (map) {
          const anchor = ++maps === 1 ? "carte-propositions" : "carte-propositions-" + maps;
          parts.push({ html: block, euclid: { ...map, anchor } });
        } else parts.push({ html: block, problem: candidate });
        cursor = end;
      } else if (level && label.trim()) {
        // A rendered formula can differ from its source. Use the same anchor as
        // the picker and the other pages of the table of contents.
        const source = outline?.[headings.length];
        const id = sectionId(source?.level === level ? source.label : label, ids);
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
    if (!part.problem && !part.euclid && previous && !previous.problem && !previous.euclid) previous.html += part.html;
    else blocks.push(part);
  }
  return { headings, parts: blocks };
}

// Keep complete sanitized blocks so a formula, list or illustration is never
// sliced in half. Proofs and history stored separately are never queried.
export function conceptIntroduction(html: string) {
  const blocks: string[] = [];
  let depth = 0, start = 0, length = 0;
  let done = false, text = "", skippedDepth = 0;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (done) return;
      if (!depth) {
        start = parser.startIndex;
        text = "";
      }
      if (name === "details" || name === "hr") { done = true; return; }
      depth++;
      if (!skippedDepth && (attributes["aria-hidden"] === "true" || name === "annotation")) skippedDepth = depth;
    },
    ontext(value) {
      if (!done && depth && !skippedDepth) text += value;
    },
    onclosetag(name) {
      if (done) return;
      if (skippedDepth === depth) skippedDepth = 0;
      if (--depth) return;
      const heading = /^h[1-6]$/.test(name);
      if (/^\s*(?:preuve|démonstration|proof|solution|corrigé|exemples?|exercises?|exercices?|historique|history)(?:\s|[.:\u00a0]|$)/i.test(text)) {
        done = true;
        return;
      }
      if (heading) {
        done = blocks.length > 0;
        return;
      }
      if (blocks.length && length + text.length > 750) { done = true; return; }
      blocks.push(html.slice(start, parser.endIndex + 1));
      length += text.length;
      done = blocks.length >= 3 || length >= 650;
    }
  });
  parser.end(html);
  return blocks.join("\n");
}
