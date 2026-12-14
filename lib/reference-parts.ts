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

type Part = { key: string; title: string; markdown: string };

// One editable, versioned presentation per language. Level-three headings
// belong to a part. Unrelated level-two headings stay with the work.
export function referenceParts(markdown: string, links: { locator: string | null }[], fr: boolean) {
  const code = findMarkdownCodeRanges(markdown);
  const parts = new Map<string, Part>();
  let introduction = "";
  let current: Part | undefined;
  let offset = 0;
  function append(text: string) {
    if (current) current.markdown += text;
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
    current = { key, title, markdown: "" };
    parts.set(key, current);
    offset += heading[0].length;
  }
  append(markdown.slice(offset));
  const divided = parts.size > 0;
  for (const { locator } of links) {
    const key = referencePartKey(locator);
    if (!key || parts.has(key)) continue;
    const label = key.startsWith("book-") ? (fr ? "Livre" : "Book") : (fr ? "Chapitre" : "Chapter");
    parts.set(key, { key, title: label + " " + roman(Number(key.split("-")[1])), markdown: "" });
  }
  return { introduction, divided, parts: [...parts.values()].sort((a,b) => a.key.localeCompare(b.key, "en", { numeric: true })) };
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
