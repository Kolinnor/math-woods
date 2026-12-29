import { LibraryReferenceRole } from "@prisma/client";

export type ProblemCitation = {
  citationKey: string;
  referenceId: number | null;
  pageId?: number | null;
  text: string;
  resourceTitle?: string | null;
  url: string | null;
  locator: string | null;
  note: string | null;
  role: LibraryReferenceRole;
  isPrimary: boolean;
  spoiler: boolean;
};

export const MAX_PROBLEM_CITATIONS = 20;
export const MAX_RESOURCE_TITLE = 500;

export function citationUrl(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > 2000) throw new Error("Invalid reference URL.");
  const url = new URL(value.trim());
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid reference URL.");
  return url.href;
}

function textField(value: unknown, max: number, required = false): string | null {
  if (value === null || value === undefined) value = "";
  if (typeof value !== "string" || value.length > max) throw new Error("Reference text is too long or invalid.");
  const text = value.trim();
  if (required && !text) throw new Error("A reference needs a title or text.");
  return text || null;
}

// A passage and a bibliographic identity have different lifetimes.
export function samePassage(a: ProblemCitation, b: ProblemCitation) {
  return a.referenceId !== null && a.referenceId === b.referenceId &&
    (a.resourceTitle?.trim() || null) === (b.resourceTitle?.trim() || null) &&
    (a.locator?.trim() || null) === (b.locator?.trim() || null) &&
    (a.note?.trim() || null) === (b.note?.trim() || null) && a.url === b.url;
}

export function parseProblemCitations(value: unknown, draft = false): ProblemCitation[] {
  if (!Array.isArray(value) || value.length > MAX_PROBLEM_CITATIONS) throw new Error("Invalid references (maximum 20).");
  const keys = new Set<string>();
  const references: ProblemCitation[] = [];
  return value.map((raw) => {
    if (!raw || typeof raw !== "object") throw new Error("Invalid reference.");
    const key = textField(raw.citationKey, 100, true)!;
    if (!/^[a-zA-Z0-9_-]+$/.test(key) || keys.has(key)) throw new Error("Invalid or duplicate citation key.");
    keys.add(key);
    const referenceId = raw.referenceId ?? null;
    if (referenceId !== null) {
      if (!Number.isSafeInteger(referenceId) || referenceId <= 0) throw new Error("Invalid or duplicate reference.");
    }
    const pageId = referenceId === null ? null : raw.pageId;
    if (pageId != null && (!Number.isSafeInteger(pageId) || pageId < 1 || pageId > 2147483647)) {
      throw new Error("Invalid presentation page.");
    }
    if (!Object.values(LibraryReferenceRole).includes(raw.role)) throw new Error("Invalid reference role.");
    const resourceTitle = textField(raw.resourceTitle, MAX_RESOURCE_TITLE);
    const citation = {
      citationKey: key, referenceId, ...(pageId != null ? { pageId } : {}),
      text: textField(raw.text, 2000, true)!,
      ...(resourceTitle ? { resourceTitle } : {}),
      url: citationUrl(raw.url),
      locator: textField(raw.locator, 1000),
      note: textField(raw.note, 8000),
      role: raw.role, isPrimary: raw.isPrimary === true, spoiler: raw.spoiler === true
    };
    if (!draft && references.some(r => samePassage(r, citation))) throw new Error("Duplicate passage.");
    references.push(citation);
    return citation;
  });
}

export function submittedProblemCitations(form: FormData): ProblemCitation[] | undefined {
  if (!form.has("problemCitations")) return undefined;
  const raw = form.get("problemCitations");
  if (typeof raw !== "string" || raw.length > 300000) throw new Error("Invalid references.");
  return parseProblemCitations(JSON.parse(raw));
}

export function citationText(citation: Pick<ProblemCitation, "text" | "resourceTitle" | "locator">) {
  return [citation.text, citation.resourceTitle, citation.locator].filter(Boolean).join(" — ");
}

export function citationAdditionalDetails(citation: Pick<ProblemCitation, "locator" | "note" | "url">) {
  return [citation.locator, citation.note, citation.url].filter(Boolean).join("\n\n");
}

export function visibleProblemCitations(citations: ProblemCitation[], canReveal: boolean) {
  return citations.filter((citation) => canReveal || !citation.spoiler);
}

export function preserveHiddenCitations(current: ProblemCitation[], submitted: ProblemCitation[], canReveal: boolean) {
  if (canReveal) return submitted;
  const hidden = current.filter((item) => item.spoiler);
  if (submitted.some((item) => hidden.some((protectedItem) =>
    item.citationKey === protectedItem.citationKey || samePassage(item, protectedItem)))) {
    throw new Error("This reference cannot be modified before solving the problem.");
  }
  return [...submitted, ...hidden];
}

// Missing citations in a pre-citation snapshot mean unknown, never an empty list.
export function mergeProblemCitations(
  base: ProblemCitation[] | undefined, current: ProblemCitation[] | undefined, submitted: ProblemCitation[] | undefined
) {
  if (submitted === undefined) return { merged: current, conflict: false };
  if (base === undefined) return { merged: submitted, conflict: current !== undefined && JSON.stringify(current) !== JSON.stringify(submitted) };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (same(base, submitted)) return { merged: current, conflict: false };
  return { merged: submitted, conflict: !same(base, current) && !same(current, submitted) };
}

export function translatedProblemCitations(base: ProblemCitation[], next: ProblemCitation[], translated: ProblemCitation[]) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const shared = ["referenceId", "pageId", "resourceTitle", "locator", "url", "role", "spoiler", "isPrimary"] as const;
  const baseKeys = new Set(base.map(item => item.citationKey));
  const translatedKeys = new Set(translated.map(item => item.citationKey));
  const result = translated.flatMap((citation) => {
    // Older translations sometimes used different keys. Match by reference only
    // when the pairing is unambiguous in both languages.
    const candidates = base.filter(item => item.referenceId !== null && item.referenceId === citation.referenceId &&
      !translatedKeys.has(item.citationKey));
    const remaining = translated.filter(item => item.referenceId === citation.referenceId && !baseKeys.has(item.citationKey));
    const original = base.find(item => item.citationKey === citation.citationKey) ??
      (candidates.length === 1 && remaining.length === 1 ? candidates[0] : candidates.find(item => samePassage(item, citation)));
    if (!original || original.referenceId === null) return [citation];
    const updated = next.find((item) => item.citationKey === original.citationKey);
    if (!updated) return shared.every((field) => same(citation[field], original[field])) && citation.note === original.note && citation.text === original.text ? [] : [citation];
    const copy = { ...citation };
    for (const field of shared) {
      if (same(citation[field], original[field])) (copy as Record<string, unknown>)[field] = updated[field];
    }
    if (!copy.pageId || copy.referenceId !== updated.referenceId) delete copy.pageId;
    if (!copy.resourceTitle) delete copy.resourceTitle;
    if (citation.text === original.text) copy.text = updated.text;
    if (citation.note === original.note) copy.note = updated.note;
    return [copy];
  });
  for (const citation of next) {
    if (citation.referenceId !== null && !base.some((item) => item.citationKey === citation.citationKey) && !result.some(item => item.citationKey === citation.citationKey || samePassage(item, citation))) result.push(citation);
  }
  return result;
}
