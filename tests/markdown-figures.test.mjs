import test from "node:test";
import assert from "node:assert/strict";
import { extractWikiLinks } from "../lib/wikilinks.ts";
import { articlePageLinkChanges } from "../lib/article-page-links.ts";
import { resolveArticlePageLinks } from "../lib/article-structure.ts";
import { renderMarkdown } from "../lib/markdown.ts";
import { decodeFigure, pastedFigures, imageSourceUrl, markdownImageSizingFromSrc, markdownImageSrcWithWidth,
  figureInset, horizontalPosition, wrapFigure } from "../lib/markdown-images.ts";
import { figureCaptionHtml } from "../lib/figure-caption.ts";

const src = "https://images.example.org/figure.png?size=xl";
const options = { placement: "right", caption: 'L’angle $\\alpha$ & « x »', key: "abcdefgh", credit: "A & B",
  source: "https://example.org/a?x=3&y=4", reference: 7, page: 5, location: "p. 10" };
const picture = (values = options) => "![Triangle](" + markdownImageSrcWithWidth(src, 35, true, values) + ")";

test("Article paragraph spacing keeps extra blank lines out of code and math", async () => {
  const article = text => renderMarkdown(text, undefined, true, undefined, { preserveParagraphGaps: true });
  const text = "Before.\n\n\n\n**After.**";
  assert.doesNotMatch(await renderMarkdown(text), /mw-paragraph-gap/);
  assert.doesNotMatch(await article("Before.\n\nAfter."), /mw-paragraph-gap/);
  assert.match(await article(text), /mw-paragraph-gap"[^>]*height:2rem/);
  assert.match(await article("Before.\r\n\r\n\r\nAfter."), /mw-paragraph-gap"[^>]*height:1rem/);
  assert.doesNotMatch(await article("```text\nBefore.\n\n\n\nAfter.\n```"), /mw-paragraph-gap/);
  assert.doesNotMatch(await article("$$a\n\n\n\n+b$$"), /mw-paragraph-gap/);
});

test("Metadata survives resizing, preserves old fragments and never reaches the image request", async () => {
  const sized = markdownImageSrcWithWidth(src, 35, true, options);
  assert.deepEqual(markdownImageSizingFromSrc(markdownImageSrcWithWidth(sized, 45, false)),
    { src, width: 45, bordered: false, figure: options });
  const html = await renderMarkdown(picture());
  assert.ok(html.includes('src="' + src + '"'));
  assert.ok(!html.includes("#mw-width"));
  assert.match(html, /mw-figure-right/);
  assert.match(html, /width:35%/);
  assert.match(html, /data-border="true"/);
  assert.match(html, /class="katex"/);
  assert.equal(markdownImageSrcWithWidth(src, 40, true), src + "#mw-width-40&mw-border");
  assert.doesNotThrow(() => markdownImageSizingFromSrc(src + "#%xx"));
});

test("Dragging across the column keeps the caption and relative position through resize and rendering", async () => {
  for (const [x, placement] of [[0, "left"], [24, "left"], [76, "right"], [100, "right"]]) {
    const figure = wrapFigure(options, x, 3);
    const resized = markdownImageSrcWithWidth(markdownImageSrcWithWidth(src, 35, true, figure), 50, true);
    const parsed = markdownImageSizingFromSrc(resized);
    assert.equal(horizontalPosition(parsed.figure), x);
    assert.equal(parsed.figure.placement, placement);
    assert.equal(parsed.figure.caption, options.caption);
    assert.equal(parsed.figure.rows, 3);
    const html = await renderMarkdown("![Exemple](" + resized + ")\nUne forêt.");
    assert.ok(html.includes("mw-figure-" + placement));
    assert.ok(html.includes("--mw-rows:3"));
    if (x === 24 || x === 76) {
      assert.equal(figureInset(figure, 35), 15.6);
      assert.ok(html.includes("--mw-inset:12%"));
    }
  }
});

test("Offsets cannot inject CSS or create unbounded space", async () => {
  for (const values of [
    { placement: "center", inset: 20, rows: 4 },
    { placement: "left", inset: "2%;position:fixed", rows: "999" },
    { placement: "right", inset: 51, rows: 9999 },
    { placement: "left", inset: -1, rows: -3 }
  ]) {
    const html = await renderMarkdown(picture(values));
    assert.doesNotMatch(html, /--mw-(inset|rows)|position:fixed/);
  }
});

test("The four placements support optional captions, including viewer-only captions", async () => {
  for (const placement of ["left", "center", "right", "inline"]) {
    const html = await renderMarkdown(picture({ placement, caption: "Visible on click", hideCaption: true }));
    assert.ok(html.includes("mw-figure-" + placement));
    assert.ok(!html.includes("mw-figure-caption"));
    assert.equal(decodeFigure(html.match(/data-mw-figure="([^"]+)"/)[1]).caption, "Visible on click");
  }
});

test("Links resolve forward and backward in the same text and follow moved figures", async () => {
  const link = "[figure](#mw-figure-abcdefgh)";
  const other = picture({ key: "another1", placement: "center" });
  for (const [markdown, n] of [[link + "\n" + picture() + "\n" + other, 1], [other + "\n" + picture() + "\n" + link, 2]]) {
    const html = await renderMarkdown(markdown);
    assert.ok(html.includes('class="mw-figure-link">figure ' + n + "</a>"));
    assert.ok(html.includes("<strong>Figure 2</strong>"));
  }
  assert.ok(!(await renderMarkdown("`" + link + "`\n\n" + picture())).includes("mw-figure-link"));
  const duplicate = await renderMarkdown(picture() + "\n" + picture());
  assert.equal(duplicate.match(/id="mw-figure-abcdefgh"/g)?.length, 1);
});

test("Only a pasted duplicate gets a fresh number key, along with its own references", () => {
  const source = picture() + "\nSee [figure](#mw-figure-abcdefgh)";
  const next = () => "newimage";
  assert.equal(pastedFigures(source, "", next), source);
  const [copy, link] = pastedFigures(source, picture(), next).split("\n");
  assert.equal(link, "See [figure](#mw-figure-newimage)");
  const url = copy.slice("![Triangle](".length, -1);
  assert.deepEqual(markdownImageSizingFromSrc(url), {
    src, width: 35, bordered: true, figure: { ...options, key: "newimage" }
  });
});

test("Metadata is bounded, caption HTML is inert, and links cannot run code", async () => {
  assert.equal(decodeFigure("not+a+figure"), undefined);
  assert.equal(imageSourceUrl("javascript:alert(1)"), undefined);
  const hostile = { key: 'id" onclick="alert(1)', placement: "left;bad", reference: -1,
    source: "data:text/html,test", caption: '<script>hi</script> <img onerror=x> $a$' };
  const rendered = await renderMarkdown(picture(hostile));
  assert.ok(!rendered.includes("<script") && !rendered.includes("onclick=") && !rendered.includes("<img onerror="));
  assert.match(rendered, /mw-figure-center/);
  assert.deepEqual(decodeFigure(rendered.match(/data-mw-figure="([^"]+)"/)[1]), { caption: hostile.caption });
  assert.ok(!figureCaptionHtml("$\\href{javascript:alert(1)}{link}$").includes("<a "));
});

test("Inline formatting, links, TeX and translated aliases coexist in captions", async () => {
  const caption = "**Angle** *ou* _arc_ [[angle|le $x_1$]] [preuve](/problems/angle) [Web](https://ex.org/a?x=3&y=4)";
  const document = picture({ ...options, caption });
  const html = await renderMarkdown(document, new Set(), true, () => ({
    href: "/concepts/translated-angle", language: "fr", expectedLanguage: "en"
  }));
  assert.match(html, /<strong>Angle<\/strong> <em>ou<\/em> <u>arc<\/u>/);
  assert.match(html, /href="\/concepts\/translated-angle">le <span class="katex"/);
  assert.match(html, /content-language-fallback/);
  assert.match(html, /href="\/problems\/angle" class="markdown-problem-link"/);
  assert.match(html, /href="https:\/\/ex.org\/a\?x=3&amp;y=4" target="_blank" rel="noopener noreferrer nofollow ugc"/);
  assert.match(await renderMarkdown(document, new Set(["angle"])), /wiki-link missing/);
  assert.deepEqual(extractWikiLinks(document).map(link => link.targetSlug), ["angle"]);
  assert.deepEqual(extractWikiLinks("~~~\n" + document + "\n~~~"), []);
});

test("Reordering and deleting pages updates viewer-only captions without altering credits or examples", async () => {
  const original = picture({ ...options, hideCaption: true, caption: "[suite](#page-2) et [fin](#page-3)" });
  const example = "`" + original + "`";
  const source = original + " [fin](#page-3)\n\n" + example;
  const next = articlePageLinkChanges(source, [1, 0, 2]).reverse().reduce(
    (text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), source);
  assert.deepEqual(decodeFigure(next.match(/mw-fig-([\w-]+)/)[1]),
    { ...options, hideCaption: true, caption: "suite et [fin](#page-2)" });
  assert.ok(next.endsWith(" [fin](#page-2)\n\n" + example));
  const html = resolveArticlePageLinks(await renderMarkdown(next), 2, { version: "3" });
  assert.match(html, /class="mw-viewer-caption" hidden>suite et <a href="\?version=3&amp;page=2#exploration-text">fin<\/a>/);
});

test("Captions never inject HTML, embed images or nest links", async () => {
  for (const href of ["javascript:alert(1)", "data:text/html,test", "java&#x73;cript:alert", "//example.org", "/\\example.org", "https://u:p@ex.org/"]) {
    assert.doesNotMatch(figureCaptionHtml("[click](" + href + ")"), /<a\b/);
  }
  assert.doesNotMatch(figureCaptionHtml('[[x|<img onerror=x>]] ![image](https://x.org/) <svg> <a href="x">'), /<img|<svg|href="x"/);
  const html = await renderMarkdown("[" + picture({ caption: "[B](/problems/b)" }) + "](https://example.org)");
  assert.match(html, /<a [^>]+><img [^>]+><\/a><span class="mw-figure-caption"><a href="\/problems\/b"/);
  assert.match(figureCaptionHtml("[[<img onerror=x>|]]"), /&lt;img/);
});
