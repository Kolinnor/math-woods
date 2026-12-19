import { Parser } from "htmlparser2";
import { findMarkdownCodeRanges, overlapsRanges } from "./markdown-ranges.ts";

const partName = /^(livre|book|chapitre|chapter)\s+(\d{1,4}|[ivxlcdm]+)(?=$|[\s.:,;–—-])/i;

function roman(value: number) {
  let result = "";
  for (const [amount, symbol] of [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]] as const) {
    while (value >= amount) { result += symbol; value -= amount; }
  }
  return result;
}

export function referencePartKey(value: string | null) {
  const match = partName.exec(value?.trim() ?? "");
  if (!match) return null;
  const digits = match[2].toUpperCase();
  const weights: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  const n = /^\d+$/.test(digits) ? Number(digits) : [...digits].reduce((sum, c, i) =>
    sum + weights[c] * (weights[c] < weights[digits[i + 1]] ? -1 : 1), 0);
  if (!n || n > 3999 || (!/^\d+$/.test(digits) && roman(n) !== digits)) return null;
  return (/^(livre|book)$/i.test(match[1]) ? "book-" : "chapter-") + n;
}

export function partLabel(key: string, fr: boolean) {
  const match = /^(book|chapter)-(\d{1,4})$/.exec(key);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 3999) return "";
  const label = match[1] === "book" ? (fr ? "Livre" : "Book") : (fr ? "Chapitre" : "Chapter");
  return label + " " + roman(Number(match[2]));
}

type Part = { key: string; title: string; markdown: string; start?: number; end?: number };

// Legacy presentations remain in their original Markdown. Level-three headings
// belong to a part. Unrelated level-two headings stay with the work.
export function referenceParts(markdown: string, links: { locator: string | null }[], fr: boolean) {
  const code = findMarkdownCodeRanges(markdown);
  const parts = new Map<string, Part>();
  let introduction = "";
  let current: Part | undefined;
  let offset = 0;
  function append(text: string) {
    if (current) {
      current.markdown += text;
      current.end = offset + text.length;
    }
    else introduction += text;
  }
  for (const heading of markdown.matchAll(/^(#{1,2})[ \t]+(.+)$/gm)) {
    const start = heading.index!;
    if (overlapsRanges(start, start + 1, code)) continue;
    append(markdown.slice(offset, start));
    const title = heading[2].trim();
    const key = referencePartKey(title);
    current = undefined;
    offset = start;
    if (!key || parts.has(key)) continue;
    current = { key, title, markdown: "", start };
    parts.set(key, current);
    offset += heading[0].length;
  }
  append(markdown.slice(offset));
  const divided = parts.size > 0;
  for (const { locator } of links) {
    const key = referencePartKey(locator);
    if (!key || parts.has(key)) continue;
    parts.set(key, { key, title: partLabel(key, fr), markdown: "" });
  }
  return { introduction, divided, parts: [...parts.values()].sort((a,b) => a.key.localeCompare(b.key, "en", { numeric: true })) };
}

// If the original document ends with a series of books/chapters, the overview
// editor can leave them entirely out of the submitted text. Interleaved notes
// need the full document so that their position is never guessed.
export function overviewSource(markdown: string, document: ReturnType<typeof referenceParts>) {
  const first = document.parts.reduce((start, p) => Math.min(start, p.start ?? markdown.length), markdown.length);
  if (!document.divided || document.introduction !== markdown.slice(0, first))
    return { text: markdown, suffix: "", includesParts: document.divided };
  const text = document.introduction.trimEnd();
  return { text, suffix: markdown.slice(text.length), includesParts: false };
}

export function embeddedText(markdown: string) {
  return markdown.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
}

// Extract only the selected legacy heading and its body, keeping every other byte.
export function splitReferencePart(markdown: string, key: string) {
  const part = referenceParts(markdown, [], true).parts.find(part => part.key === key);
  if (!part || part.start === undefined || part.end === undefined) return null;
  const rest = markdown.slice(0, part.start) + markdown.slice(part.end);
  if (referenceParts(rest, [], true).parts.some(other => other.key === key)) return null;
  return { title: part.title, markdown: part.markdown, rest };
}

type PageIndex = { id: number; key: string; translations: { language: string; title: string }[] };
type ContentsItem = Part & { pageId?: number; languages?: string[]; language?: string };

export function referenceContents(parts: Part[], pages: PageIndex[], language: string,
  originalLanguage = language, alternatives: { language: string; descriptionMarkdown: string }[] = []) {
  const items = new Map<string, ContentsItem>(parts.map(part => [part.key, part.start === undefined
    ? part : { ...part, language: originalLanguage, languages: [originalLanguage] }]));
  for (const other of alternatives) {
    if (other.language === originalLanguage) continue;
    for (const part of referenceParts(other.descriptionMarkdown, [], other.language === "fr").parts) {
      const current = items.get(part.key);
      if (current?.start !== undefined) current.languages!.push(other.language);
      else items.set(part.key, { ...part, language: other.language, languages: [other.language] });
    }
  }
  for (const page of pages) {
    const local = page.translations.find(t => t.language === language);
    const legacy = items.get(page.key);
    // A section may still be embedded in the other language.
    const languages = [...new Set([...(legacy?.languages ?? []), ...page.translations.map(t => t.language)])];
    if (!local && legacy?.start !== undefined && legacy.language === language) {
      legacy.languages = languages;
      continue;
    }
    const t = local ?? page.translations[0];
    if (t) items.set(page.key, {
      key: page.key, pageId: page.id, title: t.title, markdown: "", language: t.language,
      languages
    });
  }
  return [...items.values()].sort((a,b) => {
    const freeA = a.key.startsWith("page-"), freeB = b.key.startsWith("page-");
    if (freeA && freeB) return (a.pageId ?? 0) - (b.pageId ?? 0);
    return a.key.localeCompare(b.key, "en", { numeric: true });
  });
}

export function presentationTargets(html: string) {
  const targets = new Set<string>();
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name !== "a" || !attrs.href) return;
      try {
        const url = new URL(attrs.href, "https://mathwoods.org");
        if (url.hostname === "mathwoods.org") targets.add(decodeURI(url.pathname).replace(/\/$/, ""));
      } catch { /* An incomplete link cannot replace a working citation. */ }
    }
  });
  parser.end(html);
  return targets;
}
