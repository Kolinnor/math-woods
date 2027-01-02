import { SELECTABLE_PROBLEM_DOMAINS, parentProblemDomainForCode } from "./domains.ts";
import { parseProblemDifficulty } from "./problems.ts";

export type ProblemCreateMissingField = "difficulty" | "domain";

export class ProblemClassificationError extends Error {
  readonly missingFields: ProblemCreateMissingField[];
  constructor(missingFields: ProblemCreateMissingField[]) {
    super("Missing or invalid difficulty or domain.");
    this.name = "ProblemClassificationError";
    this.missingFields = missingFields;
  }
}

/** Validate explicit choices before creation. Unknown codes and the retired Other domain are refused. */
export function assertProblemClassification(form: FormData) {
  const missing: ProblemCreateMissingField[] = [];
  if (parseProblemDifficulty(form.get("difficulty")) === null) missing.push("difficulty");
  const values = form.getAll("domains");
  const selectable = (value: string) => {
    const parent = parentProblemDomainForCode(value);
    return Boolean(parent && SELECTABLE_PROBLEM_DOMAINS.includes(parent));
  };
  if (!values.length || values.some(value => typeof value !== "string" || !selectable(value))) missing.push("domain");
  if (missing.length) throw new ProblemClassificationError(missing);
}
