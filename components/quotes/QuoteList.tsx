import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { Archive, ArchiveRestore, Languages, Link2, Pencil } from "lucide-react";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserName } from "@/components/UserName";
import { ScrollToQuote } from "@/components/quotes/ScrollToQuote";
import { QuoteFace } from "@/components/quotes/QuoteFace";
import { archiveQuoteAction } from "@/lib/actions/quote-actions";
import { prisma } from "@/lib/db";
import { getTranslations } from "@/lib/i18n/server";
import { contentLanguageNativeLabel } from "@/lib/languages";
import type { PermissionUser } from "@/lib/permissions";
import { canUseAdminTools, canUseModerationTools } from "@/lib/permissions";
import { canViewProblem, visibleProblemWhere } from "@/lib/problem-visibility";
import { quoteEditorHref, quoteHref } from "@/lib/quote-links";
import {
  resolveConceptLinksForLanguage, resolveConceptTitlesForLanguage, resolveProblemLinksForLanguage
} from "@/lib/translated-markdown";

export const quoteListInclude = {
  contributor: { select: { username: true, displayName: true, avatarUrl: true, avatarBackground: true } },
  mathematician: { select: { slug: true, status: true, portraitUrl: true, portraitCrop: true } },
  reference: { select: { slug: true, status: true, searchable: true, mergedIntoId: true } },
  relatedProblems: {
    where: { problem: { status: "PUBLISHED", listed: true } },
    select: { problem: { select: { slug: true, title: true, language: true, authorId: true, qualityStatus: true } } }
  },
  relatedConcepts: {
    where: { concept: { canAppearInConceptBrowser: true } },
    select: { concept: { select: { slug: true, title: true, language: true } } }
  }
} satisfies Prisma.QuoteInclude;

type Entry = Prisma.QuoteGetPayload<{ include: typeof quoteListInclude }> & {
  appearances?: { dateKey: string }[];
};

export async function QuoteList({ entries, user, locale, selected, filters }: {
  entries: Entry[]; user: PermissionUser | null; locale: "fr" | "en"; selected?: string;
  // Only the library catalogue passes its current filter query, including the empty string.
  filters?: string;
}) {
  if (!entries.length) return null;
  const fr = locale === "fr";
  const canEdit = Boolean(user && canUseModerationTools(user));
  const library = filters !== undefined && canEdit;
  const admin = library && user && canUseAdminTools(user);
  const rows = entries.map(entry => ({
    ...entry, relatedProblems: entry.relatedProblems.filter(({ problem }) => canViewProblem(user, problem))
  }));
  const concepts = rows.flatMap(entry => entry.relatedConcepts.map(({ concept }) => concept.slug));
  const problems = rows.flatMap(entry => entry.relatedProblems.map(({ problem }) => problem.slug));
  const [t, translations, problemLinks, conceptLinks, conceptTitles] = await Promise.all([
    getTranslations(),
    prisma.quote.findMany({
      where: { translationGroupId: { in: rows.map(entry => entry.translationGroupId) }, archivedAt: null },
      select: { slug: true, translationGroupId: true, language: true }
    }),
    resolveProblemLinksForLanguage(problems, locale, { status: "PUBLISHED", listed: true, ...visibleProblemWhere(user) }),
    resolveConceptLinksForLanguage(concepts, locale),
    resolveConceptTitlesForLanguage(concepts, locale)
  ]);
  const format = (date: Date) => date.toLocaleDateString(locale, {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
  });

  return <div className="mw-quote-list">
    {rows.map(entry => {
      const person = entry.mathematician?.status === "PUBLISHED" ? entry.mathematician : null;
      const ref = entry.reference;
      const last = entry.appearances?.[0]?.dateKey;
      const other = translations.find(item => item.translationGroupId === entry.translationGroupId && item.slug !== entry.slug);
      const linkLabel = fr ? "Lien vers cette citation" : "Link to this quote";
      return <article key={entry.slug} id={`quote-${entry.slug}`} className="mw-quote-item"
        aria-current={selected === entry.slug ? "true" : undefined}>
        {selected === entry.slug && <ScrollToQuote slug={entry.slug} />}
        <QuoteFace locale={locale} quote={entry} portrait={person} />
        <details className="mw-quote-details" open={selected === entry.slug}>
          <summary>{fr ? "Détails" : "Details"}</summary>
          <div className="mw-quote-context">
            {entry.provenanceDetails && <p className="whitespace-pre-wrap">{entry.provenanceDetails}</p>}
            {entry.noteHtml && <MarkdownBlock html={entry.noteHtml} />}
            {library && <div className="quote-related">
              {person && <Link href={`/library/mathematicians/${person.slug}`}>{entry.attributedTo}</Link>}
              {ref?.status === "PUBLISHED" && ref.searchable && !ref.mergedIntoId &&
                <Link href={`/library/references/${ref.slug}`}>{entry.provenance}</Link>}
            </div>}
            {entry.relatedProblems.length > 0 && <div className="quote-related">
              <strong>{t.quotePage.relatedProblems}</strong>
              {entry.relatedProblems.map(({ problem }) => {
                const link = problemLinks.get(problem.slug);
                return <Link key={problem.slug} href={(link?.href ?? `/problems/${problem.slug}`) as never}>
                  <AsyncMarkdownInline markdown={link?.title ?? problem.title} />
                  <ContentLanguageFallback language={link?.language ?? problem.language} expectedLanguage={locale} />
                </Link>;
              })}
            </div>}
            {entry.relatedConcepts.length > 0 && <div className="quote-related">
              <strong>{t.quotePage.relatedConcepts}</strong>
              {entry.relatedConcepts.map(({ concept }) => {
                const link = conceptLinks.get(concept.slug);
                return <Link key={concept.slug} href={(link?.href ?? `/concepts/${concept.slug}`) as never}>
                  <AsyncMarkdownInline markdown={conceptTitles.get(concept.slug) ?? concept.title} />
                  <ContentLanguageFallback language={link?.language ?? concept.language} expectedLanguage={locale} />
                </Link>;
              })}
            </div>}
            <small className="muted">{t.quotePage.addedBy} {entry.contributor ? <UserName user={entry.contributor} /> : t.quotePage.formerUser} · {format(entry.createdAt)}</small>
          </div>
        </details>
        <footer className="mw-quote-tools">
          <small>{entry.language.toUpperCase()}</small>
          {admin && entry.homeEligible && <span className="tag">{fr ? "Accueil" : "Homepage"}</span>}
          {admin && last && <small>{fr ? "Dernière apparition le " : "Last shown "}{format(new Date(last))}</small>}
          {!entry.archivedAt && <>
            <Link href={quoteHref(entry.slug)} aria-label={linkLabel} title={linkLabel}><Link2 size={16} aria-hidden /></Link>
            {other ? <Link href={quoteHref(other.slug, library)} hrefLang={other.language} rel="alternate">
              <Languages size={15} aria-hidden />{contentLanguageNativeLabel(other.language)}
            </Link> : canEdit && <Link href={quoteEditorHref("translate", entry.slug, filters)}>
              <Languages size={15} aria-hidden />{fr ? "Traduire" : "Translate"}
            </Link>}
            {canEdit && <Link href={quoteEditorHref("edit", entry.slug, filters)}>
              <Pencil size={14} aria-hidden />{fr ? "Modifier" : "Edit"}
            </Link>}
          </>}
          {admin && <form action={archiveQuoteAction.bind(null, entry.id, entry.updatedAt.toISOString(), !entry.archivedAt)}>
            <button type="submit" className="secondary">
              {entry.archivedAt ? <><ArchiveRestore size={14} aria-hidden />{fr ? "Restaurer" : "Restore"}</>
                : <><Archive size={14} aria-hidden />{fr ? "Archiver" : "Archive"}</>}
            </button>
          </form>}
        </footer>
      </article>;
    })}
  </div>;
}
