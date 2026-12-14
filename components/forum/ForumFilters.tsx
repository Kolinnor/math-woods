"use client";

import { FORUM_CATEGORIES } from "@/lib/forum-policy";
import { forumCopy } from "@/lib/forum-copy";

export function ForumFilters({ locale, query, category, language, view, hidden }: { locale: "fr" | "en"; query: string; category: string; language: string; view: string; hidden: boolean }) {
  const copy = forumCopy[locale];
  return <form action="/forum" className="forum-filters" onSubmit={event => {
    const data = new FormData(event.currentTarget);
    document.cookie = `mw-forum-language=${encodeURIComponent(String(data.get("language") ?? ""))}; Path=/forum; Max-Age=31536000; SameSite=Lax`;
    document.cookie = `mw-forum-category=${encodeURIComponent(String(data.get("category") ?? ""))}; Path=/forum; Max-Age=31536000; SameSite=Lax`;
  }}>
    <input type="hidden" name="view" value={view} />
    {hidden && <input type="hidden" name="hidden" value="1" />}
    <label className="forum-search"><span className="sr-only">{copy.search}</span><input type="search" name="q" placeholder={locale === "fr" ? "Chercher dans le forum…" : "Search the forum…"} defaultValue={query} maxLength={200} /></label>
    <label><span className="sr-only">{copy.category}</span><select name="category" defaultValue={category}>
      <option value="">{copy.allCategories}</option>{FORUM_CATEGORIES.map(key => <option value={key} key={key}>{copy.categories[key]}</option>)}
    </select></label>
    <label><span className="sr-only">{copy.language}</span><select name="language" defaultValue={language}><option value="">{copy.allLanguages}</option><option value="fr">Français</option><option value="en">English</option></select></label>
    <button type="submit">{copy.searchButton}</button>
  </form>;
}
