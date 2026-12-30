import { figureCaptions } from "./markdown-images.ts";
import { ensureSlug } from "./slug.ts";
import { findMarkdownCodeRanges, overlapsRanges } from "./markdown-ranges.ts";
import { contentLanguageFallback } from "./content-language-fallback.ts";

export type WikiLink = {
  raw: string;
  target: string;
  targetSlug: string;
  label: string;
};

export type ResolvedWikiLink = {
  href: string;
  language?: string;
  expectedLanguage?: string;
};

const wikiLinkPattern = /\[\[([^\]\n]+)\]\]/g;

export function cleanWikiLinkTarget(value: string) {
  return value.replace(/[\[\]\n\r|]+/g, " ").replace(/\s+/g, " ").trim();
}

export function cleanWikiLinkLabel(value: string) {
  return value.replace(/[\[\]\n\r|]+/g, " ").replace(/\s+/g, " ").trim();
}

export function wikiLinkMarkup(target: string, label: string) {
  const cleanTarget = cleanWikiLinkTarget(target || label);
  const cleanLabel = cleanWikiLinkLabel(label || target);

  if (!cleanTarget) return cleanLabel;
  if (!cleanLabel) return `[[${cleanTarget}|${cleanTarget}]]`;
  return `[[${cleanTarget}|${cleanLabel}]]`;
}

export function problemLinkMarkup(slug: string, label: string) {
  const targetSlug = ensureSlug(slug, "");
  const cleanLabel = cleanWikiLinkLabel(label || slug);

  if (!targetSlug) return cleanLabel;
  return `[${cleanLabel || targetSlug}](/problems/${targetSlug})`;
}

export function missingConceptHref(target: string) {
  const cleanTarget = cleanWikiLinkTarget(target);
  const targetSlug = ensureSlug(cleanTarget, "concept");
  return `/concepts/${targetSlug}?missingTitle=${encodeURIComponent(cleanTarget)}`;
}

function parseWikiLink(raw: string, inner: string): WikiLink | null {
  const [targetPart, labelPart] = inner.split("|", 2);
  const target = targetPart.trim();
  const label = (labelPart ?? target).trim();
  const targetSlug = ensureSlug(target, "concept");

  if (!target || !label || !targetSlug) return null;
  return { raw, target, targetSlug, label };
}

export function extractWikiLinks(markdown: string): WikiLink[] {
  const seen = new Set<string>();
  const links: WikiLink[] = [];
  for (const { caption } of figureCaptions(markdown)) markdown += "\n" + caption;
  const excluded = findMarkdownCodeRanges(markdown);

  for (const match of markdown.matchAll(wikiLinkPattern)) {
    const raw = match[0];
    const from = match.index ?? 0;
    const to = from + raw.length;
    if (overlapsRanges(from, to, excluded)) continue;

    const link = parseWikiLink(raw, match[1]);
    if (!link) continue;

    const key = `${link.targetSlug}\u0000${link.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push(link);
  }

  return links;
}

export function replaceWikiLinkLabels(
  markdown: string,
  labelsByTargetSlug: ReadonlyMap<string, string>
) {
  if (labelsByTargetSlug.size === 0) return markdown;
  const excluded = findMarkdownCodeRanges(markdown);

  return markdown.replace(wikiLinkPattern, (raw: string, inner: string, offset: number) => {
    if (overlapsRanges(offset, offset + raw.length, excluded)) return raw;

    const link = parseWikiLink(raw, inner);
    if (!link) return raw;

    const translatedLabel = cleanWikiLinkLabel(labelsByTargetSlug.get(link.targetSlug) ?? "");
    return translatedLabel ? wikiLinkMarkup(link.target, translatedLabel) : raw;
  });
}

export function makeWikiLinkLabelsExplicit(markdown: string) {
  const excluded = findMarkdownCodeRanges(markdown);

  return markdown.replace(wikiLinkPattern, (raw: string, inner: string, offset: number) => {
    if (overlapsRanges(offset, offset + raw.length, excluded)) return raw;

    const link = parseWikiLink(raw, inner);
    if (!link || inner.includes("|")) return raw;

    return wikiLinkMarkup(link.target, link.label);
  });
}

export function replaceWikiLinks(
  markdown: string,
  resolveHref: (link: WikiLink) => string | ResolvedWikiLink,
  missingSlugs: Set<string> = new Set(),
  renderLabel: (value: string) => string = escapeHtml
): string {
  const excluded = findMarkdownCodeRanges(markdown);

  return markdown.replace(wikiLinkPattern, (raw: string, inner: string, offset: number) => {
    if (overlapsRanges(offset, offset + raw.length, excluded)) return raw;

    const link = parseWikiLink(raw, inner);
    if (!link) return raw;

    const missing = missingSlugs.has(link.targetSlug);
    const resolved = missing ? missingConceptHref(link.target) : resolveHref(link);
    const href = typeof resolved === "string" ? resolved : resolved.href;
    const fallback = typeof resolved === "string" || missing || !resolved.language || !resolved.expectedLanguage
      ? null
      : contentLanguageFallback(resolved.language, resolved.expectedLanguage);
    const klass = missing ? "wiki-link missing" : "wiki-link";
    const languageMarker = fallback
      ? `<sup aria-label="${escapeHtml(fallback.label)}" class="content-language-fallback" lang="${escapeHtml(fallback.language)}" title="${escapeHtml(fallback.label)}">${escapeHtml(fallback.code)}</sup>`
      : "";

    return `<a class="${klass}" href="${escapeHtml(href)}">${renderLabel(link.label)}${languageMarker}</a>`;
  });
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
