export const MAX_ADDITIONAL_CONCEPT_LINKS = 30;

export function parseAdditionalConceptSlugs(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_ADDITIONAL_CONCEPT_LINKS ||
      value.some(slug => typeof slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 160)) {
    throw new Error("Invalid additional concept links.");
  }
  return [...new Set(value)] as string[];
}

export function submittedAdditionalConceptSlugs(form: FormData, previous: string[] = []) {
  const raw = form.get("additionalConceptSlugs");
  if (raw === null) return previous;
  if (typeof raw !== "string" || raw.length > 6000) throw new Error("Invalid additional concept links.");
  return parseAdditionalConceptSlugs(JSON.parse(raw));
}

export const MAX_LINK_NOTATION = 120;

type AdditionalLinks = {
  additionalConceptSlugs?: string[];
  additionalConceptNotations?: unknown;
};

export function parseAdditionalConceptNotations(value: unknown, slugs: string[]): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > MAX_ADDITIONAL_CONCEPT_LINKS) {
    throw new Error("Invalid concept notations.");
  }
  const entries = Object.entries(value).filter(([slug]) => slugs.includes(slug));
  return Object.fromEntries(entries.flatMap(([slug, raw]) => {
    if (typeof raw !== "string" || raw.length > MAX_LINK_NOTATION || /[\u0000-\u001f]/.test(raw)) {
      throw new Error("Invalid concept notation.");
    }
    const notation = raw.trim();
    return notationMarkdown(notation) ? [[slug, notation]] : [];
  }));
}

export function submittedAdditionalConceptLinks(form: FormData, previous?: AdditionalLinks) {
  const additionalConceptSlugs = submittedAdditionalConceptSlugs(form, previous?.additionalConceptSlugs);
  const raw = form.get("additionalConceptNotations");
  if (raw !== null && (typeof raw !== "string" || raw.length > 16000)) throw new Error("Invalid concept notations.");
  const additionalConceptNotations = parseAdditionalConceptNotations(
    raw === null ? previous?.additionalConceptNotations : JSON.parse(raw), additionalConceptSlugs
  );
  return { additionalConceptSlugs, additionalConceptNotations };
}

export function additionalLinkLabels(source?: AdditionalLinks | null) {
  const slugs = source?.additionalConceptSlugs ?? [];
  const notations = parseAdditionalConceptNotations(source?.additionalConceptNotations, slugs);
  return slugs.map(slug => Object.hasOwn(notations, slug) ? notations[slug] + " : " + slug : slug);
}

export function notationMarkdown(notation: string) {
  const formula = notation.trim().replace(/^\$\$(.*)\$\$$|^\$(.*)\$$|^\\\((.*)\\\)$/, "$1$2$3").trim();
  // Keep a single inline formula, even when a pasted label contains extra dollar signs.
  return formula ? "$" + formula.replace(/(?<!\\)\$/g, "\\$") + "$" : "";
}

export function additionalLinksCopy(locale: string) {
  return locale === "fr" ? {
    title: "Liens complémentaires", add: "Ajouter des liens à la page", search: "Rechercher un concept…",
    notation: "Notation LaTeX (facultative)",
    help: "Ces liens publics apparaissent en premier dans le menu latéral. Vous pouvez préciser une notation comme $\\ell_1$. Un concept déjà cité dans le texte est retiré de cette liste à l’enregistrement. Évitez les indices qui dévoilent la solution.",
    remove: "Retirer", empty: "Aucun concept trouvé.", loading: "Recherche…", error: "La recherche a échoué. Réessayez.",
    limit: "30 liens maximum.",
  } : {
    title: "Additional links", add: "Add links to this page", search: "Search for a concept…",
    notation: "LaTeX notation (optional)",
    help: "These public links appear first in the sidebar. You can give each concept a notation such as $\\ell_1$. Links already included in the text are removed from this list when you save. Avoid giving away the solution.",
    remove: "Remove", empty: "No concepts found.", loading: "Searching…", error: "Search failed. Please try again.",
    limit: "Up to 30 links.",
  };
}

export type AdditionalConceptLink = { slug: string; title: string; language?: string; notation?: string };
