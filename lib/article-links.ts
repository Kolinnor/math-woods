export type ArticleLink = {
  type: "concept" | "problem";
  slug: string;
  language?: "fr" | "en";
};

export type ArticlePreview = {
  titleHtml: string;
  bodyHtml: string;
  label: string;
  href: string;
  language: string;
  isExercise?: boolean;
};

// Only intercept page links. Anchors, tabs, editing routes and foreign sites
// have their own destinations, even when their paths contain a matching slug.
export function articleLinkTarget(href: string, origin = "https://mathwoods.org"): ArticleLink | null {
  if (!href || href.includes("#") || !/^(?:\/(?!\/)|https?:\/\/)/i.test(href)) return null;
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.username || url.password || (url.origin !== origin && !/^https?:\/\/(?:www\.)?mathwoods\.org$/i.test(url.origin))) return null;
  const match = /^\/(concepts|problems)\/([a-z0-9-]{1,160})\/?$/.exec(url.pathname);
  if (!match || match[2] === "new" || (match[1] === "concepts" && match[2] === "random")) return null;
  const language = url.searchParams.get("viewLanguage");
  if (url.search && (url.searchParams.size !== 1 || (language !== "fr" && language !== "en"))) return null;
  return { type: match[1] === "concepts" ? "concept" : "problem", slug: match[2],
    ...(language === "en" || language === "fr" ? { language } : {}) };
}
