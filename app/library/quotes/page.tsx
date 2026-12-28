import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { LibraryPagination } from "@/components/library/LibraryPagination";
import { LibraryCatalogueForm, LibraryLanguageFilter } from "@/components/library/LibraryCatalogueForm";
import { PortraitImage } from "@/components/library/PortraitImage";
import { QuoteFace } from "@/components/quotes/QuoteFace";
import { archiveQuoteAction } from "@/lib/actions/quote-actions";
import { requireModerator } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { libraryPage } from "@/lib/library";
import { canUseAdminTools } from "@/lib/permissions";
import { matchingSearchTextIds } from "@/lib/search-text-db";
import { quoteSearch } from "@/lib/quote-search";

type Filters = { q?: string; language?: string; author?: string; status?: string; sort?: string; page?: string; since?: string };

export default async function LibraryQuotesPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const [user, locale, params] = await Promise.all([requireModerator(), getInterfaceLocale(), searchParams]);
  const fr = locale === "fr";
  const admin = canUseAdminTools(user);
  const title = fr ? "Citations" : "Quotes";
  const q = params.q?.trim().slice(0, 160);
  const author = params.author?.trim().slice(0, 160);
  const language = ["fr", "en"].includes(params.language ?? "") ? params.language : undefined;
  const status = admin && ["eligible", "archived"].includes(params.status ?? "") ? params.status : undefined;
  const sort = params.sort === "oldest" ? "oldest" : undefined;
  const since = params.since && /^\d{4}-\d{2}-\d{2}$/.test(params.since) && Number.isFinite(Date.parse(params.since)) ? params.since : undefined;
  const filters = { q, author, language, status, since, sort };
  const where: Prisma.QuoteWhereInput = {
    archivedAt: status === "archived" ? { not: null } : null,
    homeEligible: status === "eligible" ? true : undefined,
    language, createdAt: since ? { gte: new Date(since) } : undefined,
    attributedTo: author ? { contains: author, mode: "insensitive" } : undefined,
    ...(q ? quoteSearch(q, await matchingSearchTextIds("quote", [q])) : {})
  };
  const total = await prisma.quote.count({ where });
  const page = libraryPage(params.page, total, 24);
  const entries = await prisma.quote.findMany({
    where, skip: page.skip, take: page.take, orderBy: [{ createdAt: sort ? "asc" : "desc" }, { id: "asc" }],
    include: {
      mathematician: { select: { status: true, portraitUrl: true, portraitCrop: true } },
      appearances: { orderBy: { dateKey: "desc" }, take: 1, select: { dateKey: true } }
    }
  });
  const format = (date: Date) => date.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return <LibraryPageLayout locale={locale} title={title} className="library-catalogue-page library-quotes-page"
    actions={<Link className="button primary" href="/library/quotes/new"><Plus size={16} aria-hidden />{fr ? "Ajouter une citation" : "Add a quote"}</Link>}>
    <LibraryTabs active="quotes" locale={locale} />
    <div className="library-catalogue-workspace">
      <aside className="library-catalogue-aside" aria-label={fr ? "Filtres des citations" : "Quote filters"}>
        <LibraryCatalogueForm locale={locale} pathname="/library/quotes" query={q}
          activeCount={[language, author, status, since, sort].filter(Boolean).length}
          searchLabel={fr ? "Rechercher une citation" : "Search quotes"}>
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
        <p className="muted" aria-live="polite">{total} {fr ? (total > 1 ? "citations" : "citation") : (total === 1 ? "quote" : "quotes")}</p>
        <div className="mw-quote-list">
          {entries.map(entry => {
            const person = entry.mathematician;
            const last = entry.appearances[0]?.dateKey;
            return <article key={entry.id} className="mw-quote-item">
              <QuoteFace locale={locale} quote={entry} slug={entry.archivedAt ? undefined : entry.slug}
                portrait={person?.status === "PUBLISHED" && person.portraitUrl &&
                  <PortraitImage src={person.portraitUrl} alt="" crop={person.portraitCrop} />} />
              <footer className="mw-quote-tools">
                <small>{entry.language.toUpperCase()} · {format(entry.createdAt)}</small>
                {admin && entry.homeEligible && <span className="tag">{fr ? "Accueil" : "Homepage"}</span>}
                {admin && last && <small>{fr ? "Dernière apparition le " : "Last shown "}{format(new Date(last))}</small>}
                {!entry.archivedAt && <Link href={`/library/quotes/${entry.slug}/edit`}><Pencil size={14} aria-hidden />{fr ? "Modifier" : "Edit"}</Link>}
                {admin && <form action={archiveQuoteAction.bind(null, entry.id, entry.updatedAt.toISOString(), !entry.archivedAt)}>
                  <button type="submit" className="secondary">
                    {entry.archivedAt ? <><ArchiveRestore size={14} aria-hidden />{fr ? "Restaurer" : "Restore"}</>
                      : <><Archive size={14} aria-hidden />{fr ? "Archiver" : "Archive"}</>}
                  </button>
                </form>}
              </footer>
            </article>;
          })}
        </div>
        {!entries.length && <p className="empty-state">{fr ? "Aucune citation pour cette sélection." : "No quotes match your selection."}</p>}
        <LibraryPagination pathname="/library/quotes" query={filters} page={page.page} totalPages={page.totalPages} locale={locale} />
      </section>
    </div>
  </LibraryPageLayout>;
}
