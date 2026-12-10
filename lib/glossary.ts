import { MATH_WOODS_KATEX_MACROS } from "./latex-macros.ts";
import { findLatexRanges } from "./latex-ranges.ts";
import { parentProblemDomainForCode, parseDomainCode } from "./domains.ts";

export const GLOSSARY_LIMITS = {
  latex: 300,
  meaning: 600
} as const;

export type GlossaryEntryLike = {
  id: number;
  latex: string;
  domainCode: string;
  meaningFr: string;
  meaningEn: string;
};

// Commands whose single argument may be written without braces (`\mathbb Q` = `\mathbb{Q}`).
const ONE_ARGUMENT_COMMANDS = new Set([
  "\\mathbb", "\\mathcal", "\\mathfrak", "\\mathscr", "\\mathrm", "\\mathbf", "\\mathsf",
  "\\mathit", "\\mathtt", "\\boldsymbol", "\\bm", "\\operatorname", "\\overline", "\\widehat",
  "\\widetilde", "\\hat", "\\tilde", "\\bar", "\\vec", "\\dot", "\\ddot"
]);

// Sizing and spacing commands that do not change the meaning of a notation.
const IGNORED_TOKENS = new Set([
  "\\left", "\\right", "\\middle", "\\big", "\\Big", "\\bigg", "\\Bigg", "\\bigl", "\\bigr",
  "\\Bigl", "\\Bigr", "\\biggl", "\\biggr", "\\Biggl", "\\Biggr", "\\displaystyle",
  "\\textstyle", "\\,", "\\;", "\\:", "\\!", "\\ ", "\\quad", "\\qquad", "\\limits", "\\nolimits"
]);

// Common synonyms, mapped to a single spelling.
const TOKEN_ALIASES: Record<string, string> = {
  "\\le": "\\leq",
  "\\ge": "\\geq",
  "\\ne": "\\neq",
  "\\dfrac": "\\frac",
  "\\tfrac": "\\frac",
  "\\to": "\\rightarrow",
  "\\gets": "\\leftarrow",
  "\\land": "\\wedge",
  "\\lor": "\\vee",
  "\\lnot": "\\neg",
  "\\vert": "|",
  "\\lvert": "|",
  "\\rvert": "|",
  "\\Vert": "\\|",
  "\\lVert": "\\|",
  "\\rVert": "\\|",
  "\\lbrace": "\\{",
  "\\rbrace": "\\}",
  "\\varnothing": "\\emptyset"
};

function rawLatexTokens(latex: string) {
  return latex.match(/\\[A-Za-z]+|\\[^A-Za-z]|\S/g) ?? [];
}

const EXPANDED_MACROS = new Map(
  Object.entries(MATH_WOODS_KATEX_MACROS).map(([name, expansion]) => [name, rawLatexTokens(expansion)])
);

/**
 * Splits a formula into comparable tokens: Math Woods macros are expanded (`\R` → `\mathbb{R}`),
 * spacing and sizing commands are dropped and a few synonyms are unified, so that equivalent
 * spellings of the same notation match.
 */
export function glossaryLatexTokens(latex: string): string[] {
  const expanded = rawLatexTokens(latex).flatMap((token) => EXPANDED_MACROS.get(token) ?? [token]);
  const tokens: string[] = [];

  for (let index = 0; index < expanded.length; index += 1) {
    const token = TOKEN_ALIASES[expanded[index]] ?? expanded[index];
    if (IGNORED_TOKENS.has(token)) continue;
    tokens.push(token);

    if (ONE_ARGUMENT_COMMANDS.has(token)) {
      const next = expanded[index + 1];
      if (next && next !== "{" && !IGNORED_TOKENS.has(next)) {
        tokens.push("{", TOKEN_ALIASES[next] ?? next, "}");
        index += 1;
      }
    }
  }

  return tokens;
}

export function glossaryLatexKey(latex: string) {
  return glossaryLatexTokens(latex).join(" ");
}

function containsTokenSequence(haystack: readonly string[], needle: readonly string[]) {
  if (needle.length === 0 || needle.length > haystack.length) return false;

  outer: for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[start + offset] !== needle[offset]) continue outer;
    }
    return true;
  }

  return false;
}

export function markdownFormulas(markdown: string) {
  return findLatexRanges(markdown).map((range) => range.formula);
}

/** Glossary entries whose notation appears in one of the formulas of a Markdown text. */
export function glossaryEntriesInMarkdown<T extends Pick<GlossaryEntryLike, "latex">>(
  entries: readonly T[],
  markdown: string
): T[] {
  const formulas = markdownFormulas(markdown).map(glossaryLatexTokens);
  if (formulas.length === 0) return [];

  return entries.filter((entry) => {
    const needle = glossaryLatexTokens(entry.latex);
    return formulas.some((formula) => containsTokenSequence(formula, needle));
  });
}

/**
 * Several entries may share a notation, one per subdomain. For each notation found,
 * keep the entries of the content's subdomains, else of the same parent domain, else
 * all of them (each one shows its subdomain).
 */
export function resolveGlossaryEntriesByDomain<T extends Pick<GlossaryEntryLike, "latex" | "domainCode">>(
  entries: readonly T[],
  domainCodes: readonly string[]
): T[] {
  const codes = new Set(domainCodes.map((code) => parseDomainCode(code)));
  const parents = new Set([...codes].map((code) => parentProblemDomainForCode(code)?.value).filter(Boolean));
  const byNotation = new Map<string, T[]>();
  for (const entry of entries) {
    const key = glossaryLatexKey(entry.latex);
    byNotation.set(key, [...(byNotation.get(key) ?? []), entry]);
  }
  return [...byNotation.values()].flatMap((group) => {
    if (group.length === 1) return group;
    const exact = group.filter((entry) => codes.has(parseDomainCode(entry.domainCode)));
    if (exact.length) return exact;
    const sameParent = group.filter((entry) => parents.has(parentProblemDomainForCode(entry.domainCode)?.value));
    return sameParent.length ? sameParent : group;
  });
}

/** Glossary entries to show under a problem or concept: notations found, resolved by domain. */
export function glossaryEntriesForContent<T extends Pick<GlossaryEntryLike, "latex" | "domainCode">>(
  entries: readonly T[],
  markdown: string,
  domainCodes: readonly string[]
): T[] {
  return resolveGlossaryEntriesByDomain(glossaryEntriesInMarkdown(entries, markdown), domainCodes);
}

export function glossaryMeaning(entry: Pick<GlossaryEntryLike, "meaningFr" | "meaningEn">, locale: string) {
  const french = entry.meaningFr.trim();
  const english = entry.meaningEn.trim();
  return locale === "fr" ? french || english : english || french;
}

/** Text used to sort entries alphabetically: formulas, Markdown marks and leading symbols are ignored. */
export function glossarySortKey(meaning: string) {
  return meaning
    .replace(/\[\[[^\]|\n]+\|([^\]\n]+)\]\]/g, "$1")
    .replace(/\[\[([^\]\n]+)\]\]/g, "$1")
    .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, "$1")
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$|\\\([\s\S]*?\\\)/g, " ")
    .replace(/[*_`[\]()#>~]/g, "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .trim();
}

export function sortGlossaryEntries<T extends Pick<GlossaryEntryLike, "meaningFr" | "meaningEn" | "latex">>(
  entries: readonly T[],
  locale: string
): T[] {
  const collator = new Intl.Collator(locale === "fr" ? "fr" : "en", { sensitivity: "base", numeric: true });
  return [...entries].sort(
    (left, right) =>
      collator.compare(glossarySortKey(glossaryMeaning(left, locale)), glossarySortKey(glossaryMeaning(right, locale))) ||
      collator.compare(left.latex, right.latex)
  );
}

/** First letter used to group the list (A, B, …); "#" for meanings that do not start with a letter. */
export function glossaryInitial(meaning: string, locale: string) {
  const first = glossarySortKey(meaning).charAt(0);
  if (!first || !/\p{L}/u.test(first)) return "#";
  return first.normalize("NFD").replace(/\p{M}/gu, "").toLocaleUpperCase(locale);
}


export function glossaryCopy(locale: string) {
  return locale === "fr"
    ? {
        title: "Glossaire des notations",
        eyebrow: "Notations",
        description:
          "Les symboles et notations mathématiques utilisés sur Math Woods, avec leur signification.",
        shown: (count: number) => `${count} notation${count > 1 ? "s" : ""}`,
        search: "Rechercher une notation ou un sens…",
        rendered: "Symbole",
        code: "Code LaTeX",
        meaning: "Signification",
        empty: "Aucune notation ne correspond.",
        emptyGlossary: "Le glossaire est encore vide.",
        unavailable: "Le glossaire n’est pas encore disponible.",
        add: "Ajouter une notation",
        edit: "Modifier",
        save: "Enregistrer",
        cancel: "Annuler",
        invalidLatex: "Indiquez le code LaTeX de la notation.",
        delete: "Supprimer",
        confirmDelete: "Supprimer cette notation du glossaire ?",
        latexLabel: "Code LaTeX (sans $)",
        latexPlaceholder: "\\mathcal{C}([0,1])",
        meaningFrLabel: "Signification (français)",
        meaningFrPlaceholder: "Ensemble des fonctions continues de $[0,1]$ dans $\\mathbb{R}$",
        meaningEnLabel: "Signification (anglais)",
        meaningHelp: "Remplissez au moins une des deux langues ; l’autre s’affiche à défaut. Le LaTeX entre $ est accepté. Pour relier un mot à un concept, sélectionnez-le puis faites un clic droit.",
        missingMeaning: "Indiquez une signification.",
        meaningEnPlaceholder: "Set of continuous functions from $[0,1]$ to $\\mathbb{R}$",
        adminHelp:
          "La notation est reconnue dans les énoncés même si elle est écrite autrement : espaces, \\mathbb Q ou \\Q pour \\mathbb{Q}, \\le pour \\leq, \\left( pour (.",
        problemSummary: "Notations de l’énoncé",
        conceptSummary: "Notations de ce concept",
        domainLabel: "Sous-domaine",
        domainPlaceholder: "Choisir un sous-domaine",
        domainHelp: "Une même notation peut avoir un sens différent selon le domaine : le sous-domaine permet d’afficher le bon sens sous chaque problème ou concept.",
        problemHelp: "Signification des notations utilisées dans cet énoncé.",
        openGlossary: "Tout le glossaire",
        duplicate: "Cette notation existe déjà dans le glossaire pour ce sous-domaine.",
        saved: "Notation enregistrée."
      }
    : {
        title: "Notation glossary",
        eyebrow: "Notation",
        description: "The mathematical symbols and notation used on Math Woods, with their meaning.",
        shown: (count: number) => `${count} notation${count === 1 ? "" : "s"}`,
        search: "Search for a notation or a meaning…",
        rendered: "Symbol",
        code: "LaTeX code",
        meaning: "Meaning",
        empty: "No notation matches.",
        emptyGlossary: "The glossary is still empty.",
        unavailable: "The glossary is not available yet.",
        add: "Add a notation",
        edit: "Edit",
        save: "Save",
        cancel: "Cancel",
        invalidLatex: "Enter the LaTeX code of the notation.",
        delete: "Delete",
        confirmDelete: "Delete this notation from the glossary?",
        latexLabel: "LaTeX code (without $)",
        latexPlaceholder: "\\mathcal{C}([0,1])",
        meaningFrLabel: "Meaning (French)",
        meaningFrPlaceholder: "Ensemble des fonctions continues de $[0,1]$ dans $\\mathbb{R}$",
        meaningEnLabel: "Meaning (English)",
        meaningHelp: "Fill in at least one language; the other one is shown as a fallback. LaTeX between $ is accepted. To link a word to a concept, select it and right-click.",
        missingMeaning: "Enter a meaning.",
        meaningEnPlaceholder: "Set of continuous functions from $[0,1]$ to $\\mathbb{R}$",
        adminHelp:
          "The notation is recognised in statements even when written differently: spaces, \\mathbb Q or \\Q for \\mathbb{Q}, \\le for \\leq, \\left( for (.",
        problemSummary: "Notation in this statement",
        conceptSummary: "Notation in this concept",
        domainLabel: "Subdomain",
        domainPlaceholder: "Choose a subdomain",
        domainHelp: "The same notation can mean different things depending on the field: the subdomain shows the right meaning under each problem or concept.",
        problemHelp: "Meaning of the notation used in this statement.",
        openGlossary: "Full glossary",
        duplicate: "This notation is already in the glossary for this subdomain.",
        saved: "Notation saved."
      };
}
