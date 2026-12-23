import type { Prisma } from "@prisma/client";
import { domainCodeAliases, PROBLEM_DOMAINS } from "./domains.ts";

export const problemProgressSelect = {
  translationGroupId: true,
  isExercise: true,
  domain: true,
  // Keep hidden rows so they cannot trigger the legacy fallback.
  domains: { select: { mscCode: true, spoiler: true } }
} as const satisfies Prisma.ProblemSelect;

type ProgressProblem = Prisma.ProblemGetPayload<{ select: typeof problemProgressSelect }>;
export type ProgressEntry = { done: number; total: number; problems: number; exercises: number };

// Use the same aliases (including subdomains) as the catalogue's domain filter.
const parentByCode = new Map(PROBLEM_DOMAINS.flatMap(parent =>
  domainCodeAliases(parent.value).map(code => [code, parent.value] as const)
));

export function buildProblemProgress(
  problems: ProgressProblem[],
  solvedGroupIds: ReadonlySet<string>,
  includeSpoilers = false
) {
  const seen = new Map<string, Set<string>>();
  const byDomain: Record<string, ProgressEntry> = {};
  let done = 0;

  for (const problem of problems) {
    const { translationGroupId, domains } = problem;
    const solved = solvedGroupIds.has(translationGroupId);
    let counted = seen.get(translationGroupId);
    if (!counted) {
      counted = new Set();
      seen.set(translationGroupId, counted);
      if (solved) done++;
    }

    // Only problems with no domain records use the old single domain column.
    const codes = domains.length
      ? domains.filter(item => includeSpoilers || !item.spoiler).map(item => item.mscCode)
      : [problem.domain];
    for (const code of codes) {
      const parent = parentByCode.get(code);
      if (!parent || counted.has(parent)) continue;
      counted.add(parent);
      const entry = byDomain[parent] ??= { done: 0, total: 0, problems: 0, exercises: 0 };
      entry.total++;
      if (solved) entry.done++;
      if (problem.isExercise) entry.exercises++;
      else entry.problems++;
    }
  }

  return { byDomain, done, total: seen.size };
}
