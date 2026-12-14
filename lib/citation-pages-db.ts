import type { Prisma } from "@prisma/client";
import type { ProblemCitation } from "./problem-citations.ts";
import { canUseModerationTools, type PermissionUser } from "./permissions.ts";

const published = { status: "PUBLISHED", searchable: true, mergedIntoId: null } as const;

export async function publishedCitationPages(tx: Prisma.TransactionClient, ids: number[]) {
  if (!ids.length) return [];
  return tx.libraryReferencePage.findMany({
    where: { referenceId: { in: ids }, reference: published },
    select: { id: true, key: true, referenceId: true, reference: { select: { slug: true, canonicalTitle: true } },
      translations: { select: { language: true, title: true } } },
    orderBy: { id: "asc" }
  });
}

type Existing = { citationKey: string; referenceId: number | null; pageId: number | null };
type Source = { id: number; workId: number | null; containerId: number | null };
export function pageSources(source: Source) {
  return [source.id, source.workId, source.containerId].filter((id): id is number => id !== null);
}

type CitationOwner = { kind: "problem" | "concept"; id?: number };

async function currentViewer() {
  const { getCurrentUser } = await import("./auth.ts");
  return getCurrentUser();
}

// An ordinary contributor translating a page can carry over its existing links.
// The browser's hidden fields alone never authorize a new link into the library.
async function siblingLinks(tx: Prisma.TransactionClient, owner: CitationOwner, links: ProblemCitation[]) {
  if (!owner.id) return [];
  const select = { citationKey: true, pageId: true, referenceId: true };
  const pageId = { in: links.map(c => c.pageId!) };
  if (owner.kind === "problem") {
    const { translationGroupId } = await tx.problem.findUniqueOrThrow({ where: { id: owner.id }, select: { translationGroupId: true } });
    return tx.problemLibraryReference.findMany({ where: { problemId: { not: owner.id }, problem: { translationGroupId }, pageId }, select });
  }
  const { translationGroupId } = await tx.concept.findUniqueOrThrow({ where: { id: owner.id }, select: { translationGroupId: true } });
  return tx.conceptLibraryReference.findMany({ where: { conceptId: { not: owner.id }, concept: { translationGroupId }, pageId }, select });
}

export async function validateCitationPages(tx: Prisma.TransactionClient, citations: ProblemCitation[],
  sources: Source[], existing: Existing[], owner: CitationOwner,
  viewer: () => Promise<PermissionUser | null> = currentViewer) {
  const known = (c: ProblemCitation, rows: Existing[]) => rows.some(prev =>
    prev.citationKey === c.citationKey && prev.pageId === c.pageId && prev.referenceId === c.referenceId);
  const links = citations.filter(c => c.pageId && !known(c, existing));
  if (!links.length) return;
  const user = await viewer();
  if (!user || !canUseModerationTools(user)) {
    const inherited = user ? await siblingLinks(tx, owner, links) : [];
    if (!links.every(c => known(c, inherited))) throw new Error("Invalid page for this reference.");
  }
  const pages = await tx.libraryReferencePage.findMany({
    where: { id: { in: links.map(c => c.pageId!) }, reference: published },
    select: { id: true, referenceId: true }
  });
  for (const link of links) {
    const source = sources.find(s => s.id === link.referenceId);
    if (!source || !pages.some(p => p.id === link.pageId && pageSources(source).includes(p.referenceId)))
      throw new Error("Invalid page for this reference.");
  }
}

export async function readerPageLinks(tx: Prisma.TransactionClient, viewer: { role: import("@prisma/client").Role; id: number } | null,
  citations: ProblemCitation[], language: string) {
  const linked = citations.filter(c => c.pageId && c.referenceId);
  if (!viewer || !canUseModerationTools(viewer) || !linked.length) return {};
  const pages = await tx.libraryReferencePage.findMany({
    where: { id: { in: linked.map(c => c.pageId!) }, reference: published },
    select: { id: true, key: true, reference: { select: { slug: true } },
      translations: { select: { language: true, title: true } } }
  });
  return Object.fromEntries(pages.flatMap(p => {
    const t = p.translations.find(t => t.language === language) ?? p.translations[0];
    return t ? [[p.id, { title: t.title, href: `/library/references/${p.reference.slug}?lang=${t.language}&part=${p.key}` }]] : [];
  }));
}
