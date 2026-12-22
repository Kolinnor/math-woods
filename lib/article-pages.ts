import { CONTENT_LIMITS } from "./content-limits.ts";

// The first page keeps the original field so existing revisions and drafts still work.
export function articlePages(text: { bodyMarkdown: string; additionalPages: string[] }) {
  return [text.bodyMarkdown, ...text.additionalPages];
}

export function submittedArticlePages(data: FormData, publish: boolean, fr: boolean) {
  const values = data.getAll("bodyMarkdown");
  if (!values.length || values.length > CONTENT_LIMITS.articlePages || values.some(v => typeof v !== "string")) {
    throw new Error(fr ? "Vérifiez les pages de l’exploration." : "Check the exploration pages.");
  }
  const pages = values.map(value => String(value).trim());
  if (pages.reduce((total, page) => total + page.length, 0) > CONTENT_LIMITS.markdown) {
    const limit = CONTENT_LIMITS.markdown.toLocaleString(fr ? "fr-FR" : "en-US");
    throw new Error(fr ? `Le texte de toutes les pages est limité à ${limit} caractères.`
      : `The text across all pages is limited to ${limit} characters.`);
  }
  const empty = pages.indexOf("");
  if (publish && empty !== -1) {
    throw new Error(fr ? `La page ${empty + 1} est vide. Complétez-la ou retirez-la avant de publier.`
      : `Page ${empty + 1} is empty. Fill it in or remove it before publishing.`);
  }
  return pages;
}

export function articlePageNumber(value: unknown, count: number = CONTENT_LIMITS.articlePages) {
  const page = typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : 1;
  return page <= count ? page : 1;
}

export function atArticlePage(href: string, page: number) {
  return page > 1 ? href + (href.includes("?") ? "&" : "?") + "page=" + page : href;
}
