import { citationUrl, type ProblemCitation } from "./problem-citations.ts";
import { aboutLabelText, citationLinkLabelText, citationTextsFor, type CitationPresentationTexts } from "./reference-citation-presentation.ts";

export type CitationImage = {
  url: string;
  size: number;
  alt: string;
  credit: string | null;
  creditUrl: string | null;
  license: string | null;
};

// How a catalogue reference asks to be shown (see the reference's settings).
export type CitationPresentation = {
  /** The title is plain text; the precise link has its own "Click here" line. */
  plainTitle: boolean;
  link: { url: string; label: string } | null;
  about: { url: string; label: string } | null;
};

export type IllustratedCitation = ProblemCitation & { image?: CitationImage; presentation?: CitationPresentation };

type ReferenceImageSource = {
  id: number;
  status: string;
  canonicalTitle?: string;
  url?: string | null;
  askCitationLink?: boolean;
  aboutUrl?: string | null;
  translations?: Array<CitationPresentationTexts & { language: string; displayTitle?: string | null }>;
  iconUrl: string | null;
  iconSize: number;
  imageAlt: string | null;
  imageCredit: string | null;
  imageCreditUrl: string | null;
  imageLicense: string | null;
};

function safeUrl(value: string | null | undefined) {
  try { return citationUrl(value ?? null); } catch { return null; }
}

function presentationFor(citation: ProblemCitation, reference: ReferenceImageSource, locale: "fr" | "en"): CitationPresentation | null {
  const aboutUrl = safeUrl(reference.aboutUrl);
  if (!reference.askCitationLink && !aboutUrl) return null;
  const texts = citationTextsFor(reference.translations, locale);
  const title = texts?.displayTitle || reference.canonicalTitle || citation.text;
  // A citation still pointing at the reference itself (older Phil Caldero
  // citations kept the channel URL) has no precise link of its own.
  const own = safeUrl(citation.url);
  const precise = own && own !== safeUrl(reference.url) && own !== aboutUrl ? own : null;
  return {
    plainTitle: Boolean(reference.askCitationLink),
    link: reference.askCitationLink && precise ? { url: precise, label: citationLinkLabelText(locale, texts) } : null,
    about: aboutUrl ? { url: aboutUrl, label: aboutLabelText(locale, title, texts) } : null
  };
}

// Only enrich citations already filtered for reader access. Media stays out of
// editable citation snapshots, history merges and bibliography exports.
export function withCitationImages(
  citations: ProblemCitation[],
  links: Array<{ reference: ReferenceImageSource | null }>,
  locale: "fr" | "en" = "fr"
): IllustratedCitation[] {
  const references = new Map(links.flatMap(({ reference }) => reference ? [[reference.id, reference] as const] : []));
  return citations.map(citation => {
    const reference = citation.referenceId === null ? undefined : references.get(citation.referenceId);
    if (!reference || reference.status !== "PUBLISHED") return citation;
    const presentation = presentationFor(citation, reference, locale);
    const url = safeUrl(reference.iconUrl);
    if (!url) return presentation ? { ...citation, presentation } : citation;
    return { ...citation, ...(presentation ? { presentation } : {}), image: {
      url,
      size: Math.max(24, Math.min(56, Number.isFinite(reference.iconSize) ? reference.iconSize : 40)),
      alt: reference.imageAlt ?? "",
      credit: reference.imageCredit,
      creditUrl: safeUrl(reference.imageCreditUrl),
      license: reference.imageLicense
    } };
  });
}
