import type { Prisma } from "@prisma/client";
import { optionalBoundedText } from "./content-limits.ts";
import { inspectBibtex, MAX_BIBTEX_LENGTH, validCitationKey } from "./reference-bibtex.ts";

export function readReferenceBibliography(form: FormData) {
  const locale = form.get("language") === "fr" ? "fr" : "en";
  const fields = Object.fromEntries((["edition", "volume", "translator", "editors", "journal", "issue", "pages"] as const).map(name => [name, optionalBoundedText(form.get(name), 1200, name)])) as Record<"edition" | "volume" | "translator" | "editors" | "journal" | "issue" | "pages", string | null>;
  const bibtex = optionalBoundedText(form.get("bibtex"), MAX_BIBTEX_LENGTH, "BibTeX");
  const report = inspectBibtex(bibtex ?? "", locale);
  let citationKey = optionalBoundedText(form.get("citationKey"), 240, "Citation key");
  if (report.errors.length) throw new Error(report.errors.join(" "));
  if (citationKey && !validCitationKey(citationKey)) throw new Error(locale === "fr" ? "La clé de citation doit utiliser des lettres sans accent, des chiffres, des tirets ou des points." : "The citation key must use unaccented letters, numbers, hyphens or dots.");
  citationKey ||= report.key;
  const collectionTitle = form.has("collectionTitle") ? optionalBoundedText(form.get("collectionTitle"), 160, "Collection") : undefined;
  return { ...fields, bibtex, citationKey, bibliographyVersion: 1, collectionTitle };
}

// Hold this lock until the write commits: two simultaneous links must not create a cycle.
export async function validateReferenceWork(tx: Prisma.TransactionClient, form: FormData, referenceType: string, id?: number) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('library-reference-works'))::text`;
  const current = id ? await tx.libraryReference.findUnique({ where: { id }, select: { workId: true, containerId: true } }) : null;
  const raw = String(form.get("workId") ?? "").trim();
  const workId = !form.has("workId") ? current?.workId ?? null : raw ? Number(raw) : null;
  const fr = form.get("language") === "fr";
  const error = () => new Error(fr ? "Choisissez une œuvre générale publiée, de type livre. Une édition ne peut pas contenir d’autres éditions." : "Choose a published general work of type book. An edition cannot contain other editions.");
  if (workId !== null && (!Number.isSafeInteger(workId) || workId < 1 || workId === id)) throw error();
  const children = id ? await tx.libraryReference.count({ where: { OR: [{ workId: id }, { containerId: id }] } }) : 0;
  if (children && (workId || referenceType !== "BOOK")) throw error();
  if (workId) {
    const work = await tx.libraryReference.findUnique({ where: { id: workId } });
    if (!work || work.workId || work.containerId || work.referenceType !== "BOOK" || referenceType !== "BOOK" || work.mergedIntoId || (workId !== current?.workId && (work.status !== "PUBLISHED" || !work.searchable))) throw error();
  }
  if ((workId || referenceType !== "ARTICLE") && (form.has("containerId") ? form.get("containerId") : current?.containerId)) throw error();
  return workId;
}

// Called after validateReferenceWork, under the same advisory lock. Contributions
// are independent articles with their own author, distinct from book editions.
export async function referenceContainer(tx: Prisma.TransactionClient, form: FormData, type: string, id?: number) {
  const value = String(form.get("containerId") ?? "").trim();
  if (!value) return null;
  const containerId = Number(value);
  const invalid = () => new Error(form.get("language") === "fr"
    ? "Choisissez un livre publié pour y rattacher un article." : "Choose a published book to link an article to it.");
  if (containerId === id || !Number.isInteger(containerId) || containerId < 1 || containerId > 2147483647 || type !== "ARTICLE") throw invalid();
  const parent = await tx.libraryReference.findUnique({ where: { id: containerId } });
  if (!parent || parent.referenceType !== "BOOK" || parent.workId || parent.containerId || parent.mergedIntoId) throw invalid();
  if (parent.status !== "PUBLISHED" || !parent.searchable) {
    if (!id || !await tx.libraryReference.findFirst({ where: { id, containerId } })) throw invalid();
  }
  return containerId;
}
