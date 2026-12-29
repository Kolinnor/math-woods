import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { connectPropositions, identifyPropositions, propositionNumber } from "../lib/euclid.ts";
import { matchingProblemReferences } from "../lib/problem-reference-search.ts";
import { referenceRepairRevision } from "../lib/revision-groups.ts";
import { referencePartKey } from "../lib/reference-parts.ts";
import { normalizeEuclid, normalizeReferences, problemIds } from "../scripts/normalize-problem-references-20261221.mjs";

const work = { id: 16, canonicalTitle: "Éléments - Livre I" };
const problem = { id: 918, language: "fr", author: { profileSlug: "goldfinch" } };
const row = { referenceId: null, text: "Euclide — Éléments", citationKey: "stable-key",
  locator: null, note: "Livre 1 - Proposition 28", role: "SOURCE", spoiler: false };

test("repair keeps the citation identity and only transposes a standalone passage", () => {
  assert.deepEqual(normalizeEuclid(problem, row, work), {
    ...row, referenceId: 16, locator: "Livre I - Proposition 28", note: null
  });
  for (const patch of [{ note: "Livre I - Proposition 28. Commentaire." }, { spoiler: true },
    { referenceId: 17 }, { note: "Livre II - Proposition 28" }, { pageId: 5 }]) {
    assert.throws(() => normalizeEuclid(problem, { ...row, ...patch }, work));
  }
  assert.throws(() => normalizeEuclid({ ...problem, author: { profileSlug: "other" } }, row, work));
  assert.equal(new Set(problemIds).size, 101);
});

test("special passages preserve the scholium, bilingual numbering and extra notes", () => {
  const fix = (id, patch, language = "fr") =>
    normalizeEuclid({ ...problem, id, language }, { ...row, referenceId: 16, ...patch }, work);
  const scholium = fix(295, { locator: "Livre 1", note: "Proposition 1, scolie." });
  assert.match(scholium.locator, /scolie/);
  assert.equal(propositionNumber(scholium, work), null);
  const note = "Proposition 4, théorème 1.";
  assert.equal(fix(367, { locator: "Livre I - Proposition 4", note }).note, note);
  assert.equal(fix(1086, { note: "Livre - Proposition 48" }).locator, "Livre I - Proposition 48");
  assert.equal(fix(1217, { note: "Livre 1 - Proposition 31" }, "en").locator, "Book I - Proposition 31");
});

// Private fixture only. Changes are always rolled back, even on a successful run.
const connection = process.env.REFERENCE_CLEANUP_TEST_URL;
test("audited PostgreSQL fixture: same map and history, atomic on conflict, repeatable", {
  skip: !connection, timeout: 90000
}, async () => {
  const url = new URL(connection);
  assert.equal(url.host, "127.0.0.1:55439");
  assert.equal(url.pathname, "/reference_cleanup_local");
  const db = new PrismaClient({ datasourceUrl: connection });
  const rollback = new Error("test rollback");
  try {
    const preview = await normalizeReferences(db);
    assert.deepEqual(preview, { changed: 87, euclid: 79, newLinks: 47, recovered: 3, books: [50, 13, 30] });
    await assert.rejects(db.$transaction(async tx => {
      const wrapped = { $transaction: operation => operation(tx) };
      await tx.problemLibraryReference.updateMany({ where: { problemId: 918 }, data: { note: "New edit" } });
      await assert.rejects(normalizeReferences(wrapped, true), /audit is stale/);
      assert.equal(await tx.pageRevision.count({ where: referenceRepairRevision }), 0);
      throw rollback;
    }), error => error === rollback);

    await assert.rejects(db.$transaction(async tx => {
      const wrapped = { $transaction: operation => operation(tx) };
      async function map() {
        const source = await tx.libraryReference.findUniqueOrThrow({ where: { id: 16 } });
        const problems = await tx.problem.findMany({
          where: { author: { profileSlug: "goldfinch" }, translatedFromProblemId: null, listed: true, status: "PUBLISHED" },
          include: { slugRedirects: true, libraryReferences: { where: { role: "SOURCE", spoiler: false } } }
        });
        const proofs = await tx.problemProof.findMany({
          where: { author: { profileSlug: "goldfinch" }, translatedFromProofId: null, problem: { verificationMode: "NONE" } },
          orderBy: { id: "asc" }
        });
        return connectPropositions(identifyPropositions(problems, source), proofs);
      }
      async function preserved() {
        return Promise.all([
          tx.problem.findMany({ orderBy: { id: "asc" }, select: { id: true, title: true, authorId: true, bodyMarkdown: true,
            bodyHtml: true, updatedAt: true, qualityStatus: true, reviewedAt: true, translatedFromProblemId: true } }),
          tx.problemProof.findMany({ orderBy: { id: "asc" } }),
          tx.libraryReferenceTranslation.findMany({ orderBy: { id: "asc" } }),
          tx.pageRevision.findMany({ where: { NOT: referenceRepairRevision }, orderBy: { id: "asc" } }),
          tx.problemLibraryReference.findMany({ where: { problemId: { notIn: problemIds } }, orderBy: { id: "asc" } })
        ]);
      }
      const before = await preserved();
      const nodes = await map();
      assert.equal(nodes.length, 91);
      assert.equal(nodes.reduce((count, node) => count + node.cites.length, 0), 221);
      assert.deepEqual(await normalizeReferences(wrapped, true), preview);
      assert.deepEqual(await preserved(), before);
      assert.deepEqual(await map(), nodes);
      assert.deepEqual(await normalizeReferences(wrapped, true), { changed: 0, alreadyApplied: true });
      const links = await tx.problemLibraryReference.findMany({ where: { referenceId: 16 } });
      assert.equal(links.length, 93);
      assert.ok(links.every(c => referencePartKey(c.locator)));
      assert.equal(await tx.pageRevision.count({ where: referenceRepairRevision }), 87);
      const citation = id => tx.problemLibraryReference.findFirstOrThrow({ where: { problemId: id } });
      assert.equal((await citation(138)).spoiler, true);
      assert.equal((await citation(698)).role, "ATTRIBUTION");
      const history = await tx.problem.findUniqueOrThrow({ where: { id: 490 } });
      assert.ok(history.historyEnabled && history.historyMarkdown === history.originNote);
      const hidden = await citation(138);
      const clue = hidden.note.split('"')[1];
      assert.ok(clue);
      assert.equal((await matchingProblemReferences(tx, clue, null)).length, 0);
      assert.deepEqual((await matchingProblemReferences(tx, clue, { id: 1, role: "ADMIN" })).map(p => p.id), [138]);
      assert.deepEqual((await matchingProblemReferences(tx, "Euclide livre 1 proposition 28", null)).map(p => p.id), [918]);
      throw rollback;
    }, { isolationLevel: "Serializable", timeout: 60000 }), error => error === rollback);
    assert.deepEqual(await normalizeReferences(db), preview);
  } finally { await db.$disconnect(); }
});
