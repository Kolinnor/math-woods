import test from "node:test";
import assert from "node:assert/strict";
import { bookNumber, connectPropositions, identifyPropositions, propositionNumber } from "../lib/euclid.ts";
import { generations, label } from "../lib/euclid-tree.ts";
import { euclidMap, citationPath } from "../lib/euclid-map.ts";

const work = { id: 16, canonicalTitle: "Éléments - Livre I" };
const source = { referenceId: 16, text: "", locator: null, note: null, page: null };
const plain = { ...source, referenceId: null, text: "Euclide — Éléments" };

test("Goldfinch's linked and free-text sources preserve book and proposition numbers", () => {
  const cases = [
    [{ ...source, locator: "Livre I - Proposition 1", note: "Cette proposition contient aussi un scolie." }, 1, 1],
    [{ ...plain, note: "Livre I\r\n\r\nProposition 2" }, 1, 2],
    [{ ...plain, text: "Euclide. Eléments.", note: "Livre 1. Proposition 16" }, 1, 16],
    [{ ...source, note: "Livre - Proposition 48" }, 1, 48],
    [{ ...source, locator: "Livre II, proposition 4", note: "Voir aussi livre I, proposition 1" }, 2, 4],
    [{ ...source, page: { key: "book-3" }, locator: "Proposition 5" }, 3, 5],
    [{ ...plain, text: "Euclid — Elements", locator: "Book XIII, prop. 12" }, 13, 12]
  ];
  for (const [citation, book, number] of cases) assert.deepEqual(propositionNumber(citation, work), { book, number });
  assert.equal(bookNumber("chapter-2"), null);
  assert.equal(bookNumber("book-14"), null);
});

test("do not invent missing references or conflate a scholium, another work or conflicting sources", () => {
  for (const citation of [
    { ...source, locator: "Livre 1", note: "Proposition 1, scolie." },
    { ...source, locator: "Livre II" },
    { ...plain, note: "Livre - Proposition 48" },
    { ...plain, text: "Euclide — Données", note: "Livre I - Proposition 1" },
    { ...plain, referenceId: 56, note: "Livre I - Proposition 1" }
  ]) assert.equal(propositionNumber(citation, work), null);
  assert.deepEqual(identifyPropositions([
    { title: "Livre II - Proposition 10", libraryReferences: [] },
    { libraryReferences: [1, 2].map(n => ({ ...source, locator: "Livre I - Proposition " + n })) }
  ], work), []);
});

test("links are directed, deduplicated and resolved after renaming, with no external, self or unrelated links", () => {
  const entries = identifyPropositions(["one", "two", "three"].map((slug, i) => ({
    slug, title: slug, id: i + 1,
    slugRedirects: i ? [] : [{ sourceSlug: "old" }],
    libraryReferences: [{ ...source, locator: "Livre I - Proposition " + (i + 1) }]
  })), work);
  const proof = { problemId: 2, bodyHtml: [
    "/problems/old?lang=fr#solution-1", "https://mathwoods.org/problems/one/", "/problems/two",
    "/problems/not-a-proposition", "https://example.org/problems/three", "/concepts/three"
  ].map(href => '<a href="' + href + '">Link</a>').join("") };
  const nodes = connectPropositions(entries, [proof, proof]);
  assert.deepEqual(nodes.map(p => p.cites), [[], ["one"], []]);
  assert.deepEqual(connectPropositions(entries, [{ ...proof, bodyHtml: "No link" }])[1].cites, []);
  assert.equal(label(nodes[1]), "I.2");
  assert.deepEqual(generations(nodes, nodes[0], false, 1)[0].row[0].node, nodes[1]);
  assert.deepEqual(generations(nodes, nodes[1], true, 1)[0].row[0].node, nodes[0]);
});

test("a diamond shares its ancestor across books, and cycles never repeat a generation", () => {
  const nodes = [["a", ["d"]], ["b", ["a"]], ["c", ["a"]], ["d", ["b", "c"]]]
    .map(([slug, cites], i) => ({ slug, cites, number: i + 1, book: i < 3 ? 1 : 2 }));
  const rows = generations(nodes, nodes[3], true, 30);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].row, [{ node: nodes[0], parents: [0, 1] }]);
  assert.equal(generations(nodes, nodes[3], true, 1).length, 1);
  assert.equal(generations(nodes, nodes[0], false, 30)[1].row[0].node, nodes[3]);
});

test("the overview keeps each citation and draws only populated book zones, even after a gap", () => {
  const nodes = [
    { book: 1, number: 1, slug: "a", cites: [] },
    { book: 1, number: 2, slug: "b", cites: ["a"] },
    { book: 3, number: 1, slug: "c", cites: ["b", "a"] }
  ];
  const overview = euclidMap(nodes);
  assert.deepEqual(overview.zones.map(z => [z.book, z.count]), [[1, 2], [3, 1]]);
  assert.deepEqual(overview.points, euclidMap(nodes.toReversed()).points);
  assert.equal(overview.links.length, 3);
  assert.equal(overview.links.filter(e => e.target.book !== e.source.book).length, 2);
  for (const edge of overview.links) assert.doesNotMatch(citationPath(edge, overview.points), /NaN|Infinity/);
  const next = euclidMap([...nodes, { book: 13, number: 1, slug: "d", cites: ["c"] }]);
  assert.equal(next.zones[2].book, 13);
  assert.equal(label(next.bySlug.get("d")), "XIII.1");
});

test("book I and II remain distinct in grayscale and the numbers stay readable", () => {
  function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
    return .2126 * r + .7152 * g + .0722 * b;
  }
  function contrast(a, b) {
    const [l, h] = [luminance(a), luminance(b)].sort((a, b) => a - b);
    return (h + .05) / (l + .05);
  }
  const { zones } = euclidMap([1, 2, 3].map(book => ({ book, number: 1, slug: String(book), cites: [] })));
  assert.ok(contrast(zones[0].fill, zones[1].fill) >= 3);
  for (const zone of zones) assert.ok(contrast(zone.fill, zone.numberColor) >= 4.5);
});

test("landscape and portrait leave room for every numbered point in the three book clusters", () => {
  const nodes = [48, 13, 30].flatMap((count, i) => Array.from({ length: count }, (_, n) =>
    ({ book: i + 1, number: n + 1, slug: i + "-" + n, cites: n ? [i + "-0"] : [] })));
  for (const portrait of [false, true]) {
    const { points, zones, bounds } = euclidMap(nodes, portrait);
    assert.equal(points.length, nodes.length);
    assert.equal(bounds.height > bounds.width, portrait);
    for (const z of zones) {
      for (const other of zones) {
        if (z !== other) assert.ok(Math.hypot(z.x - other.x, z.y - other.y) > z.radius + other.radius);
      }
    }
    for (const p of points) {
      assert.ok(Math.hypot(p.x - p.zone.x, p.y - p.zone.y) + p.radius < p.zone.radius);
      for (const other of points) {
        if (p !== other) assert.ok(Math.hypot(p.x - other.x, p.y - other.y) > p.radius + other.radius);
      }
    }
  }
});
