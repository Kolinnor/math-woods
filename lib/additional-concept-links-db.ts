import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parseAdditionalConceptNotations } from "./additional-concept-links.ts";
import { extractConceptReferences } from "./concept-link-references.ts";

// Resolve stored slugs through renames/merges and select the page's language.
export async function resolveAdditionalConceptLinks(slugs: string[], language: string, tx: Prisma.TransactionClient = prisma, notations?: unknown) {
  if (!slugs.length) return [];
  const labels = parseAdditionalConceptNotations(notations, slugs);
  const select = { id: true, slug: true, title: true, language: true, translationGroupId: true } as const;
  const [concepts, redirects] = await Promise.all([
    tx.concept.findMany({ where: { OR: [{ slug: { in: slugs } }, { aliases: { some: { aliasSlug: { in: slugs } } } }, { title: { in: slugs, mode: "insensitive" } }] }, select: { ...select, aliases: { select: { aliasSlug: true } } } }),
    tx.conceptRedirect.findMany({ where: { sourceSlug: { in: slugs } }, select: { sourceSlug: true, targetConcept: { select } } })
  ]);
  const matched = slugs.flatMap(slug => {
    const concept = redirects.find(row => row.sourceSlug === slug)?.targetConcept ?? concepts.find(row => row.slug === slug) ??
      concepts.find(row => row.language === language && row.aliases.some(alias => alias.aliasSlug === slug)) ??
      concepts.find(row => row.aliases.some(alias => alias.aliasSlug === slug)) ??
      concepts.find(row => row.title.toLowerCase() === slug.toLowerCase() && row.language === language) ??
      concepts.find(row => row.title.toLowerCase() === slug.toLowerCase());
    return concept ? [{ concept, slug }] : [];
  });
  const translations = await tx.concept.findMany({ where: { translationGroupId: { in: matched.map(({ concept }) => concept.translationGroupId) }, language }, select });
  const result = new Map<string, typeof translations[number] & { notation?: string }>();
  for (const { concept, slug } of matched) {
    const localized = translations.find(candidate => candidate.translationGroupId === concept.translationGroupId) ?? concept;
    const existing = result.get(localized.translationGroupId);
    if (!existing?.notation) result.set(localized.translationGroupId, {
      ...localized, ...(Object.hasOwn(labels, slug) ? { notation: labels[slug] } : {})
    });
  }
  return [...result.values()];
}

export async function uncitedAdditionalConceptLinks(slugs: string[], markdown: string, language: string, tx: Prisma.TransactionClient = prisma, notations?: unknown) {
  if (!slugs.length) return [];
  const references = extractConceptReferences(markdown);
  const [additional, cited] = await Promise.all([
    resolveAdditionalConceptLinks(slugs, language, tx, notations),
    resolveAdditionalConceptLinks([...new Set(references.flatMap(link => [link.targetSlug, link.target]))], language, tx)
  ]);
  const citedGroups = new Set(cited.map(row => row.translationGroupId));
  return additional.filter(row => !citedGroups.has(row.translationGroupId));
}
