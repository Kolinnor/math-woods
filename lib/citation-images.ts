import { citationUrl, type ProblemCitation } from "./problem-citations.ts";
import type { CitationSource } from "./citation-resources.ts";

export type CitationImage = {
  url: string;
  size: number;
  alt: string;
  credit: string | null;
  creditUrl: string | null;
  license: string | null;
};

export type IllustratedCitation = ProblemCitation & { image?: CitationImage; source?: CitationSource };

type ReferenceImageSource = {
  id: number;
  status: string;
  referenceType?: CitationSource["referenceType"];
  url?: string | null;
  searchable?: boolean;
  mergedIntoId?: number | null;
  iconUrl: string | null;
  iconSize: number;
  imageAlt: string | null;
  imageCredit: string | null;
  imageCreditUrl: string | null;
  imageLicense: string | null;
};

function safeUrl(value: string | null) {
  try { return citationUrl(value); } catch { return null; }
}

// Only enrich citations already filtered for reader access. Media stays out of
// editable citation snapshots, history merges and bibliography exports.
export function withCitationImages(
  citations: ProblemCitation[],
  links: Array<{ reference: ReferenceImageSource | null }>
): IllustratedCitation[] {
  const references = new Map(links.flatMap(({ reference }) => reference ? [[reference.id, reference] as const] : []));
  return citations.map(citation => {
    const reference = citation.referenceId === null ? undefined : references.get(citation.referenceId);
    if (!reference || reference.status !== "PUBLISHED") return citation;
    const enriched = reference.referenceType && reference.searchable && !reference.mergedIntoId
      ? { ...citation, source: { referenceType: reference.referenceType, url: safeUrl(reference.url ?? null) } }
      : citation;
    const url = safeUrl(reference.iconUrl);
    if (!url) return enriched;
    return { ...enriched, image: {
      url,
      size: Math.max(24, Math.min(56, Number.isFinite(reference.iconSize) ? reference.iconSize : 40)),
      alt: reference.imageAlt ?? "",
      credit: reference.imageCredit,
      creditUrl: safeUrl(reference.imageCreditUrl),
      license: reference.imageLicense
    } };
  });
}
