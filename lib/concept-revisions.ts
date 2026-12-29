import { conceptDomainCodes, parseConceptDomains } from "./concept-domains.ts";
import { parseConceptProofs, proofsMarkdown, type ConceptProof } from "./concept-proofs.ts";
import { additionalLinkLabels, parseAdditionalConceptNotations, parseAdditionalConceptSlugs } from "./additional-concept-links.ts";
import { contentHistory, HISTORY_FIELDS, type ContentHistory } from "./content-history.ts";
import { ConceptKind, ConceptStatus, type Prisma } from "@prisma/client";
import { parseConceptCitations } from "./concept-citations.ts";
import type { ProblemCitation } from "./problem-citations.ts";

export const conceptRevisionSnapshotInclude = {
  aliases: { orderBy: { aliasSlug: "asc" as const } },
  references: { orderBy: { position: "asc" as const } },
  libraryReferences: { orderBy: { position: "asc" as const } },
  practiceExercises: {
    orderBy: { position: "asc" as const },
    include: { problem: { select: { id: true, slug: true, title: true } } }
  }
} satisfies Prisma.ConceptInclude;

export type ConceptSnapshotSource = Prisma.ConceptGetPayload<{
  include: typeof conceptRevisionSnapshotInclude;
}>;

export type ConceptRevisionSnapshot = Partial<ContentHistory> & {
  schemaVersion: 1;
  title: string;
  language: string;
  bodyMarkdown: string;
  proofs?: ConceptProof[];
  additionalConceptSlugs?: string[];
  additionalConceptNotations?: Record<string, string>;
  domainCode: string;
  domainCodes?: string[];
  kind: ConceptKind;
  status: ConceptStatus;
  needsReviewAfterEdit: boolean;
  canAppearInConceptBrowser: boolean;
  translatedFromRevisionId: number | null;
  aliases: Array<{ alias: string; aliasSlug: string }>;
  references: Array<{ title: string; url: string | null; note: string | null }>;
  citations?: ProblemCitation[];
  practiceExercises: Array<{ id: number; slug: string; title: string }>;
};

export const CONCEPT_SNAPSHOT_FIELD_LABELS = {
  title: "title",
  language: "language",
  historyMarkdown: "history",
  historyEnabled: "history visibility",
  historySpoiler: "history spoilers",
  additionalConceptSlugs: "additional concept links",
  bodyMarkdown: "text",
  proofs: "proofs",
  domainCode: "primary domain",
  domainCodes: "domains",
  kind: "type",
  status: "status",
  needsReviewAfterEdit: "review state",
  canAppearInConceptBrowser: "browser visibility",
  translatedFromRevisionId: "translation freshness",
  aliases: "aliases",
  references: "references",
  citations: "bibliography",
  practiceExercises: "linked exercises"
} as const;

export type ConceptSnapshotField = keyof typeof CONCEPT_SNAPSHOT_FIELD_LABELS;
const CONCEPT_SNAPSHOT_FIELDS = Object.keys(CONCEPT_SNAPSHOT_FIELD_LABELS) as ConceptSnapshotField[];

function sameValue(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function buildConceptRevisionSnapshot(source: ConceptSnapshotSource): ConceptRevisionSnapshot {
  return {
    schemaVersion: 1,
    title: source.title,
    language: source.language,
    bodyMarkdown: source.bodyMarkdown,
    proofs: parseConceptProofs(source.proofs ?? []),
    additionalConceptSlugs: source.additionalConceptSlugs ?? [],
    additionalConceptNotations: parseAdditionalConceptNotations(source.additionalConceptNotations, source.additionalConceptSlugs ?? []),
    ...contentHistory(source),
    domainCode: source.domainCode,
    domainCodes: conceptDomainCodes(source),
    kind: source.kind,
    status: source.status,
    needsReviewAfterEdit: source.needsReviewAfterEdit,
    canAppearInConceptBrowser: source.canAppearInConceptBrowser,
    translatedFromRevisionId: source.translatedFromRevisionId,
    aliases: source.aliases.map(({ alias, aliasSlug }) => ({ alias, aliasSlug })),
    references: source.references.map(({ title, url, note }) => ({ title, url, note })),
    citations: parseConceptCitations(source.libraryReferences ?? []),
    practiceExercises: source.practiceExercises.map(({ problem }) => ({
      id: problem.id,
      slug: problem.slug,
      title: problem.title
    }))
  };
}

export function conceptRevisionSnapshotJson(snapshot: ConceptRevisionSnapshot): Prisma.InputJsonValue {
  return snapshot as unknown as Prisma.InputJsonValue;
}

export function parseConceptRevisionSnapshot(value: Prisma.JsonValue | null): ConceptRevisionSnapshot | null {
  if (!value || Array.isArray(value) || typeof value !== "object") return null;
  const candidate = { ...value } as Record<string, unknown>;
  if (candidate.schemaVersion !== 1) return null;
  if (
    typeof candidate.title !== "string" ||
    typeof candidate.language !== "string" ||
    typeof candidate.bodyMarkdown !== "string" ||
    typeof candidate.domainCode !== "string" ||
    !Object.values(ConceptKind).includes(candidate.kind as ConceptKind) ||
    !Object.values(ConceptStatus).includes(candidate.status as ConceptStatus) ||
    !Array.isArray(candidate.aliases) ||
    !Array.isArray(candidate.references) ||
    !Array.isArray(candidate.practiceExercises)
  ) {
    return null;
  }
  try { if (candidate.domainCodes !== undefined) candidate.domainCodes = parseConceptDomains(candidate.domainCodes); } catch { return null; }
  try { if (candidate.proofs !== undefined) candidate.proofs = parseConceptProofs(candidate.proofs); } catch { return null; }
  try {
    if (candidate.additionalConceptSlugs !== undefined) {
      const slugs = parseAdditionalConceptSlugs(candidate.additionalConceptSlugs);
      candidate.additionalConceptSlugs = slugs;
      candidate.additionalConceptNotations = parseAdditionalConceptNotations(candidate.additionalConceptNotations, slugs);
    }
  } catch { return null; }
  try { if (candidate.citations !== undefined) candidate.citations = parseConceptCitations(candidate.citations); }
  catch { return null; }
  return candidate as unknown as ConceptRevisionSnapshot;
}

export function changedConceptSnapshotFields(
  before: ConceptRevisionSnapshot,
  after: ConceptRevisionSnapshot
): ConceptSnapshotField[] {
  return CONCEPT_SNAPSHOT_FIELDS.filter((field) => {
    if (HISTORY_FIELDS.some(key => key === field) && (before[field] === undefined || after[field] === undefined)) return false;
    if (field === "domainCode" && before.domainCodes !== undefined && after.domainCodes !== undefined) return false;
    if (field === "domainCodes") return before.domainCodes !== undefined && after.domainCodes !== undefined && !sameValue(before.domainCodes, after.domainCodes);
    if (field === "proofs") return before.proofs !== undefined && after.proofs !== undefined && !sameValue(before.proofs, after.proofs);
    if (field === "additionalConceptSlugs") return !sameValue(additionalLinkLabels(before), additionalLinkLabels(after));
    if (field === "citations" && (before.citations === undefined || after.citations === undefined)) return false;
    if (field === "references" && before.citations !== undefined && after.citations !== undefined) return false;
    if (field === "practiceExercises") {
      return !sameValue(
        before.practiceExercises.map((exercise) => exercise.id),
        after.practiceExercises.map((exercise) => exercise.id)
      );
    }
    return !sameValue(before[field], after[field]);
  });
}

export function conceptRevisionAutomaticSummary(fields: ConceptSnapshotField[]) {
  const labels = fields.map((field) => CONCEPT_SNAPSHOT_FIELD_LABELS[field]);
  if (!labels.length) return "Concept saved without content changes";
  if (labels.length === 1) return `Updated ${labels[0]}`;
  return `Updated ${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

export function formatConceptSnapshotFieldValue(
  field: ConceptSnapshotField,
  value: ConceptRevisionSnapshot[ConceptSnapshotField]
) {
  if (field === "domainCodes") return (value as string[] | undefined)?.join(", ") || "None";
  if (field === "proofs") return proofsMarkdown(value ?? []) || "None";
  if (field === "additionalConceptSlugs") return (value as string[] | undefined)?.join(", ") || "None";
  if (field === "aliases") {
    return (value as ConceptRevisionSnapshot["aliases"]).map(({ alias }) => alias).join(", ") || "None";
  }
  if (field === "references") {
    return (value as ConceptRevisionSnapshot["references"]).map(({ title }) => title).join(", ") || "None";
  }
  if (field === "citations") return (value as ProblemCitation[] | undefined)?.map(c => [c.text, c.resourceTitle, c.locator, c.note, c.url].filter(Boolean).join(" — ")).join("; ") || "None";
  if (field === "practiceExercises") {
    return (value as ConceptRevisionSnapshot["practiceExercises"]).map(({ title }) => title).join(", ") || "None";
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value === null || value === "") return "None";
  return String(value);
}
