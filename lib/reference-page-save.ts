import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { canEditLibraryReference, canViewLibraryEntry, canUseModerationTools, type PermissionUser } from "./permissions.ts";
import { referencePartKey, referenceParts, splitReferencePart } from "./reference-parts.ts";
import { CONTENT_LIMITS } from "./content-limits.ts";

export class ReferencePageError extends Error {}

export type PageInput = {
  key: string | null; version: number; language: "fr" | "en"; title: string; markdown: string;
  sourceVersion: string | null; transfer: boolean;
};

export async function saveReferencePage(tx: Prisma.TransactionClient, referenceId: number, actor: PermissionUser,
  input: PageInput, render: (markdown: string) => Promise<string>, fr: boolean) {
  const { language, version } = input;
  const title = input.title.trim();
  let markdown = input.markdown;
  const invalid = (message: string, english: string) => new ReferencePageError(fr ? message : english);
  const stale = invalid("Cette page a changé. Copiez votre texte avant de la recharger.", "This page has changed. Copy your text before reloading.");
  if (!canUseModerationTools(actor)) throw invalid("Accès refusé.", "Access denied.");
  if (!title || title.length > CONTENT_LIMITS.title || /[\r\n]/.test(title) || !markdown.trim() || markdown.length > CONTENT_LIMITS.markdown)
    throw invalid("Indiquez un titre et un texte dans les limites indiquées.", "Enter a title and text within the indicated limits.");
  if (!["fr", "en"].includes(language) || !Number.isSafeInteger(version) || version < 0) throw stale;

  // Serialize changes to the contents while allowing independent page versions.
  await tx.$queryRaw`SELECT id FROM "LibraryReference" WHERE id = ${referenceId} FOR UPDATE`;
  const book = await tx.libraryReference.findUnique({
    where: { id: referenceId },
    select: { slug: true, canonicalTitle: true, status: true, createdById: true, mergedIntoId: true,
      translations: { where: { language }, select: { descriptionMarkdown: true, updatedAt: true } } }
  });
  if (!book || book.mergedIntoId || !canViewLibraryEntry(actor, book) || !canEditLibraryReference(actor, book))
    throw invalid("Vous ne pouvez pas modifier cette fiche.", "You cannot edit this record.");

  const source = book.translations[0];
  const embedded = referenceParts(source?.descriptionMarkdown ?? "", [], fr).parts;
  const numberKey = referencePartKey(title);
  const key = input.key || numberKey || "page-" + randomUUID();
  const page = await tx.libraryReferencePage.findUnique({
    where: { referenceId_key: { referenceId, key } },
    include: { translations: { where: { language } } }
  });
  const previous = page?.translations[0];
  if ((previous?.version ?? 0) !== version) throw stale;
  const section = embedded.find(part => part.key === key);
  if (input.key && !page && !section && !/^(?:book|chapter)-[1-9]\d{0,3}$/.test(key)) throw stale;
  const conflict = invalid("Cette partie existe déjà dans le sommaire. Ouvrez-la pour la modifier.", "This part already exists in the contents. Open it to edit it.");
  if ((!input.key && (page || section)) || embedded.some(p => p.key !== key && p.key === numberKey)) throw conflict;
  const siblings = await tx.libraryReferencePage.findMany({ where: { referenceId, key: { not: key } },
    select: { key: true, translations: { where: { language }, select: { title: true } } } });
  if (siblings.some(p => p.key === numberKey || p.translations.some(t => t.title.localeCompare(title, language, { sensitivity: "base" }) === 0))) throw conflict;
  if (Boolean(section) !== input.transfer || (section && source.updatedAt.toISOString() !== input.sourceVersion)) throw stale;
  if (previous && previous.title === title && previous.markdown === markdown)
    return { book, key, changed: false };

  if (section) {
    // The full old presentation is retained in history, including heading, whitespace and attribution.
    const split = splitReferencePart(source.descriptionMarkdown, key);
    if (!split || previous) throw conflict;
    // CodeMirror normalizes CRLF. An unchanged transfer keeps the source verbatim.
    if (markdown === split.markdown.replace(/\r\n?/g, "\n")) markdown = split.markdown;
    const result = await tx.libraryReferenceTranslation.updateMany({
      where: { referenceId, language, updatedAt: source.updatedAt },
      data: { descriptionMarkdown: split.rest, descriptionHtml: await render(split.rest) }
    });
    if (result.count !== 1) throw stale;
    await tx.libraryReferencePresentationRevision.create({ data: {
      referenceId, language, editedById: actor.id, previousMarkdown: source.descriptionMarkdown, markdown: split.rest
    } });
  }
  const pageId = page?.id ?? (await tx.libraryReferencePage.create({ data: { referenceId, key } })).id;
  const data = { title, markdown, html: await render(markdown) };
  if (previous) {
    const result = await tx.libraryReferencePageTranslation.updateMany({
      where: { pageId, language, version }, data: { ...data, version: { increment: 1 } }
    });
    if (result.count !== 1) throw stale;
  } else {
    await tx.libraryReferencePageTranslation.create({ data: { pageId, language, ...data } });
  }
  await tx.libraryReferencePresentationRevision.create({ data: {
    referenceId, pageId, language, title, markdown, editedById: actor.id,
    previousTitle: previous?.title ?? section?.title ?? null, previousMarkdown: previous?.markdown ?? section?.markdown ?? null
  } });
  await tx.libraryReference.update({ where: { id: referenceId }, data: {
    reviewedAt: null, reviewedById: null,
    contributions: { upsert: { where: { referenceId_userId: { referenceId, userId: actor.id } },
      create: { userId: actor.id, edited: true }, update: { edited: true } } }
  } });
  return { book, key, changed: true };
}
