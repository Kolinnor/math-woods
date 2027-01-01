// The link stays usable as a normal catalogue link outside an article.
export const ELEMENTS_SLUG = "legacy-origin-51758a9b1e653ee7";
const path = "/library/references/" + ELEMENTS_SLUG;

export function euclidHref(treeBook?: number) {
  return path + (treeBook ? "?tree=" + treeBook : "") + "#carte-propositions";
}

export function euclidEmbed(href: string) {
  const relative = href.replace(/^https:\/\/(?:www\.)?mathwoods\.org(?=\/)/i, "");
  if (relative === euclidHref()) return { initialBook: 1, initialTree: false };
  const book = Number(relative.match(/\?tree=([1-9]|1[0-3])#carte-propositions$/)?.[1]);
  if (book && relative === euclidHref(book)) return { initialBook: book, initialTree: true };
}
