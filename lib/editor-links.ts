import { ensureSlug } from "./slug.ts";
import { cleanWikiLinkLabel, cleanWikiLinkTarget, wikiLinkMarkup } from "./wikilinks.ts";

export const EDITOR_LINK_TYPES = ["concept", "problem", "exploration", "mathematician", "history", "reference"] as const;
export type EditorLinkType = typeof EDITOR_LINK_TYPES[number];
export type EditorLinkSuggestion = {
  targetType: EditorLinkType;
  slug: string;
  title: string;
  titleHtml: string;
  aliases: string[];
  language?: string;
  meta?: string;
  missingTitle?: string;
};
const paths = { concept: "/concepts/", problem: "/problems/", exploration: "/explorations/", mathematician: "/library/mathematicians/", history: "/library/history/", reference: "/library/references/" };

export function editorLinkMarkup(target: Pick<EditorLinkSuggestion, "targetType" | "slug" | "title" | "missingTitle">, text: string) {
  if (!/^[a-z0-9-]+$/i.test(target.slug)) return "";
  const label = cleanWikiLinkLabel(text || target.title);
  const missingTitle = missingLibraryTitle(target.slug, target.missingTitle);
  const query = missingTitle && target.targetType !== "problem" && target.targetType !== "exploration" ? `?missingTitle=${encodeURIComponent(missingTitle).replace(/\(/g, "%28").replace(/\)/g, "%29")}` : "";
  return target.targetType === "concept" ? wikiLinkMarkup(target.slug, label) : `[${label}](${paths[target.targetType]}${target.slug}${query})`;
}

export type LibraryLinkType = "mathematician" | "history" | "reference";

// Only a matching title may turn an absent library URL into a creation prompt.
export function missingLibraryTitle(slug: string, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = cleanWikiLinkTarget(value).slice(0, 80);
  return title.length >= 2 && ensureSlug(title, "") === slug ? title : null;
}

export function missingEditorLink(type: string, title: string, text: string) {
  const cleanTitle = cleanWikiLinkTarget(title).slice(0, 80);
  if (cleanTitle.length < 2) return null;
  if (type === "concept") return {
    title: cleanTitle,
    markup: wikiLinkMarkup(cleanTitle, text),
    createHref: `/concepts/new?title=${encodeURIComponent(cleanTitle)}`
  };
  if (type !== "mathematician" && type !== "history" && type !== "reference") return null;
  const slug = ensureSlug(cleanTitle, "");
  // These are actual routes, not destinations for future entries.
  if (!slug || slug === "new" || (type === "reference" && slug === "export")) return null;
  return {
    title: cleanTitle,
    markup: editorLinkMarkup({ targetType: type, slug, title: cleanTitle, missingTitle: cleanTitle }, text),
    createHref: `${paths[type]}new?title=${encodeURIComponent(cleanTitle)}`
  };
}

// Keep existing destinations when the user reopens a selected internal link.
export function parseEditorLink(text: string): { targetType: EditorLinkType; target: string; label: string; missingTitle?: string } | null {
  const wiki = text.match(/^\[\[([^\]\n]+)\]\]$/);
  if (wiki) {
    const [target, label] = wiki[1].split("|", 2);
    return { targetType: "concept" as const, target: cleanWikiLinkTarget(target), label: cleanWikiLinkLabel(label ?? target) };
  }
  const link = text.match(/^\[([^\]\n]+)\]\((\/[^\s)]+)\)$/);
  if (!link) return null;
  for (const type of EDITOR_LINK_TYPES.filter(t => t !== "concept")) {
    if (!link[2].startsWith(paths[type])) continue;
    const [slug, query] = link[2].slice(paths[type].length).split("?", 2);
    if (!/^[a-z0-9-]+$/i.test(slug)) continue;
    const params = new URLSearchParams(query);
    const missingTitle = type === "problem" || type === "exploration" ? null : missingLibraryTitle(slug, params.get("missingTitle"));
    if (query && (!missingTitle || [...params.keys()].some(key => key !== "missingTitle"))) continue;
    return { targetType: type, target: slug, label: cleanWikiLinkLabel(link[1]), ...(missingTitle ? { missingTitle } : {}) };
  }
  return null;
}
