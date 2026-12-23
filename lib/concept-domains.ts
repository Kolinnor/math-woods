import type { Prisma } from "@prisma/client";
import { coarseDomainForCode, domainCodeAliases, parseDomainCode, parentProblemDomainForCode } from "./domains.ts";
import { MAX_PROBLEM_DOMAINS } from "./problem-domains.ts";

export const MAX_CONCEPT_DOMAINS = MAX_PROBLEM_DOMAINS;
export type ConceptDomains = { domainCode: string; domainCodes?: readonly string[] };

export class ConceptDomainsValidationError extends Error {
  constructor() { super("Choose between one and three concept domains."); }
}

export function parseConceptDomains(values: unknown): string[] {
  if (!Array.isArray(values) || values.length > 30 || values.some(v => typeof v !== "string" || v.length > 160)) throw new ConceptDomainsValidationError();
  const codes = [...new Set(values.map(value => parseDomainCode(value)))];
  if (!codes.length || codes.length > MAX_CONCEPT_DOMAINS) throw new ConceptDomainsValidationError();
  return codes;
}

/** Keep the existing primary code authoritative for legacy rows and snapshots. */
export function conceptDomainCodes(source: ConceptDomains): string[] {
  return [...new Set([source.domainCode, ...(source.domainCodes ?? [])].map(code => parseDomainCode(code)))];
}

export function conceptDomainData(codes: string[]) {
  const domainCodes = parseConceptDomains(codes);
  return { domainCodes, domainCode: domainCodes[0], domain: coarseDomainForCode(domainCodes[0]) };
}

// Require a real choice on creation and quick classification. Legacy edits
// may omit the picker and must keep their previous classification.
export function requiredConceptDomains(form: FormData) {
  const values = form.has("domains") ? form.getAll("domains") : form.getAll("domain");
  if (values.some(value => typeof value !== "string" || !parentProblemDomainForCode(value))) {
    throw new ConceptDomainsValidationError();
  }
  const codes = parseConceptDomains(values);
  if (codes.length > 1 && codes.includes("other")) throw new ConceptDomainsValidationError();
  return codes;
}

const unclassifiedCodes = new Set(domainCodeAliases("other"));

export function isUnclassifiedConcept(source: ConceptDomains) {
  return [source.domainCode, ...(source.domainCodes ?? [])].every(code => unclassifiedCodes.has(code));
}

export function submittedConceptDomains(form: FormData, existing?: ConceptDomains) {
  if (form.has("domains")) return parseConceptDomains(form.getAll("domains"));
  const previous = existing ? conceptDomainCodes(existing) : [];
  // An older form only edits the primary domain; it must not erase secondary ones.
  if (form.has("domain")) return parseConceptDomains([String(form.get("domain")), ...previous.slice(1)]);
  return previous.length ? previous : ["other"];
}

export function conceptDomainWhere(code: string): Prisma.ConceptWhereInput {
  const aliases = domainCodeAliases(code);
  const coarse = coarseDomainForCode(code);
  return { OR: [
    { domainCode: { in: aliases } },
    { domainCodes: { hasSome: aliases } },
    // A broad enum can represent several distinct domains. Only fall back to
    // its original parent for legacy rows that have no explicit classification.
    ...(parentProblemDomainForCode(coarse)?.value === code
      ? [{ domain: coarse, domainCode: "other", domainCodes: { isEmpty: true } }]
      : [])
  ] };
}
