import type { Prisma } from "@prisma/client";
import { parse } from "@retorquere/bibtex-parser";
import type { ProblemCitation } from "./problem-citations.ts";
import { citationLinks, isCollection } from "./citation-resources.ts";
import { exportReferenceBibtex, generatedBibtex, upgradeLegacyBibliography, type BibliographicReference } from "./reference-bibtex.ts";

type Page = { type: "problem" | "concept"; slug: string; title: string; language: string };
export function publicBibliographyRecord(reference: BibliographicReference) {
  const r = upgradeLegacyBibliography(reference);
  return { slug: r.slug, type: r.referenceType, title: r.canonicalTitle, authors: r.authors ?? null, editors: r.editors ?? null,
    collectionTitle: r.collectionTitle ?? null,
    containerTitle: r.container?.status === "PUBLISHED" && r.container.searchable && !r.container.mergedIntoId ? r.container.canonicalTitle : null,
    publisher: r.publisher ?? null, year: r.year ?? null, yearLabel: r.yearLabel ?? null, edition: r.edition ?? null,
    volume: r.volume ?? null, translator: r.translator ?? null, journal: r.journal ?? null, issue: r.issue ?? null,
    pages: r.pages ?? null, url: r.url ?? null, doi: r.doi ?? null, isbn: r.isbn ?? null, citationKey: r.citationKey || `mw-${r.id ?? r.slug}`,
    bibtex: generatedBibtex(r) };
}

// The caller must check page access and filter spoilers BEFORE invoking this helper.
export async function pageBibliographyResponse(db: Prisma.TransactionClient, page: Page, citations: ProblemCitation[], format: "json" | "bibtex", excludedReferenceIds: number[] = []) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const records = await db.libraryReference.findMany({ include: { container: { select: { canonicalTitle: true, status: true, searchable: true, mergedIntoId: true } } }, where: { id: { in: citations.flatMap(c => c.referenceId === null ? [] : [c.referenceId]) }, status: "PUBLISHED", searchable: true, mergedIntoId: null } });
  const entries = citations.map(citation => {
    const record = records.find(r => r.id === citation.referenceId);
    return { citation, record };
  });
  const filename = `${page.type}-${page.slug.replace(/[^a-zA-Z0-9_-]/g, "-")}-references`;
  try {
    if (format === "json") {
      const payload = { schemaVersion: 1, page, references: entries.map(({ citation: c, record }) => ({ key: c.citationKey, text: c.text, resourceTitle: c.resourceTitle, url: c.url, locator: c.locator, note: c.note, role: c.role, bibliography: record ? publicBibliographyRecord(record) : null })) };
      return new Response(JSON.stringify(payload, null, 2), { headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}.json"` } });
    }
    // Keep passages together, but don't collapse distinct videos into their shared channel.
    const bibliography: BibliographicReference[] = [];
    const linked = new Map<string, BibliographicReference>();
    for (const { citation: c, record } of entries) {
      const note = [c.resourceTitle, c.locator, c.note, record && c.url !== record.url ? c.url : null].filter(Boolean).join("; ");
      if (!record) {
        bibliography.push({ slug: c.citationKey, citationKey: `mw-free-${c.citationKey}`, canonicalTitle: "",
          referenceType: "OTHER", freeText: c.text, url: c.url, citationNote: note });
        continue;
      }
      const { direct, videoId } = citationLinks(c, record);
      const specific = isCollection(record) && (direct || c.resourceTitle);
      const identity = specific
        ? JSON.stringify([record.id, videoId ? "youtube" : direct ? "url" : "title", videoId || direct || c.resourceTitle])
        : String(record.id);
      const existing = linked.get(identity);
      if (existing) {
        const detail = specific ? [c.locator, c.note, direct !== existing.url ? direct : null].filter(Boolean).join("; ") : note;
        if (specific && !existing.canonicalTitle && c.resourceTitle) existing.canonicalTitle = c.resourceTitle;
        existing.citationNote = [existing.citationNote, detail].filter(Boolean).join(" / ");
      } else {
        const item: BibliographicReference = specific ? {
          slug: c.citationKey, citationKey: "mw-resource-" + c.citationKey, referenceType: "OTHER",
          canonicalTitle: c.resourceTitle || "", url: direct,
          citationNote: [c.text, c.locator, c.note].filter(Boolean).join("; ")
        } : { ...record, citationNote: note };
        linked.set(identity, item);
        bibliography.push(item);
      }
    }
    // Export only dependencies required by this page, and only published metadata.
    const known = new Set(bibliography.map(r => (r.citationKey || `mw-${r.id ?? r.slug}`).toLowerCase()));
    for (let index = 0; index < bibliography.length; index++) {
      if (bibliography.length > 100) throw new Error("Too many bibliography dependencies.");
      const fields = parse(generatedBibtex(bibliography[index]), { raw: true, unsupported: "ignore" }).entries[0].fields;
      const needed = [fields.crossref, fields.xdata].filter((value): value is string => typeof value === "string").flatMap(value => value.split(",").map(key => key.trim())).filter(key => !known.has(key.toLowerCase()));
      for (const key of needed) {
        if (known.has(key.toLowerCase())) continue;
        const dependency = await db.libraryReference.findFirst({ where: { id: { notIn: excludedReferenceIds }, citationKey: { equals: key, mode: "insensitive" }, status: "PUBLISHED", searchable: true, mergedIntoId: null } });
        if (!dependency) throw new Error("A bibliography dependency is unavailable. Please ask for the reference record to be corrected.");
        known.add(key.toLowerCase()); bibliography.push(dependency);
      }
    }
    return new Response(exportReferenceBibtex(bibliography), { headers: { ...headers, "Content-Type": "application/x-bibtex; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}.bib"` } });
  } catch {
    return Response.json({ error: page.language === "fr" ? "Une fiche bibliographique doit être corrigée avant cet export. Les références restent consultables sur la page." : "A bibliography record needs correction before export. References remain readable on the page." }, { status: 422, headers });
  }
}
