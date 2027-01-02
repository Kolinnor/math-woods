import type { LibraryReferenceType } from "@prisma/client";
import { citationUrl, type ProblemCitation } from "./problem-citations.ts";

export type CitationSource = { referenceType: LibraryReferenceType; url: string | null };
export type CatalogueResult = CitationSource & {
  id: number; title: string; authors: string | null; publisher: string | null; year: number | null;
  edition?: string | null; volume?: string | null; translator?: string | null;
  containerTitle?: string | null; editionCount?: number;
};

// Catalogue entries offered in one click above the references. Add a slug to extend the list.
export const KNOWN_REFERENCE_SLUGS = ["phil-caldero"];

export function knownReferenceLabel(result: CatalogueResult, fr: boolean) {
  return result.referenceType === "CHANNEL" ? (fr ? "Vidéo de " : "Video by ") + result.title : result.title;
}

export function citationAuthor(authors: string | null, title: string) {
  const clean = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
  return authors && clean(authors) !== clean(title) ? authors : null;
}

export function catalogueCitationTitle(result: CatalogueResult, fr: boolean) {
  const author = citationAuthor(result.authors, result.title);
  const title = [author, result.title].filter(Boolean).join(" — ") +
    (result.containerTitle ? (fr ? ", dans " : ", in ") + result.containerTitle : "");
  const edition = [result.edition, result.volume ? "vol. " + result.volume : null, result.translator, result.publisher, result.year].filter(Boolean).join(", ");
  return title + (edition ? " (" + edition + ")" : "");
}

export function safeCitationUrl(raw: string | null | undefined) {
  try { return citationUrl(raw); } catch { return null; }
}

export function isCollection(source?: CitationSource) {
  return source?.referenceType === "CHANNEL" || source?.referenceType === "WEBSITE";
}

// Never request a pasted URL. IDs are case-sensitive, and only these hosts and paths identify a video.
export function youtubeVideoId(raw: string | null) {
  const safe = safeCitationUrl(raw);
  if (!safe) return null;
  const { hostname, port, pathname, searchParams } = new URL(safe);
  if (port) return null;
  const host = hostname.replace(/^www\./, "");
  let id: string | null | undefined;
  if (host === "youtu.be") id = pathname.match(/^\/([^/]+)\/?$/)?.[1];
  if (["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
    id = pathname === "/watch" ? searchParams.get("v") : pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)\/?$/)?.[1];
  }
  return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
}

// A locator remains readable even when its format or the player's link scheme is unknown.
export function videoSeconds(locator?: string | null) {
  const value = locator?.trim();
  if (!value) return null;
  const clock = /^(?:(\d{1,3}):)?(\d{1,3}):([0-5]\d)$/.exec(value);
  if (clock && (!clock[1] || +clock[2] < 60)) return +(clock[1] ?? 0) * 3600 + +clock[2] * 60 + +clock[3];
  const units = /^(?:(\d{1,3})\s*h\s*)?(?:(\d{1,3})\s*m(?:in)?\s*)?(?:(\d{1,6})\s*s)?$/i.exec(value);
  return units ? +(units[1] ?? 0) * 3600 + +(units[2] ?? 0) * 60 + +(units[3] ?? 0) : null;
}

export function citationLinks(citation: ProblemCitation, source?: CitationSource) {
  const url = safeCitationUrl(citation.url);
  const canonical = safeCitationUrl(source?.url);
  const collection = isCollection(source);
  const direct = collection && url === canonical ? null : url;
  const videoId = youtubeVideoId(direct);
  const seconds = videoId ? videoSeconds(citation.locator) : null;
  const video = source?.referenceType === "VIDEO" || source?.referenceType === "CHANNEL" || !!videoId;
  return {
    direct: seconds === null ? direct : "https://www.youtube.com/watch?v=" + videoId + "&t=" + seconds + "s",
    timed: seconds !== null,
    videoId,
    about: collection ? canonical : null,
    video
  };
}

export function passageHint(type: CitationSource["referenceType"] | undefined, fr: boolean) {
  switch (type) {
    case "CHANNEL": case "VIDEO": return fr ? "Ex. 12:35" : "E.g. 12:35";
    case "ARTICLE": return fr ? "Théorème 2.7, p. 14" : "Theorem 2.7, p. 14";
    case "COMPETITION": return fr ? "Session 2025, épreuve 2, question 3" : "2025, paper 2, question 3";
    case "DATABASE": return fr ? "Numéro ou identifiant de l’entrée" : "Entry number or ID";
    case "WEBSITE": return fr ? "Section, paragraphe…" : "Section, paragraph…";
    case "LECTURE_NOTES": case "THESIS": return fr ? "Chapitre 3, exercice 12" : "Chapter 3, exercise 12";
    case "BOOK": return fr ? "Livre II, proposition 4" : "Book II, proposition 4";
    default: return fr ? "Page, chapitre, exercice…" : "Page, chapter, exercise…";
  }
}
