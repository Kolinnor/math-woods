import type { Prisma } from "@prisma/client";
import { safeCitationUrl, youtubeVideoId, type CatalogueResult, type CitationSource } from "./citation-resources.ts";

const published = { status: "PUBLISHED", searchable: true, mergedIntoId: null } as const;

export async function citationSources(db: Prisma.TransactionClient, ids: number[]) {
  if (!ids.length) return {};
  const rows = await db.libraryReference.findMany({
    where: { ...published, id: { in: ids } }, select: { id: true, referenceType: true, url: true }
  });
  const result: Record<number, CitationSource> = {};
  for (const row of rows) result[row.id] = { referenceType: row.referenceType, url: safeCitationUrl(row.url) };
  return result;
}

// A suggestion never changes a citation. Only an unambiguous, published match is returned.
// Check the parsed ID again after the bounded SQL prefilter (LIKE also treats "_" as a wildcard).
export async function matchingResource(db: Prisma.TransactionClient, raw: string, language: string): Promise<CatalogueResult | null> {
  const url = safeCitationUrl(raw);
  if (!url) return null;
  const videoId = youtubeVideoId(url);
  const candidates = await db.libraryReference.findMany({
    where: { ...published, ...(videoId
      ? { referenceType: "VIDEO", url: { contains: videoId } }
      : { referenceType: { not: "CHANNEL" }, url }) },
    select: {
      id: true, canonicalTitle: true, authors: true, publisher: true, year: true, url: true, referenceType: true,
      edition: true, volume: true, translator: true,
      translations: { where: { language }, select: { displayTitle: true }, take: 1 }
    },
    take: 11
  });
  if (candidates.length > 10) return null;
  const matches = candidates.filter(row => videoId ? youtubeVideoId(row.url) === videoId : row.url === url);
  if (matches.length !== 1) return null;
  const { canonicalTitle, translations, ...record } = matches[0];
  return { ...record, title: translations[0]?.displayTitle || canonicalTitle };
}
