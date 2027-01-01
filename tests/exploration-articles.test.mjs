import { test } from "node:test";
import sharp from "sharp";
import { makeArticleThumbnail } from "../lib/article-thumbnail.ts";
import assert from "node:assert/strict";
import { euclidHref, euclidEmbed } from "../lib/euclid-embed.ts";
import { articleChapters, articleFolds } from "../lib/article-chapters.ts";
import { articlePageLinkChanges } from "../lib/article-page-links.ts";
import { articleStructure, conceptIntroduction, linkedProblems, resolveArticlePageLinks } from "../lib/article-structure.ts";
import { articleLinkTarget } from "../lib/article-links.ts";
import { CONTENT_LIMITS } from "../lib/content-limits.ts";
import { articlePageNames, articlePageNumber, articlePages, atArticlePage, submittedArticlePageNames, submittedArticlePages } from "../lib/article-pages.ts";
import { articleEditorFilter, articleSnapshot, articleUrl, canAccessArticles, canDeleteArticle, canEditArticleDraft, canReopenArticle, canReviewArticle, canWriteArticle, emptyArticle } from "../lib/articles.ts";

test("Exploration links follow pages and keep their text when a destination is removed", () => {
  const source = "[A](#page-2) [**B**](#page-1) [C](#page-3)";
  const remap = (text, pages) => articlePageLinkChanges(text, pages).reverse().reduce(
    (value, { from, to, insert }) => value.slice(0, from) + insert + value.slice(to), text);
  assert.equal(remap(source, [2, 1, 3]), "[A](#page-1) [**B**](#page-2) [C](#page-3)");
  assert.equal(remap(source, [0, 1, 2]), "[A](#page-1) **B** [C](#page-2)");
  assert.equal(remap(source, [1, 3, 4]), "[A](#page-3) [**B**](#page-1) [C](#page-4)");
  const examples = "`[A](#page-2)` ![B](#page-2) [C](/concepts/c#page-2)\n\n```\n[A](#page-2)\n```";
  assert.equal(remap(examples, [2, 1]), examples);
  const chapter = "[48 propositions](#page-2-section-fin)";
  assert.equal(remap(chapter, [2, 1]), "[48 propositions](#page-1-section-fin)");
  assert.equal(remap(chapter, [1, 0]), "48 propositions");
});

test("Page links stay in the current revision, language or preview", () => {
  const link = '<a href="#page-2">B</a>';
  assert.equal(resolveArticlePageLinks(link, 2, {}), '<a href="?page=2#exploration-text">B</a>');
  for (const query of [{ version: "3" }, { viewLanguage: "en" }]) {
    assert.equal(resolveArticlePageLinks(link, 2, query),
      `<a href="?${new URLSearchParams(query)}&amp;page=2#exploration-text">B</a>`);
  }
  assert.doesNotMatch(resolveArticlePageLinks(link, 1, {}), /href/);
  const intact = '<a href="#section-introduction">A</a><a href="/concepts/a#page-2">B</a>';
  assert.equal(resolveArticlePageLinks(intact, 2, {}), intact);
});

test("Chapter picker and table of contents exclude examples and share anchors across pages", () => {
  const source = "##### **Été**\n\n###### [[anneau|Anneaux]]\n\n##### Été\n\n> ## Citation\n\n~~~\n## Code\n~~~\n\n:::fold Résultat\n## Secret\n:::";
  const outline = articleChapters(source);
  assert.deepEqual(outline.map(h => h.id), ["section-ete", "section-anneaux", "section-ete-2"]);
  const html = "<h5><strong>Été</strong></h5><h6><a>Anneaux</a></h6><h5>Été</h5>";
  assert.deepEqual(articleStructure(html, "fr", outline).headings, outline);
  const link = '<a href="#page-3-section-ete-2">B</a>';
  assert.equal(resolveArticlePageLinks(link, 3, { version: "2" }), '<a href="?version=2&amp;page=3#section-ete-2">B</a>');
  assert.equal(resolveArticlePageLinks(link, 3, {}, 3), '<a href="#section-ete-2">B</a>');
  assert.doesNotMatch(resolveArticlePageLinks(link, 2, {}), /href/);
});

test("Fold anchors never rename headings or expose folded content in the outline", () => {
  const block = ":::fold **Été**\n## Secret\n:::";
  const source = ["## Fold été", block, block, "~~~\n" + block + "\n~~~"].join("\n\n");
  const folds = articleFolds(source);
  assert.deepEqual(folds.map(f => f.id), ["section--fold-ete", "section--fold-ete-2"]);
  const html = '<h2>Fold été</h2>' + '<details class="markdown-fold"><summary>Été</summary><h2>Secret</h2></details>'.repeat(2);
  const structure = articleStructure(html, "fr", articleChapters(source), folds);
  assert.deepEqual(structure.headings.map(h => h.id), ["section-fold-ete"]);
  assert.match(structure.parts[0].html, /<details id="section--fold-ete-2"/);
  assert.match(resolveArticlePageLinks('<a href="#page-2-section--fold-ete">A</a>', 2, {}), /page=2#section--fold-ete/);
});

test("Only standalone links to the Elements map turn into independent interactive blocks", () => {
  const link = (href) => '<a href="' + href + '">Carte</a>';
  const before = '<p>Voir ' + link(euclidHref()) + '</p>';
  const after = '<details class="markdown-fold"><p>' + link(euclidHref()) + '</p></details>';
  const html = before + '<p>' + link(euclidHref()) + '</p><p>' + link(euclidHref(13)) + '</p>' + after;
  const { parts } = articleStructure(html, "fr");
  assert.equal(parts[0].html, before);
  assert.deepEqual(parts[1].euclid, { initialBook: 1, initialTree: false, anchor: "carte-propositions" });
  assert.deepEqual(parts[2].euclid, { initialBook: 13, initialTree: true, anchor: "carte-propositions-2" });
  assert.equal(parts[3].html, after);
  assert.equal(euclidEmbed("https://example.org" + euclidHref()), undefined);
  assert.equal(euclidEmbed(euclidHref(14)), undefined);
  assert.equal(articleStructure('<p>' + link(euclidHref()) + link(euclidHref()) + '</p>').parts[0].euclid, undefined);
});

test("Legacy article snapshots have one page and page breaks are independent of Markdown syntax", () => {
  const { additionalPages, ...legacy } = emptyArticle;
  const first = "## Heading\n\n---\n\n```tex\n\\newpage\n```";
  const single = articleSnapshot({ ...legacy, bodyMarkdown: first });
  assert.deepEqual(articlePages(single), [first]);
  assert.deepEqual(articlePages(articleSnapshot({ ...single, additionalPages: ["Second", "Third"] })), [first, "Second", "Third"]);
  assert.throws(() => articleSnapshot({ ...single, additionalPages: [{ body: "bad" }] }));
});

test("Internal page names stay out of reader snapshots and must match the page count", () => {
  const data = new FormData();
  assert.deepEqual(submittedArticlePageNames(data, 2, false), []);
  data.append("pageName", "   ");
  assert.throws(() => submittedArticlePageNames(data, 2, true), /noms internes/);
  data.append("pageName", "  Preuve  ");
  const names = submittedArticlePageNames(data, 2, true);
  assert.deepEqual(names, ["", "Preuve"]);
  assert.deepEqual(articlePageNames(names, 2), names);
  assert.deepEqual(articlePageNames(names, 1), []);
  assert.deepEqual(articleSnapshot({ ...emptyArticle, pageNames: names }), emptyArticle);
  data.set("pageName", " ");
  assert.deepEqual(submittedArticlePageNames(data, 1, false), []);
  for (const value of ["First\nSecond", "x".repeat(CONTENT_LIMITS.articlePageName + 1)]) {
    data.set("pageName", value);
    assert.throws(() => submittedArticlePageNames(data, 1, false), /internal page names/);
  }
});

test("Drafts accept empty pages, but publishing validates every page and the combined article length", () => {
  const data = new FormData();
  data.append("bodyMarkdown", "  One  ");
  data.append("bodyMarkdown", " \n");
  assert.deepEqual(submittedArticlePages(data, false, true), ["One", ""]);
  assert.throws(() => submittedArticlePages(data, true, true), /page 2 est vide/);
  assert.throws(() => submittedArticlePages(data, true, false), /Page 2 is empty/);
  data.set("bodyMarkdown", "a".repeat(30000));
  data.append("bodyMarkdown", "b".repeat(30001));
  assert.throws(() => submittedArticlePages(data, false, false), /across all pages/);
  data.set("bodyMarkdown", "First");
  for (let i = 0; i < CONTENT_LIMITS.articlePages; i++) data.append("bodyMarkdown", "Other");
  assert.throws(() => submittedArticlePages(data, false, true));
});

test("Page links retain the language or historical version and handle shorter translations", () => {
  const entry = { slug: "demo", language: "en" };
  assert.equal(articleUrl(entry, 1), "/explorations/demo?viewLanguage=en");
  assert.equal(articleUrl(entry, 2), "/explorations/demo?viewLanguage=en&page=2");
  assert.equal(atArticlePage("/demo/history?version=3", 2), "/demo/history?version=3&page=2");
  assert.equal(atArticlePage("/demo/preview", 2), "/demo/preview?page=2");
  assert.equal(articlePageNumber("2", 3), 2);
  for (const raw of ["3", "0", "-2", "1.5", "2e0", ["2"], null]) assert.equal(articlePageNumber(raw, 2), 1);
});

test("Exploration thumbnails fit the list without cropping or exposing the uploaded file", async () => {
  const image = await sharp({ create: { width: 800, height: 1000, channels: 3, background: "green" } }).png().toBuffer();
  const url = await makeArticleThumbnail(new File([image], "private.png", { type: "image/png" }));
  assert.match(url, /^data:image\/webp;base64,/);
  const info = await sharp(Buffer.from(url.split(",")[1], "base64")).metadata();
  assert.equal(info.format, "webp");
  assert.equal(info.width, 230);
  assert.equal(info.height, 288);
  await assert.rejects(makeArticleThumbnail(new File([image], "wrong.jpg", { type: "image/jpeg" })));
  await assert.rejects(makeArticleThumbnail(new File(["oops"], "bad.png", { type: "image/png" })));
  await assert.rejects(makeArticleThumbnail(new File([new Uint8Array(5242881)], "large.png", { type: "image/png" })));
  const { thumbnail, ...legacy } = emptyArticle;
  assert.equal(articleSnapshot(legacy).thumbnail, null);
  assert.equal(articleSnapshot({ ...legacy, thumbnail: "https://example.org/pixel" }).thumbnail, null);
  assert.equal(articleSnapshot({ ...legacy, thumbnail: url }).thumbnail, url);
});

test("Explorations and invitations are limited to trusted users, admins and the owner", () => {
  assert.equal(canAccessArticles(null), false);
  const filter = articleEditorFilter(5);
  assert.deepEqual(filter.id, { not: 5 });
  assert.equal(filter.deletedAt, null);
  for (const role of ["USER", "MODERATOR", "ADMIN", "OWNER"]) {
    const allowed = role !== "USER";
    assert.equal(canAccessArticles({ id: 5, role, emailVerifiedAt: new Date() }), allowed);
    assert.equal(filter.role.in.includes(role), allowed);
  }
});

test("Only an independent reviewer with access can validate an exploration", () => {
  const entry = { authorId: 1, editors: [{ id: 2 }], contributors: [{ id: 3 }] };
  const admin = { id: 4, role: "ADMIN", emailVerifiedAt: new Date() };
  for (const id of [1, 2, 3]) assert.equal(canReviewArticle({ ...admin, id }, entry), false);
  assert.equal(canReviewArticle(admin, entry), true);
  assert.equal(canReviewArticle({ ...admin, role: "OWNER" }, entry), true);
  assert.equal(canReopenArticle({ ...admin, id: 1 }, entry), true);
  assert.equal(canReopenArticle(admin, entry), true);
  const trusted = { ...admin, role: "MODERATOR" };
  assert.equal(canReviewArticle(trusted, entry), true);
  assert.equal(canReopenArticle(trusted, entry), true);
  for (const id of [1, 2, 3]) assert.equal(canReviewArticle({ ...trusted, id }, entry), false);
  assert.equal(canReviewArticle({ ...admin, role: "USER" }, entry), false);
  assert.equal(canReopenArticle({ ...admin, role: "USER" }, entry), false);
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

test("Only ordinary Math Woods page links can open previews", () => {
  for (const root of ["", "https://mathwoods.org", "https://www.mathwoods.org", "http://127.0.0.1:3211"]) {
    assert.deepEqual(articleLinkTarget(root + "/concepts/n-ud-trivial", "http://127.0.0.1:3211"),
      { type: "concept", slug: "n-ud-trivial" });
  }
  assert.deepEqual(articleLinkTarget("/problems/one/?viewLanguage=en"), { type: "problem", slug: "one", language: "en" });
  for (const href of ["/concepts/new", "/concepts/random", "/concepts/test/edit", "/problems/test#solution", "/problems/test?tab=discussion",
    "/problems/test?viewLanguage=en&tab=hints", "/problems/test?viewLanguage=de", "/library/references/one",
    "https://mathwoods.org.example.org/concepts/a", "//example.org/problems/b", "https://user@mathwoods.org/problems/a"]) {
    assert.equal(articleLinkTarget(href), null);
    const html = '<p><a href="' + href + '">Test</a></p>';
    assert.deepEqual(articleStructure(html).parts, [{ html }]);
  }
  const explicit = '<p><a href="/problems/one?viewLanguage=en">One</a></p>';
  assert.deepEqual(articleStructure(explicit, "fr").parts, [{ html: explicit }]);
});

test("Concept excerpts preserve math and images without opening proofs or folded content", () => {
  const lead = '<p>Soit <span class="katex"><span aria-hidden="true">' + "x".repeat(900) + '</span></span>.</p>';
  const figure = '<p><img src="/figure.png" alt="Trèfle"></p>';
  for (const end of ["<details>Indice</details>", "<h2>Suite</h2>", "<p><strong>Proof.</strong> Done.</p>",
    "<p><b>Démonstration</b> du résultat</p>", "<hr>"]) {
    assert.equal(conceptIntroduction("<h2>Définition</h2>" + lead + figure + end + "<p>Suite.</p>"), lead + "\n" + figure);
  }
  assert.equal(conceptIntroduction("<h2>Preuve</h2><p>Secret</p>"), "");
  assert.equal(conceptIntroduction("<p>Test</p>".repeat(6)), ["<p>Test</p>", "<p>Test</p>", "<p>Test</p>"].join("\n"));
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
  const entry = { authorId: 5, editors: [{ id: 8 }], publishedAt: null };
  const published = { ...entry, publishedAt: new Date() };
  for (const role of ["MODERATOR", "ADMIN", "OWNER"]) {
    const reader = { id: 1, role };
    assert.ok(canWriteArticle({ ...reader, id: 5 }, entry));
    assert.ok(canWriteArticle({ ...reader, id: 8 }, entry));
    assert.ok(canWriteArticle(reader, published));
    assert.equal(canWriteArticle(reader, entry), false);
    assert.equal(canEditArticleDraft(reader.id, published), false);
    assert.equal(canDeleteArticle(reader, published), role !== "MODERATOR");
    assert.equal(canDeleteArticle({ ...reader, id: 8 }, published), role !== "MODERATOR");
    assert.ok(canDeleteArticle({ ...reader, id: 5 }, published));
  }
  for (const id of [1, 5, 8]) {
    assert.equal(canWriteArticle({ id, role: "USER" }, published), false);
    assert.equal(canDeleteArticle({ id, role: "USER" }, published), false);
  }
  assert.deepEqual(articleSnapshot({ ...emptyArticle, writers: [8] }), emptyArticle);
  assert.throws(() => articleSnapshot(null));
});
