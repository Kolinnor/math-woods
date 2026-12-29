// One-off, reviewed data repair. No matching by similarity or by problem title.
// Run with node --experimental-strip-types. Default mode is read-only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { ELEMENTS_SLUG, propositionNumber } from "../lib/euclid.ts";
import { partLabel } from "../lib/reference-parts.ts";
import { citationUrl } from "../lib/problem-citations.ts";
import { buildProblemRevisionSnapshot } from "../lib/problem-revisions.ts";
import { referenceRepairSummary } from "../lib/revision-groups.ts";

// Problem IDs in proposition order. II.10 was not explicitly cited at the audit date.
// Keep the scholium and the English translation separate from the original propositions.
const books = [
  [293,297,364,367,387,418,660,693,694,697,703,719,748,804,761,792,
    837,844,857,860,882,890,891,903,913,806,814,918,921,922,925,929,
    937,949,972,983,984,997,999,1002,1003,1008,1011,1028,1033,1037,1044,1086],
  [1096,1099,1108,1119,1150,1303,1312,1315,1317,null,1340,1348,1360,1370],
  [1380,1389,1397,1399,1405,1434,1445,1457,1472,1479,1480,1482,1497,1501,1514,
    1524,1537,1547,1548,1582,1594,1616,1679,1694,1702,1734,1738,1751,1765,1771]
];
const passages = new Map(books.flatMap((ids, i) => ids.flatMap((id, j) =>
  id === null ? [] : [[id, { book: i + 1, number: j + 1 }]])));
passages.set(1217, { book: 1, number: 31 });
passages.set(295, null); // I.1, scholium
const recover = [138, 490, 698];
export const problemIds = [...passages.keys(), ...recover, 794, 974, 1145, 1523, 1743].sort((a, b) => a - b);

export function normalizeEuclid(problem, row, work) {
  const id = problem.id;
  assert.ok(passages.has(id) && problem.author.profileSlug === "goldfinch", "Unexpected Euclid author or page");
  assert.ok(row.referenceId === null || row.referenceId === work.id);
  assert.ok(["Euclide — Éléments", "Euclide. Eléments."].includes(row.text));
  assert.equal(row.role, "SOURCE");
  assert.ok(!row.spoiler && !row.pageId);
  const position = passages.get(id);
  assert.deepEqual(propositionNumber({ ...row, page: null }, work), position, "Unexpected passage on " + id);

  let { locator, note } = row;
  if (id === 295) {
    assert.equal(note, "Proposition 1, scolie.");
    locator = "Livre I - " + note;
    note = null;
  } else {
    // Older notes can also contain numbering systems and commentary. Only move a
    // standalone passage. The exact I.48 entry was checked against the original book.
    if (!locator) {
      assert.ok(/^Livre (?:I{1,3}|1)(?: - |\s+)Proposition \d+$/.test(note) ||
        (id === 1086 && note === "Livre - Proposition 48"), "Mixed note on " + id);
      note = null;
    }
    locator = partLabel("book-" + position.book, problem.language === "fr") + " - Proposition " + position.number;
  }
  const next = { ...row, referenceId: work.id, text: "Euclide — Éléments", locator, note };
  assert.deepEqual(propositionNumber({ ...next, page: null }, work), position, "Map would change on " + id);
  return next;
}

function recoverOrigin(p) {
  assert.ok(p.originNote?.trim() && !p.isOriginal && !p.libraryReferences.length);
  if (p.id === 490) {
    // The author's personal motivation belongs in the existing history section.
    assert.ok(!p.historyMarkdown && !p.historyEnabled && !p.historySpoiler);
    return { historyMarkdown: p.originNote, historyEnabled: true };
  }
  const citation = {
    citationKey: "origin-note-" + p.id, referenceId: null, role: "ATTRIBUTION",
    text: p.originNote, url: null, note: null, locator: null, position: 0, isPrimary: true, spoiler: false
  };
  if (p.id === 138) {
    // Keep the clue and its destination out of this public script.
    const lines = p.originNote.split(/\r?\n/);
    assert.equal(lines.length, 2);
    const url = citationUrl(lines[1]);
    assert.ok(url && new URL(url).hostname === "bibmath.net");
    Object.assign(citation, { text: "BibMath", url, note: lines[0], role: "SOURCE", spoiler: true });
  }
  return { citation };
}

function repair(p, work, imo, channel) {
  if (recover.includes(p.id)) return recoverOrigin(p);
  assert.equal(p.libraryReferences.length, 1, "Additional references on " + p.id);
  const [row] = p.libraryReferences;
  assert.ok(!row.spoiler && !row.pageId && !row.resourceTitle);
  if (passages.has(p.id)) return { citation: normalizeEuclid(p, row, work) };
  if (p.id === 1145) {
    // The competition and problem number are explicit. Preserve the author's qualification.
    assert.equal(row.text, "Grandement inspiré du problème 4 des IMO 1988");
    return { citation: { ...row, referenceId: imo.id, text: imo.canonicalTitle, url: imo.url,
      locator: "Problème 4", note: row.text } };
  }
  if (p.id === 794) {
    const [text, url] = row.text.split(" : ");
    assert.equal(url, "https://www.youtube.com/watch?v=cGoWEBEEUQw");
    return { citation: { ...row, text, url } };
  }
  if (p.id === 974) return { citation: { ...row, url: citationUrl(row.note), note: null } };
  assert.ok([1523, 1743].includes(p.id) && row.referenceId === channel.id && row.text === "Phil Caldero — Phil Caldero");
  return { citation: { ...row, text: channel.canonicalTitle } };
}

// Audit only the approved rows. A new edit, attachment, title, translation, or
// permission change should lead to fresh review rather than heuristic matching.
async function readState(tx) {
  const problems = await tx.problem.findMany({
    where: { id: { in: problemIds }, listed: true, status: "PUBLISHED" },
    orderBy: { id: "asc" },
    include: {
      author: { select: { profileSlug: true } },
      libraryReferences: { orderBy: { position: "asc" } },
      domains: { orderBy: { position: "asc" } },
      tags: { include: { tag: { select: { name: true, slug: true } } } },
      spoilerTags: { include: { tag: { select: { name: true, slug: true } } } },
      relatedGroups: { orderBy: { position: "asc" }, include: { relations: {
        orderBy: { position: "asc" }, include: { targetProblem: { select: { slug: true } } }
      } } }
    }
  });
  assert.deepEqual(problems.map(p => p.id), problemIds, "Missing or unpublished problem");
  const catalogue = await tx.libraryReference.findMany({
    where: { slug: { in: [ELEMENTS_SLUG, "legacy-origin-aefe3229135d5baa", "phil-caldero"] },
      status: "PUBLISHED", searchable: true, mergedIntoId: null },
    orderBy: { id: "asc" },
    select: { id: true, slug: true, referenceType: true, canonicalTitle: true, authors: true,
      url: true, aliases: true, workId: true, containerId: true }
  });
  assert.deepEqual(catalogue.map(c => c.id), [1, 16, 30], "Catalogue has changed");
  return { problems, catalogue };
}

export function fingerprint({ problems, catalogue }) {
  const state = problems.map(p => [
    p.id, p.version, p.slug, p.language, p.isOriginal, p.isExercise, p.verificationMode,
    p.translatedFromProblemId === null, passages.has(p.id) && p.author.profileSlug === "goldfinch",
    recover.includes(p.id) ? p.originNote : null,
    p.id === 490 ? [p.historyEnabled, p.historySpoiler, p.historyMarkdown] : null,
    p.libraryReferences.map(c => [c.citationKey, c.position, c.role, c.isPrimary, c.spoiler,
      c.referenceId, c.pageId, c.text, c.resourceTitle ?? null, c.url, c.locator, c.note])
  ]);
  const records = catalogue.map(r => [r.id, r.slug, r.referenceType, r.canonicalTitle, r.authors,
    r.url, r.aliases, r.workId, r.containerId]);
  return createHash("sha256").update(JSON.stringify([state, records])).digest("hex");
}

const beforeHash = "6752d87f526d730747c3289deb5c365f6011fe396d831681dbe90e3db144644f";
const afterHash = "c5dd201d51baa2405cad857915568895a6541892145d2220378c9e0cb5142e1b";
const title = "Éléments";

export function planRepair(state) {
  const hash = fingerprint(state);
  if (hash === afterHash) return [];
  assert.equal(hash, beforeHash, "Reference audit is stale. No changes applied.");
  const [channel, work, imo] = state.catalogue;
  const changes = [];
  for (const p of state.problems) {
    const { citation, ...fields } = repair(p, work, imo, channel);
    const previous = p.libraryReferences[0];
    const old = buildProblemRevisionSnapshot(p);
    const next = buildProblemRevisionSnapshot({ ...p, ...fields, ...(citation && { libraryReferences: [citation] }) });
    if (JSON.stringify(old) === JSON.stringify(next)) continue;
    changes.push({ p, previous, fields, citation, next });
  }
  return changes;
}

export async function normalizeReferences(db, apply = false) {
  return db.$transaction(async tx => {
    if (!apply) await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const state = await readState(tx);
    const changes = planRepair(state);
    if (!changes.length) return { changed: 0, alreadyApplied: true };
    const pending = await tx.problemEditProposal.count({
      where: { problemId: { in: changes.map(c => c.p.id) }, status: "PENDING" }
    });
    assert.equal(pending, 0, "A contributor has a pending edit. Review first.");
    const summary = {
      changed: changes.length, euclid: changes.filter(c => passages.has(c.p.id)).length,
      newLinks: changes.filter(c => c.citation?.referenceId && !c.previous?.referenceId).length,
      recovered: changes.filter(c => recover.includes(c.p.id)).length,
      books: books.map((ids, i) => ids.filter(Boolean).length + (i === 0 ? 2 : 0))
    };
    if (!apply) return summary;
    const work = state.catalogue[1];
    await tx.libraryReference.update({
      where: { id: work.id },
      // Adding the obsolete title to aliases would match every book when looking up Livre I.
      data: { canonicalTitle: title }
    });
    for (const { p, previous, fields, citation, next } of changes) {
      // Increment the optimistic version so an old form cannot silently undo a
      // repair. Never change authors, review state, ordering dates or prior revisions.
      await tx.problem.update({
        where: { id: p.id, version: p.version },
        data: { ...fields, version: { increment: 1 }, updatedAt: p.updatedAt }
      });
      if (previous) {
        const { referenceId, text, url, locator, note } = citation;
        await tx.problemLibraryReference.update({
          where: { id: previous.id, problemId: p.id, citationKey: previous.citationKey, spoiler: false },
          data: { referenceId, text, url, locator, note }
        });
      } else if (citation) {
        await tx.problemLibraryReference.create({ data: { ...citation, problemId: p.id } });
      }
      await tx.pageRevision.create({ data: {
        pageId: p.id, pageType: "PROBLEM", problemVersion: p.version + 1,
        markdown: p.bodyMarkdown, problemSnapshot: next,
        editSummary: p.language === "fr" ? referenceRepairSummary.fr : referenceRepairSummary.en
      } });
    }
    const updated = await readState(tx);
    assert.equal(fingerprint(updated), afterHash, "Unexpected result, rolling back");
    return summary;
  }, { isolationLevel: "Serializable", timeout: 60000 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode = "--check", ...rest] = process.argv.slice(2);
  assert.ok(!rest.length && ["--apply", "--check"].includes(mode), "Expected --check or --apply");
  const db = new PrismaClient();
  try { console.log({ mode, ...await normalizeReferences(db, mode === "--apply") }); }
  finally { await db.$disconnect(); }
}
