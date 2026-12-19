import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { replaceEmbeddedBody, saveReferencePage } from "../lib/reference-page-save.ts";
import { embeddedText, overviewSource, referenceParts } from "../lib/reference-parts.ts";

const original = "Avant.\r\n\r\n## Livre I\r\n\r\nLe texte original.\r\n\r\n## Sources\r\nUne source.";
test("the overview leaves trailing chapters untouched, without guessing where interleaved notes belong", () => {
  const edit = text => overviewSource(text, referenceParts(text, [], true));
  assert.equal(edit(original).includesParts, true);
  assert.equal(edit(original).text, original);
  const chapters = "## Livre I\nA\n## Livre II\nB";
  assert.deepEqual(edit(chapters), { text: "", suffix: chapters, includesParts: false });
  assert.equal(edit("Intro\n\n"+chapters).suffix, "\n\n"+chapters);
  assert.equal(embeddedText("\n\n    code\n"), "    code");
});
test("editing one embedded section never moves adjacent headings or consumes a neighbouring section", () => {
  assert.equal(replaceEmbeddedBody(original, "book-1", "Correction.\n### Détail"),
    original.replace("Le texte original.", "Correction.\r\n### Détail"));
  for (const body of ["## Livre II\nTexte", "~~~\nTexte", "## Conclusion"]) {
    assert.equal(replaceEmbeddedBody(original, "book-1", body), null);
  }
  assert.equal(replaceEmbeddedBody(original, "book-4", "Texte"), null);
  assert.equal(replaceEmbeddedBody(original + "\n## Livre 1\nAutre", "book-1", "Texte"), null);
});

const connection = process.env.CITATION_TEST_DATABASE_URL;
test("overview and embedded edits respect permissions, history, translations and stale drafts", { skip: !connection }, async () => {
  const url = new URL(connection);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55436");
  const db = new PrismaClient({ datasourceUrl: connection });
  const slug = "summary-" + randomUUID();
  const rollback = new Error("Discard the fixture");
  try {
    await assert.rejects(db.$transaction(async tx => {
      const actor = await tx.user.create({ data: { username: slug, profileSlug: slug, role: "MODERATOR" } });
      const book = await tx.libraryReference.create({ data: {
        slug, dedupeKey: slug, canonicalTitle: "Éléments", referenceType: "BOOK", status: "PUBLISHED",
        authors: "Euclide", publisher: "Éditeur", reviewedAt: new Date(),
        translations: { create: { language: "fr", displayTitle: "Les Éléments", descriptionMarkdown: original } }
      } });
      const referenceId = book.id;
      const source = () => tx.libraryReferenceTranslation.findFirstOrThrow({ where: { referenceId, language: "fr" } });
      const sourceVersion = (await source()).updatedAt.toISOString();
      const save = (changes, user = actor) => saveReferencePage(tx, referenceId, user, {
        presentation: true, sourceVersion, key: "book-1", title: "", language: "fr", version: 0,
        markdown: "Corrigé.", transfer: false, ...changes
      }, async text => "<p>" + text + "</p>", true);
      await assert.rejects(save({}, { ...actor, role: "USER" }), /Accès refusé/);
      await assert.rejects(save({ sourceVersion: null }), /changé/);
      await assert.rejects(save({ transfer: true }), /changé/);
      assert.equal((await save({ markdown: "Le texte original." })).changed, false);
      await save({});
      const french = await source();
      assert.equal(french.descriptionMarkdown, original.replace("Le texte original.", "Corrigé."));
      assert.equal(french.displayTitle, "Les Éléments");
      assert.equal(await tx.libraryReferencePage.count({ where: { referenceId } }), 0);
      const revision = await tx.libraryReferencePresentationRevision.findFirstOrThrow({ where: { referenceId } });
      assert.equal(revision.previousMarkdown, original);
      assert.equal(revision.editedById, actor.id);
      assert.equal(revision.pageId, null);
      await save({ key: null, language: "en", sourceVersion: null, markdown: "The Elements." });
      assert.deepEqual(await source(), french);
      const updated = await tx.libraryReference.findUniqueOrThrow({ where: { id: referenceId } });
      for (const key of ["authors", "publisher", "canonicalTitle", "status", "slug"]) assert.equal(updated[key], book[key]);
      assert.equal(updated.reviewedAt, null);
      await save({ key: null, presentation: false, sourceVersion: null, title: "Livre II", markdown: "Géométrie." });
      await assert.rejects(save({ key: null, sourceVersion: french.updatedAt.toISOString(), markdown: "## Livre II\nBis" }), /existe déjà/);
      throw rollback;
    }), error => error === rollback);
  } finally { await db.$disconnect(); }
});
