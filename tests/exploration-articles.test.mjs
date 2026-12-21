import { test } from "node:test";
import assert from "node:assert/strict";
import { articleStructure, linkedProblems } from "../lib/article-structure.ts";
import { articleSnapshot, canAccessArticles, canWriteArticle, emptyArticle } from "../lib/articles.ts";

test("Only administrators and the owner have access to Explorations during the preview", () => {
  assert.equal(canAccessArticles(null), false);
  for (const role of ["USER", "MODERATOR", "ADMIN", "OWNER"]) {
    assert.equal(canAccessArticles({ id: 5, role, emailVerifiedAt: new Date() }), ["ADMIN", "OWNER"].includes(role));
  }
});

test("A paragraph containing exactly one internal problem link becomes a card", () => {
  const card = '<p><a href="/problems/un-test?viewLanguage=fr">Un <em>test</em></a></p>';
  const before = "<p>Début.</p>";
  const after = "<p>Fin.</p>";
  assert.deepEqual(articleStructure(before + card + after).parts, [
    { html: before }, { html: card, problem: "un-test" }, { html: after }
  ]);
  for (const html of [
    "<blockquote>" + card + "</blockquote>", "<details>" + card + "</details>",
    card.replace("<p>", "<p>Voir "), card.replace("</p>", " et un autre.</p>"),
    card.replace("/problems", "https://example.org/problems"),
    card.replace("un-test?", "un-test/discussion?"),
    card.replace("</p>", '<a href="/problems/two">2</a></p>')
  ]) assert.deepEqual(articleStructure(html).parts, [{ html }]);
});

test("Section anchors are stable and unique, with no hidden math or nested headings", () => {
  const html = '<h2>A &amp; B</h2><h2>A &amp; B</h2><h3>Été<span aria-hidden="true">ignore</span></h3><details><h2>Secret</h2></details>';
  const { headings, parts } = articleStructure(html);
  assert.deepEqual(headings.map(h => h.id), ["section-a-b", "section-a-b-2", "section-ete"]);
  assert.equal(headings[0].label, "A & B");
  assert.equal(parts[0].html.replace(/ id="section-[^"]+"/g, ""), html);
});

test("Backlinks ignore code and foreign sites and coalesce repeated slugs", () => {
  assert.deepEqual(linkedProblems([
    "[One](/problems/one)", "[Again](https://mathwoods.org/problems/one?viewLanguage=fr)",
    "[Two](/problems/two)", "[Foreign](https://example.org/problems/three)",
    "    [Code](/problems/four)"
  ].join("\n\n")), ["one", "two"]);
});

test("Access is explicit and a draft's private metadata is never part of a public text", () => {
  const entry = { authorId: 5, editors: [{ id: 8 }] };
  assert.ok(canWriteArticle(5, entry));
  assert.ok(canWriteArticle(8, entry));
  assert.equal(canWriteArticle(1, entry), false);
  assert.deepEqual(articleSnapshot({ ...emptyArticle, writers: [8] }), emptyArticle);
  assert.throws(() => articleSnapshot(null));
});
