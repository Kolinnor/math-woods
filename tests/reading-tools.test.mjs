import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../lib/markdown.ts";
import { splitConceptNote, withConceptNote } from "../lib/concept-note.ts";
import { referenceParts, presentationTargets, referencePartKey } from "../lib/reference-parts.ts";

test("a paragraph between projection questions preserves the starting number and math", async () => {
  const html = await renderMarkdown("1) Justifier.\n\nOn pose $p$ la projection.\n2) Déterminer $M$.\n3) Calculer $M^2$.\n4) Conclure.");
  assert.match(html, /<ol start="2">\s*<li>Déterminer/);
  assert.equal(html.match(/<li>/g)?.length, 4);
  assert.match(html, /katex/);
  assert.match(await renderMarkdown("Texte\n2)a) Question"), /<ol start="2">\s*<li><strong>a\)<\/strong>/);
  assert.doesNotMatch(await renderMarkdown("\u0060\u0060\u0060\nTexte\n2) exemple\n\u0060\u0060\u0060"), /<ol/);
});

test("a disambiguation note round-trips independently of aliases and ordinary quotes", () => {
  const body = "> Quotation\n\nBody", note = "See [[Topology]].";
  assert.deepEqual(splitConceptNote(body), { note: "", body });
  assert.deepEqual(splitConceptNote(withConceptNote(body, note)), { note, body });
  assert.equal(withConceptNote(body, ""), body);
  assert.equal(withConceptNote("", note), "");
});

test("book pages preserve the introduction and group translated locators", () => {
  const work = referenceParts("Intro\n## Livre I\nA\n### 1\nEx\n## Livre II\nB\n## Sources\nC", [{locator:"Book 1, proposition 4"}], true);
  assert.equal(work.parts.length, 2);
  assert.match(work.parts[0].markdown, /### 1/);
  assert.equal(work.parts[1].markdown.trim(), "B");
  assert.match(work.introduction, /Intro[\s\S]*Sources/);
  assert.equal(referencePartKey("Chapitre IX, p. 8"), referencePartKey("Chapter 9"));
  assert.equal(referencePartKey("Livre CIVIL"), null);
  assert.equal(referenceParts("~~~\n## Livre I\n~~~", [], true).parts.length, 0);
  assert.deepEqual([...presentationTargets('<a href="/problems/test?viewLanguage=en#x">a</a><a href="https://example.com/concepts/example">b</a>')], ["/problems/test"]);
});
