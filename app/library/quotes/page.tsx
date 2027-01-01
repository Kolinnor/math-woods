import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Plus } from "lucide-react";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { LibraryPagination } from "@/components/library/LibraryPagination";
import { LibraryCatalogueForm, LibraryLanguageFilter } from "@/components/library/LibraryCatalogueForm";
import { QuoteEditor } from "@/components/quotes/QuoteEditor";
import { QuoteList, quoteListInclude } from "@/components/quotes/QuoteList";
import { quoteEditorHref, quoteHref } from "@/lib/quote-links";
import { redirect } from "next/navigation";
import { getLibraryContributor } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { libraryPage } from "@/lib/library";
import { canUseAdminTools, canUseModerationTools } from "@/lib/permissions";
import { matchingSearchTextIds } from "@/lib/search-text-db";
import { quoteSearch } from "@/lib/quote-search";

type Filters = {
  q?: string; language?: string; author?: string; status?: string; sort?: string; page?: string; since?: string;
  add?: string; edit?: string; translate?: string; quote?: string;
};

export default async function LibraryQuotesPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const [user, locale, params] = await Promise.all([getLibraryContributor(), getInterfaceLocale(), searchParams]);
  const fr = locale === "fr";
  const canEdit = Boolean(user && canUseModerationTools(user));
  const admin = Boolean(user && canUseAdminTools(user));
  const title = fr ? "Citations" : "Quotes";
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 160) : undefined;
  const author = typeof params.author === "string" ? params.author.trim().slice(0, 160) : undefined;
  const language = ["fr", "en"].includes(params.language ?? "") ? params.language : undefined;
  const status = admin && ["eligible", "archived"].includes(params.status ?? "") ? params.status : undefined;
  const sort = params.sort === "oldest" ? "oldest" : undefined;
  const since = typeof params.since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.since) && Number.isFinite(Date.parse(params.since)) ? params.since : undefined;
  const filters = { q, author, language, status, since, sort };
  const where: Prisma.QuoteWhereInput = {
    archivedAt: status === "archived" ? { not: null } : null,
    homeEligible: status === "eligible" ? true : undefined,
    language, createdAt: since ? { gte: new Date(since) } : undefined,
    attributedTo: author ? { contains: author, mode: "insensitive" } : undefined,
    ...(q ? quoteSearch(q, await matchingSearchTextIds("quote", [q])) : {})
  };
  const pageSize = 24;
  const selected = typeof params.quote === "string" ? params.quote : undefined;
  let pageNumber = params.page;
  // A bookmark must still land on the right page after newer quotes have been added.
  if (selected) {
    const target = await prisma.quote.findFirst({
      where: { ...where, slug: selected }, select: { id: true, createdAt: true }
    });
    if (target) {
      const before = await prisma.quote.count({ where: { AND: [where, { OR: [
        { createdAt: sort ? { lt: target.createdAt } : { gt: target.createdAt } },
        { createdAt: target.createdAt, id: { lt: target.id } }
      ] }] } });
      pageNumber = String(1 + Math.floor(before / pageSize));
    } else if (Object.values(filters).some(Boolean)) {
      // An edit may have removed the quotation from the active filters.
      redirect(quoteHref(selected, true));
    }
  }
  const total = await prisma.quote.count({ where });
  const page = libraryPage(pageNumber, total, pageSize);
  const entries = await prisma.quote.findMany({
    where, skip: page.skip, take: page.take, orderBy: [{ createdAt: sort ? "asc" : "desc" }, { id: "asc" }],
    include: {
      ...quoteListInclude,
      appearances: { orderBy: { dateKey: "desc" }, take: 1, select: { dateKey: true } }
    }
  });
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  if (page.page > 1) query.set("page", String(page.page));
  const editorSlug = typeof params.edit === "string" ? params.edit : typeof params.translate === "string" ? params.translate : undefined;
  const editing = canEdit && (params.add === "1" || Boolean(editorSlug));
  return <LibraryPageLayout locale={locale} title={title} className="library-catalogue-page library-quotes-page"
    actions={canEdit && !editing && <Link className="button primary" href={quoteEditorHref("add", undefined, query.toString())}><Plus size={16} aria-hidden />{fr ? "Ajouter une citation" : "Add a quote"}</Link>}>
    <LibraryTabs active="quotes" locale={locale} role={user?.role} />
    <div className="library-catalogue-workspace">
      <aside className="library-catalogue-aside" aria-label={fr ? "Filtres des citations" : "Quote filters"}>
        <LibraryCatalogueForm locale={locale} pathname="/library/quotes" query={q}
          activeCount={[language, author, status, since, sort].filter(Boolean).length}
          searchLabel={fr ? "Rechercher une citation" : "Search quotes"}>
          <input type="hidden" name="quote" value="" />
          <label><span>{fr ? "Auteur" : "Author"}</span><input name="author" type="search" defaultValue={author} placeholder={fr ? "Nom de l’auteur" : "Author name"} /></label>
          <LibraryLanguageFilter locale={locale} value={language} />
          <label><span>{fr ? "Ajoutées depuis le" : "Added since"}</span><input type="date" name="since" defaultValue={since} /></label>
          <label><span>{fr ? "Ordre" : "Order"}</span><select name="sort" defaultValue={sort ?? ""}>
            <option value="">{fr ? "Plus récentes" : "Newest first"}</option>
            <option value="oldest">{fr ? "Plus anciennes" : "Oldest first"}</option>
          </select></label>
          {admin && <label><span>{fr ? "Sélection" : "Selection"}</span><select name="status" defaultValue={status ?? ""}>
            <option value="">{fr ? "Toutes les citations publiées" : "All published quotes"}</option>
            <option value="eligible">{fr ? "Sélection pour l’accueil" : "Homepage selection"}</option>
            <option value="archived">{fr ? "Archives" : "Archived"}</option>
          </select></label>}
        </LibraryCatalogueForm>
      </aside>
      <section className="library-catalogue-results" aria-label={title}>
        {editing && <QuoteEditor slug={editorSlug} translate={!params.edit && Boolean(params.translate)}
          admin={admin} filters={query.toString()} />}
        <p className="muted" aria-live="polite">{total} {fr ? (total > 1 ? "citations" : "citation") : (total === 1 ? "quote" : "quotes")}</p>
        <QuoteList entries={entries} user={user} locale={locale} selected={selected} filters={query.toString()} />
        {!entries.length && <p className="empty-state">{fr ? "Aucune citation pour cette sélection." : "No quotes match your selection."}</p>}
        <LibraryPagination pathname="/library/quotes" query={filters} page={page.page} totalPages={page.totalPages} locale={locale} />
      </section>
    </div>
  </LibraryPageLayout>;
}
