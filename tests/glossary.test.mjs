import test from "node:test";
import assert from "node:assert/strict";
import {
  glossaryEntriesInMarkdown,
  glossaryInitial,
  glossaryLatexKey,
  glossaryMeaning,
  sortGlossaryEntries
} from "../lib/glossary.ts";

const r = String.raw;
const entry = (id, latex, meaningFr, meaningEn = "") => ({ id, latex, meaningFr, meaningEn });

test("equivalent spellings of a notation share the same key", () => {
  const key = glossaryLatexKey(r`\mathbb{Q}`);
  assert.equal(glossaryLatexKey(r`\mathbb Q`), key);
  assert.equal(glossaryLatexKey(r`\Q`), key);
  assert.equal(glossaryLatexKey(r`\mathbb{ Q }`), key);
  assert.equal(glossaryLatexKey(r`\mathcal{C}\left([0, 1]\right)`), glossaryLatexKey(r`\mathcal{C}([0,1])`));
  assert.equal(glossaryLatexKey(r`a \le b`), glossaryLatexKey(r`a\leq b`));
  assert.notEqual(glossaryLatexKey(r`\mathbb{Q}`), glossaryLatexKey(r`\mathbb{R}`));
});

test("finds the notation used in the formulas of a statement", () => {
  const entries = [
    entry(1, r`\mathbb{Q}`, "Ensemble des nombres rationnels"),
    entry(2, r`\mathcal{C}([0,1])`, "Fonctions continues sur $[0,1]$"),
    entry(3, r`\mathbb{R}`, "Ensemble des nombres réels"),
    entry(4, r`\in`, "Appartenance"),
    entry(5, r`\mathbb{Z}`, "Entiers relatifs")
  ];
  const markdown = r`Soit $f \in \mathcal C\left([0, 1]\right)$ telle que $f(\Q) \subset \mathbb Q$.

$$\inf_{x} f(x) = 0$$

` + "`$\\mathbb{Z}$` reste du code.";
  assert.deepEqual(glossaryEntriesInMarkdown(entries, markdown).map(({ id }) => id), [1, 2, 4]);
});

test("a command does not match a longer command, and text outside formulas is ignored", () => {
  const entries = [entry(1, r`\in`, "Appartenance")];
  assert.deepEqual(glossaryEntriesInMarkdown(entries, r`$\inf_x f(x)$`), []);
  assert.deepEqual(glossaryEntriesInMarkdown(entries, r`Pas de formule ici, \in.`), []);
  assert.deepEqual(glossaryEntriesInMarkdown(entries, r`$x \in A$`).map(({ id }) => id), [1]);
});

test("sorts alphabetically by meaning, ignoring formulas, accents and case", () => {
  const entries = [
    entry(1, r`\mathbb{Z}`, "Entiers relatifs", "Integers"),
    entry(2, r`\emptyset`, "Ensemble vide", "Empty set"),
    entry(3, r`\mathcal{C}([0,1])`, r`$\mathcal{C}$ : fonctions continues`, "Continuous functions"),
    entry(4, r`\aleph_0`, "Écart", "")
  ];
  assert.deepEqual(sortGlossaryEntries(entries, "fr").map(({ id }) => id), [4, 2, 1, 3]);
  assert.deepEqual(sortGlossaryEntries(entries, "en").map(({ id }) => id), [3, 4, 2, 1]);
  assert.equal(glossaryMeaning(entries[3], "en"), "Écart");
  assert.equal(glossaryInitial("Écart", "fr"), "E");
  assert.equal(glossaryInitial("$x$ : fonctions", "fr"), "F");
});

test("sorts concept links by their displayed text", () => {
  const entries = [
    entry(1, r`\mathbb{Z}[X]`, "[[polynomial|Polynômes]] à coefficients entiers"),
    entry(2, r`\mathbb{N}`, "[[natural-number]] naturels"),
    entry(3, r`\mathbb{Q}`, "Nombres [rationnels](/concepts/rational)")
  ];
  assert.deepEqual(sortGlossaryEntries(entries, "fr").map(({ id }) => id), [2, 3, 1]);
  assert.equal(glossaryInitial(entries[0].meaningFr, "fr"), "P");
});

test("a notation with several meanings is resolved by the content's domain", async () => {
  const { glossaryEntriesForContent } = await import("../lib/glossary.ts");
  const entries = [
    { id: 1, latex: r`\mathcal{C}`, domainCode: "general-topology", meaningFr: "Ensemble de Cantor", meaningEn: "" },
    { id: 2, latex: r`\mathcal C`, domainCode: "category-theory", meaningFr: "Catégorie", meaningEn: "" },
    { id: 3, latex: r`\mathbb{R}`, domainCode: "other", meaningFr: "Réels", meaningEn: "" }
  ];
  const ids = (markdown, domains) => glossaryEntriesForContent(entries, markdown, domains).map((entry) => entry.id).sort();
  // Exact subdomain first; a lone notation is always shown.
  assert.deepEqual(ids(r`Soit $\mathcal{C}$ et $x\in\R$.`, ["category-theory"]), [2, 3]);
  // No domain matches: every meaning is listed.
  assert.deepEqual(ids(r`Soit $\mathcal{C}$.`, ["algebra-groups"]), [1, 2]);
  // Same parent domain when no exact subdomain matches.
  const sameParent = [
    { id: 4, latex: "G", domainCode: "algebra-groups", meaningFr: "Groupe", meaningEn: "" },
    { id: 5, latex: "G", domainCode: "graphs-discrete-math", meaningFr: "Graphe", meaningEn: "" }
  ];
  assert.deepEqual(glossaryEntriesForContent(sameParent, "$G$", ["algebra-fields"]).map((entry) => entry.id), [4]);
  assert.deepEqual(glossaryEntriesForContent(sameParent, "Pas de formule.", ["algebra"]), []);
});
