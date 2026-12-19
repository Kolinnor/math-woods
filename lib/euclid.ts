import { presentationTargets, referencePartKey } from "./reference-parts.ts";

// The catalogue slug is shared by the work and its book presentations.
export const ELEMENTS_SLUG = "legacy-origin-51758a9b1e653ee7";

type Source = {
  referenceId: number | null;
  text: string;
  locator: string | null;
  note: string | null;
  page: { key: string } | null;
};

type Candidate = {
  id: number;
  slug: string;
  title: string;
  slugRedirects: { sourceSlug: string }[];
  libraryReferences: Source[];
};

export type Proposition = {
  book: number;
  number: number;
  slug: string;
  title: string;
  cites: string[];
};

export function bookNumber(value?: string | null) {
  const match = value?.match(/^book-([1-9]|1[0-3])$/);
  return match ? Number(match[1]) : null;
}

function bookIn(text: string) {
  const label = text.match(/\b(?:livre|book)\s+(?:\d+|[ivxlcdm]+)\b/i)?.[0];
  return label ? bookNumber(referencePartKey(label)) : null;
}

const elementsTitle = /^(?:euclide?\W+(?:les |the )?elements|(?:les |the )?elements (?:d['’]|of )?euclide?)\.?$/i;
const supplement = /^\s*[,.:–—-]?\s*(?:scolie|scholium|corollaire|corollary)\b/i;

// A locator takes precedence over commentary (which can mention other propositions).
// Older entries have only a plain-text source and a note, sometimes on two lines.
export function propositionNumber(source: Source, work: { id: number; canonicalTitle: string }) {
  const linked = source.referenceId === work.id;
  const title = source.text.normalize("NFD").replace(/\p{M}/gu, "").trim();
  if (!linked && (source.referenceId !== null || !elementsTitle.test(title))) return null;

  const passage = [source.locator, source.note].filter(Boolean).join(" ").trim();
  const match = /\b(?:proposition|prop\.?)\s*(\d{1,3})\b/i.exec(passage);
  if (!match || !Number(match[1]) || supplement.test(passage.slice(match.index + match[0].length))) return null;
  // The original record is titled "Éléments - Livre I". I.48 only says
  // "Livre - Proposition 48". Never infer a proposition from a problem's title.
  const book = bookIn(passage.slice(0, match.index)) ?? bookNumber(source.page?.key)
    ?? (linked && /^livre\s*[-–—]/i.test(passage) ? bookIn(work.canonicalTitle) : null);
  return book ? { book, number: Number(match[1]) } : null;
}

export function identifyPropositions(candidates: Candidate[], work: { id: number; canonicalTitle: string }) {
  const result = [];
  for (const problem of candidates) {
    const positions = problem.libraryReferences.flatMap(source => propositionNumber(source, work) ?? []);
    const first = positions[0];
    if (!first || positions.some(p => p.book !== first.book || p.number !== first.number)) continue;
    result.push({ ...first, problem });
  }
  return result.sort((a, b) => a.book - b.book || a.number - b.number);
}

export function connectPropositions(
  entries: ReturnType<typeof identifyPropositions>,
  proofs: { problemId: number; bodyHtml: string }[]
): Proposition[] {
  const targets = new Map<string, string>();
  const citations = new Map<number, Set<string>>();
  for (const { problem } of entries) {
    targets.set("/problems/" + problem.slug, problem.slug);
    for (const { sourceSlug } of problem.slugRedirects) targets.set("/problems/" + sourceSlug, problem.slug);
    citations.set(problem.id, new Set());
  }
  for (const proof of proofs) {
    const cites = citations.get(proof.problemId);
    if (!cites) continue;
    for (const path of presentationTargets(proof.bodyHtml)) {
      const slug = targets.get(path);
      if (slug) cites.add(slug);
    }
  }
  return entries.map(({ book, number, problem: { id, title, slug } }) => ({
    book, number, slug, title, cites: [...citations.get(id)!].filter(target => target !== slug)
  }));
}
