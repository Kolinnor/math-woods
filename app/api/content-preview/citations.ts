import { citationSources } from "@/lib/citation-resources-db";
import { prisma } from "@/lib/db";
import { isVerifiedContributor, type PermissionUser } from "@/lib/permissions";
import type { ProblemCitation } from "@/lib/problem-citations";

// Use the same public metadata and permissions as the catalogue picker.
export async function previewLinkedCitations(citations: ProblemCitation[], user: PermissionUser) {
  if (!isVerifiedContributor(user)) return citations;
  const ids = citations.flatMap(c => c.referenceId ? [c.referenceId] : []);
  const sources = await citationSources(prisma, ids);
  return citations.map(c => c.referenceId && sources[c.referenceId]
    ? { ...c, source: sources[c.referenceId] } : c);
}
