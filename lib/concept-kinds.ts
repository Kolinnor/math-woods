import type { ConceptKind } from "@prisma/client";

// The map transmits these indexes to the browser. Append new kinds at the end.
export const CONCEPT_KINDS = [
  "DEFINITION",
  "THEOREM",
  "INTUITIVE_NOTION",
  "NOTATION",
  "DOMAIN"
] as const satisfies readonly ConceptKind[];

export function parseConceptKind(value: unknown, fallback: ConceptKind = "DEFINITION"): ConceptKind {
  return CONCEPT_KINDS.find((kind) => kind === value) ?? fallback;
}
