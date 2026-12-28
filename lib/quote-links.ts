import type { Route } from "next";

export function quoteHref(slug: string, library = false, filters = "") {
  const params = new URLSearchParams(filters);
  params.set("quote", slug);
  return `${library ? "/library/quotes" : "/quotes"}?${params}#quote-${encodeURIComponent(slug)}` as Route;
}

export function quoteEditorHref(mode: "add" | "edit" | "translate", slug = "1", filters = "") {
  const params = new URLSearchParams(filters);
  params.set(mode, slug);
  return `/library/quotes?${params}#quote-editor` as Route;
}
