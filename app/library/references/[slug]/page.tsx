import Link from "next/link";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { referenceParts, referencePartKey, presentationTargets } from "@/lib/reference-parts";
import { renderMarkdown } from "@/lib/markdown";
import { LibraryMissingEntry } from "@/components/library/LibraryMissingEntry";
import { notFound, permanentRedirect } from "next/navigation";
import { BookCopy, Clock3, Code2, ExternalLink, Puzzle, Sigma, TreePine, UsersRound } from "lucide-react";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { ImageCredit } from "@/components/library/ImageCredit";
import { ReferenceContributors } from "@/components/library/ReferenceContributors";
import { referenceContributorUserSelect } from "@/lib/reference-contributors";
import { LibraryReviewNote } from "@/components/library/LibraryReviewNote";
import { LibraryBreadcrumb, LibraryEntryRail, LibraryEntryToolbar } from "@/components/library/LibraryEntryNavigation";
import { LibraryReferenceTypeIcon } from "@/components/library/LibraryIcons";
import { LibraryPersonPortrait } from "@/components/library/LibraryPersonPortrait";
import { requireModerator } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { formatLibraryReference, libraryLanguage, referenceRoleLabel, referenceTypeLabel } from "@/lib/library";
import { libraryReferenceSummary, libraryReturnHref } from "@/lib/library-browser";
import { libraryCopy } from "@/lib/library-copy";
import { referenceBibtexReport } from "@/lib/reference-bibtex";
import { localizedTranslation } from "@/lib/library-queries";
import { mathematicianPeriod } from "@/lib/mathematician-browser";
import { canEditLibraryReference, canViewLibraryEntry } from "@/lib/permissions";
import { libraryEraOfPeriod } from "@/lib/library-display";
import { getLibraryEras } from "@/lib/library-eras";

export const dynamic = "force-dynamic";

function hostName(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

export default async function LibraryReferencePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ duplicate?: string; part?: string; lang?: string; returnTo?: string; missingTitle?: string }> }) {
  const { slug } = await params;
  const [locale, user, query, eras, entry] = await Promise.all([
    getInterfaceLocale(), requireModerator(), searchParams, getLibraryEras(),
    prisma.libraryReference.findUnique({
      where: { slug },
      include: {
        mergedInto: { select: { slug: true } },
        work: true,
        editions: { where: { status: "PUBLISHED", searchable: true, mergedIntoId: null }, orderBy: [{ year: "asc" }, { id: "asc" }] },
        translations: true,
        authorEntries: { where: { mathematician: { status: "PUBLISHED" } }, include: { mathematician: { include: { translations: { select: { language: true, displayName: true } } } } }, orderBy: { position: "asc" } },
        createdBy: { select: referenceContributorUserSelect },
        contributions: { include: { user: { select: referenceContributorUserSelect } }, orderBy: [{ firstContributedAt: "asc" }, { userId: "asc" }] },
        problemLinks: { where: { problem: { listed: true, status: "PUBLISHED" } }, include: { problem: true }, orderBy: { position: "asc" } },
        conceptLinks: { where: { concept: { canAppearInConceptBrowser: true } }, include: { concept: true }, orderBy: { position: "asc" } },
        mathematicianRelatedItems: { where: { translation: { mathematician: { status: "PUBLISHED" } } }, include: { translation: { include: { mathematician: true } } }, orderBy: { position: "asc" } },
        milestoneLinks: { where: { milestone: { status: "PUBLISHED" } }, include: { milestone: { include: { translations: true } } }, orderBy: { position: "asc" } }
      }
    })
  ]);
  if (!entry) return <LibraryMissingEntry type="reference" slug={slug} title={query.missingTitle} locale={locale} />;
  if (!canViewLibraryEntry(user, entry)) notFound();
  if (entry.mergedInto) permanentRedirect(`/library/references/${entry.mergedInto.slug}`);
  // One backlink per person and role, rather than one per translated citation.
  const preferredItems = [...entry.mathematicianRelatedItems].sort((a, b) => Number(a.translation.language === locale) - Number(b.translation.language === locale));
  const peopleByRole = new Map(preferredItems.map(item => [`${item.translation.mathematicianId}:${item.category}`, {
    person: item.translation.mathematician, name: item.translation.displayName, language: item.translation.language, category: item.category
  }]));
  for (const author of entry.authorEntries) {
    if (!author.mathematician) continue;
    const translation = localizedTranslation(author.mathematician.translations, locale);
    peopleByRole.set(`${author.mathematicianId}:WORK`, { person: author.mathematician, name: translation?.displayName ?? author.name, language: translation?.language ?? locale, category: "WORK" });
  }
  const relatedPeople = [...peopleByRole.values()];
  const milestones = [...entry.milestoneLinks].sort((a, b) => a.milestone.sortYear - b.milestone.sortYear);
  const contentLanguage = libraryLanguage(query.lang ?? locale);
  const returnTo = libraryReturnHref(query.returnTo, "/library/references");
  const translation = localizedTranslation(entry.translations, contentLanguage);
  const copy = libraryCopy[locale];
  const fr = locale === "fr";
  const bibliography = referenceBibtexReport(entry, locale);
  const canEdit = Boolean(user && canEditLibraryReference(user, entry));
  const editLanguage = libraryLanguage(translation?.language ?? contentLanguage);
  const currentYear = new Date().getFullYear();
  const doi = entry.doi?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  const byline = libraryReferenceSummary(entry);
  // The byline and the citation already give authors, year and publisher.
  const facts = ([
    [fr ? "Revue" : "Journal", entry.journal && [entry.journal, entry.volume && `vol. ${entry.volume}`, entry.issue && `n° ${entry.issue}`, entry.pages && `p. ${entry.pages}`].filter(Boolean).join(", ")],
    [fr ? "Édition" : "Edition", [entry.edition, !entry.journal && entry.volume && `vol. ${entry.volume}`, !entry.journal && entry.pages && `p. ${entry.pages}`].filter(Boolean).join(", ")],
    [fr ? "Traduction" : "Translation", entry.translator],
    [fr ? "Responsables de l’édition" : "Editors", entry.editors],
    ["ISBN", entry.isbn]
  ] as const).filter(([, value]) => value);
  const peopleRole = (category: string) => category === "SOURCE" ? (fr ? "citée comme source" : "cited as a source") : category === "WORK" ? (fr ? "œuvre de cette personne" : "work by this person") : (fr ? "référence associée" : "related reference");
  const presentation = referenceParts(translation?.descriptionMarkdown ?? "", [...entry.conceptLinks, ...entry.problemLinks], fr);
  const part = presentation.parts.find(item => item.key === query.part);
  if (query.part && !part) notFound();
  const workHref = `/library/references/${entry.slug}?lang=${editLanguage}`;
  const partHref = (key: string) => `${workHref}&part=${key}`;
  const html = part ? await renderMarkdown(part.markdown)
    : presentation.divided ? await renderMarkdown(presentation.introduction) : translation?.descriptionHtml ?? "";
  const linked = presentationTargets(part ? html : translation?.descriptionHtml ?? "");
  const inPart = (locator: string | null) => !part || referencePartKey(locator) === part.key;
  const conceptLinks = entry.conceptLinks.filter(({ concept, locator }) => inPart(locator) && !linked.has(`/concepts/${concept.slug}`));
  const problemLinks = entry.problemLinks.filter(({ problem, locator }) => inPart(locator) && !linked.has(`/problems/${problem.slug}`));
  const siteLinks = problemLinks.length + conceptLinks.length;
  const partIndex = part ? presentation.parts.indexOf(part) : -1;
  const previous = presentation.parts[partIndex - 1];
  const next = presentation.parts[partIndex + 1];

  return (
    <LibraryPageLayout locale={locale}
      titleBelowHero
      className="library-entry-page reference-entry-page"
      eyebrow={<LibraryBreadcrumb locale={locale} section="references" backHref={returnTo} />}
      title={<>{translation?.displayTitle ?? entry.canonicalTitle}{part && <> · <AsyncMarkdownInline markdown={part.title} /></>}{translation && <ContentLanguageFallback language={translation.language} expectedLanguage={contentLanguage} />}</>}
      description={byline || undefined}
      meta={<LibraryEntryToolbar locale={locale} backHref={returnTo} href={`/library/references/${entry.slug}`} languages={entry.translations.map(t => t.language)} activeLanguage={editLanguage} status={entry.status} reviewed={Boolean(entry.reviewedAt)} />}
    >
      <div className="library-detail-layout reference-detail-layout">
        <article className="library-entry-article reference-article">
          {query.duplicate && <p className="quality-banner">{fr ? "Cette référence existe déjà : vous avez été redirigé vers sa fiche." : "This reference already exists, so you were redirected to its record."}</p>}
          <LibraryReviewNote status={entry.status} note={entry.reviewNote} locale={locale} />

          {part ? (
            <nav className="reference-part-nav" aria-label={fr ? "Navigation dans l’œuvre" : "Browse this work"}>
              <Link href={workHref as never}>{fr ? "Sommaire" : "Contents"}</Link>
              {previous && <Link href={partHref(previous.key) as never}>← <AsyncMarkdownInline markdown={previous.title} /></Link>}
              {next && <Link href={partHref(next.key) as never}><AsyncMarkdownInline markdown={next.title} /> →</Link>}
            </nav>
          ) : <section className="reference-record" data-type={entry.referenceType.toLowerCase()} aria-label={fr ? "Notice bibliographique" : "Bibliographic record"}>
            <div className="reference-record-cover">
              {entry.iconUrl
                ? <><img src={entry.iconUrl} alt={entry.imageAlt ?? ""} /><ImageCredit credit={entry.imageCredit} creditUrl={entry.imageCreditUrl} license={entry.imageLicense} label={copy.imageCredit} /></>
                : <LibraryReferenceTypeIcon type={entry.referenceType} size={30} />}
            </div>
            <div className="reference-record-body">
              <p className="library-kicker">{referenceTypeLabel(entry.referenceType, locale)}</p>
              <p className="library-citation">{formatLibraryReference(entry)}</p>
              {facts.length > 0 && <dl className="reference-record-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
              {(entry.url || doi || entry.work?.status === "PUBLISHED") && <div className="reference-record-actions">
                {entry.url && <a className="button primary library-consult" href={entry.url} rel="noreferrer" target="_blank"><ExternalLink size={16} aria-hidden="true" />{fr ? "Consulter" : "Open"}<span className="reference-record-host">{hostName(entry.url)}</span></a>}
                {doi && <a className="button secondary" href={`https://doi.org/${doi}`} rel="noreferrer" target="_blank">DOI <span className="reference-record-host">{doi}</span></a>}
                {entry.work?.status === "PUBLISHED" && <p className="reference-record-work">{fr ? "Édition de " : "Edition of "}<Link href={`/library/references/${entry.work.slug}` as never}>{entry.work.canonicalTitle}</Link></p>}
              </div>}
            </div>
          </section>}

          {html.trim() && <div className="library-reading-card">
            <section>{!part && <h2>{fr ? "Présentation" : "About"}</h2>}<MarkdownBlock html={html} /></section>
          </div>}
          {!part && presentation.parts.length > 0 && (
            <section className="library-entry-section">
              <h2>{fr ? "Sommaire" : "Contents"}</h2>
              <ol className="library-link-list">
                {presentation.parts.map(item => <li key={item.key} className="library-link-item">
                  <Link className="library-link-title" href={partHref(item.key) as never}><AsyncMarkdownInline markdown={item.title} /></Link>
                </li>)}
              </ol>
            </section>
          )}

          {!part && entry.editions.length > 0 && <section className="library-entry-section" data-category="editions">
            <h2><BookCopy size={18} aria-hidden="true" />{fr ? "Éditions et traductions" : "Editions and translations"}<span className="library-entry-section-count">{entry.editions.length}</span></h2>
            <ol className="library-link-list">{entry.editions.map(edition => <li key={edition.id} className="library-link-item">
              <span className="library-type-icon"><LibraryReferenceTypeIcon type={edition.referenceType} size={17} /></span>
              <div><Link className="library-link-title" href={`/library/references/${edition.slug}` as never}>{formatLibraryReference(edition)}</Link></div>
            </li>)}</ol>
          </section>}

          {!part && relatedPeople.length > 0 && <section className="library-entry-section" data-category="people">
            <h2><UsersRound size={18} aria-hidden="true" />{fr ? "Mathématiciens" : "Mathematicians"}<span className="library-entry-section-count">{relatedPeople.length}</span></h2>
            <ul className="library-people-cards">{relatedPeople.map(item => {
              const person = item.person;
              const period = mathematicianPeriod(person, currentYear);
              return <li key={`${person.id}:${item.category}`}><Link href={`/library/mathematicians/${person.slug}?lang=${item.language}` as never}>
                <span className="library-thumb library-thumb-large"><LibraryPersonPortrait variant="thumb" name={item.name} portraitUrl={person.portraitUrl} crop={person.portraitCrop} era={period ? libraryEraOfPeriod(eras, period.from, period.to) : null} /></span>
                <span><strong>{item.name}</strong><small>{peopleRole(item.category)}</small></span>
              </Link></li>;
            })}</ul>
          </section>}

          {!part && milestones.length > 0 && <section className="library-entry-section" data-category="history">
            <h2><Clock3 size={18} aria-hidden="true" />{fr ? "Dans l’histoire" : "In history"}<span className="library-entry-section-count">{milestones.length}</span></h2>
            <ol className="library-mini-timeline">{milestones.map(({ milestone, note }) => {
              const t = localizedTranslation(milestone.translations, locale);
              return <li key={milestone.id}><span className="library-mini-timeline-date">{t?.yearLabel ?? milestone.sortYear}</span><Link href={`/library/history/${milestone.slug}` as never}>{t?.title ?? milestone.slug}</Link>{t && <ContentLanguageFallback language={t.language} expectedLanguage={locale} />}{note && <small className="library-link-meta">{note}</small>}</li>;
            })}</ol>
          </section>}

          {siteLinks > 0 && <details open={part ? true : undefined} className="library-entry-section reference-site-links" data-category="site">
            <summary><TreePine size={18} aria-hidden="true" />{fr ? "Autres liens sur Math Woods" : "More on Math Woods"}<span className="library-entry-section-count">{siteLinks}</span></summary>
            <ol className="library-link-list">
              {conceptLinks.map(link => <li key={`c-${link.id}`} className="library-link-item">
                <span className="library-type-icon" data-kind="concept"><Sigma size={17} aria-hidden="true" /></span>
                <div><span><Link className="library-link-title" href={`/concepts/${link.concept.slug}` as never}><AsyncMarkdownInline markdown={link.concept.title} /></Link><ContentLanguageFallback language={link.concept.language} expectedLanguage={locale} /></span><small className="library-link-meta">{fr ? "Concept" : "Concept"} · {referenceRoleLabel(link.role, locale)}{link.locator ? `, ${link.locator}` : ""}</small></div>
              </li>)}
              {problemLinks.map(link => <li key={`p-${link.id}`} className="library-link-item">
                <span className="library-type-icon" data-kind="problem"><Puzzle size={17} aria-hidden="true" /></span>
                <div><span><Link className="library-link-title" href={`/problems/${link.problem.slug}` as never}><AsyncMarkdownInline markdown={link.problem.title} /></Link><ContentLanguageFallback language={link.problem.language} expectedLanguage={locale} /></span><small className="library-link-meta">{fr ? "Problème" : "Problem"} · {referenceRoleLabel(link.role, locale)}{link.locator ? `, ${link.locator}` : ""}</small></div>
              </li>)}
            </ol>
          </details>}

          <details className="library-bibtex-panel">
            <summary><Code2 size={16} aria-hidden="true" />{fr ? "Citer cette référence (BibTeX)" : "Cite this reference (BibTeX)"}<span className="library-bibtex-key">{bibliography.key}</span></summary>
            {[...bibliography.errors, ...bibliography.warnings].map((message, index) => <p className="muted" key={index}>{message}</p>)}
            <pre className="library-bibtex">{bibliography.text}</pre>
          </details>
        </article>

        <LibraryEntryRail locale={locale} className="reference-rail"
          historyHref={`/library/references/${entry.slug}/history?lang=${editLanguage}`}
          editHref={canEdit ? `/library/references/${entry.slug}/edit?lang=${editLanguage}` : undefined}
          translateHref={canEdit ? `/library/references/${entry.slug}/edit?lang=${editLanguage === "fr" ? "en" : "fr"}` : undefined}
        >
          <ReferenceContributors creator={entry.createdBy} contributions={entry.contributions} locale={locale} />
        </LibraryEntryRail>
      </div>
    </LibraryPageLayout>
  );
}
