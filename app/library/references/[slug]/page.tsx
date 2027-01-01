import Link from "next/link";
import { articleLink, articleUrl, canAccessArticles, publicArticle } from "@/lib/articles";
import { selectContentTranslationsByGroup } from "@/lib/translation-routing";
import { RelatedQuotes } from "@/components/quotes/RelatedQuotes";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { referenceParts, referenceContents, referencePartKey, presentationTargets } from "@/lib/reference-parts";
import { renderMarkdown } from "@/lib/markdown";
import { LibraryMissingEntry } from "@/components/library/LibraryMissingEntry";
import { notFound, permanentRedirect } from "next/navigation";
import { BookCopy, Clock3, Code2, ExternalLink, Pencil, Plus, Puzzle, Sigma, TreePine, UsersRound } from "lucide-react";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { LibraryPageLayout } from "@/components/library/LibraryPageLayout";
import { EuclidTree } from "@/components/library/EuclidTree";
import { bookNumber, ELEMENTS_SLUG } from "@/lib/euclid";
import { ImageCredit } from "@/components/library/ImageCredit";
import { ReferenceContributors } from "@/components/library/ReferenceContributors";
import { referenceContributorUserSelect } from "@/lib/reference-contributors";
import { LibraryReviewNote } from "@/components/library/LibraryReviewNote";
import { LibraryBreadcrumb, LibraryEntryRail, LibraryEntryToolbar } from "@/components/library/LibraryEntryNavigation";
import { LibraryReferenceTypeIcon } from "@/components/library/LibraryIcons";
import { LibraryPersonPortrait } from "@/components/library/LibraryPersonPortrait";
import { getLibraryContributor } from "@/lib/auth";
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

async function ReferenceExplorations({ referenceId, pageId, language, fr }: {
  referenceId: number; pageId?: number; language: string; fr: boolean;
}) {
  // The published snapshot is independent of pending edits. Match a single
  // catalogue citation, never a free-text mention or a title substring.
  const entries = await prisma.explorationArticle.findMany({
    where: { ...publicArticle, citations: { array_contains: [pageId ? { referenceId, pageId } : { referenceId }] } },
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }], select: articleLink
  });
  const articles = selectContentTranslationsByGroup(entries, language);
  if (!articles.length) return null;
  return <section className="library-reading-card reference-explorations">
    <h2>{fr ? "Explorations associées" : "Related explorations"}</h2>
    <ul className="grid gap-2">
      {articles.map(item => <li key={item.id}>
        <Link href={articleUrl(item) as never} className="underline"><AsyncMarkdownInline markdown={item.title} /></Link>
        <ContentLanguageFallback language={item.language} expectedLanguage={language} />
      </li>)}
    </ul>
  </section>;
}

export default async function LibraryReferencePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ duplicate?: string; part?: string; tree?: string; lang?: string; returnTo?: string; missingTitle?: string }> }) {
  const [{ slug }, user] = await Promise.all([params, getLibraryContributor()]);
  const [locale, query, eras, entry] = await Promise.all([
    getInterfaceLocale(), searchParams, getLibraryEras(),
    prisma.libraryReference.findUnique({
      where: { slug, status: user ? undefined : "PUBLISHED", searchable: user ? undefined : true, mergedIntoId: user ? undefined : null },
      include: {
        mergedInto: { select: { slug: true } },
        work: true,
        presentationPages: { select: { id: true, key: true, translations: { select: { title: true, language: true } } } },
        container: { select: { canonicalTitle: true, slug: true, status: true, searchable: true, mergedIntoId: true } },
        chapters: { where: { status: "PUBLISHED", searchable: true, mergedIntoId: null },
          select: { slug: true, canonicalTitle: true, authors: true }, orderBy: { canonicalTitle: "asc" } },
        editions: { where: { status: "PUBLISHED", searchable: true, mergedIntoId: null }, orderBy: [{ year: "asc" }, { id: "asc" }] },
        translations: true,
        authorEntries: { where: { mathematician: { status: "PUBLISHED" } }, include: { mathematician: { include: { translations: { select: { language: true, displayName: true } } } } }, orderBy: { position: "asc" } },
        createdBy: { select: referenceContributorUserSelect },
        contributions: { include: { user: { select: referenceContributorUserSelect } }, orderBy: [{ firstContributedAt: "asc" }, { userId: "asc" }] },
        problemLinks: { where: { spoiler: user ? undefined : false, problem: { listed: true, status: "PUBLISHED" } }, include: { problem: { select: { slug: true, language: true, title: true } } }, orderBy: { position: "asc" } },
        conceptLinks: { where: { concept: { canAppearInConceptBrowser: true } }, include: { concept: { select: { slug: true, language: true, title: true } } }, orderBy: { position: "asc" } },
        mathematicianRelatedItems: { where: { translation: { mathematician: { status: "PUBLISHED" } } }, include: { translation: { include: { mathematician: true } } }, orderBy: { position: "asc" } },
        milestoneLinks: { where: { milestone: { status: "PUBLISHED" } }, include: { milestone: { include: { translations: true } } }, orderBy: { position: "asc" } }
      }
    })
  ]);
  if (!entry && !user) notFound();
  if (!entry) return <LibraryMissingEntry type="reference" slug={slug} title={query.missingTitle} locale={locale} />;
  if (!canViewLibraryEntry(user, entry)) notFound();
  if (entry.mergedInto) permanentRedirect(`/library/references/${entry.mergedInto.slug}`);
  if (!user && !entry.searchable) notFound();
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
  const treeBook = bookNumber("book-" + query.tree);
  const bibliography = referenceBibtexReport(entry, locale);
  const canEdit = Boolean(user && canEditLibraryReference(user, entry));
  const work = entry.work?.status === "PUBLISHED" && entry.work.searchable && !entry.work.mergedIntoId ? entry.work : null;
  const workLanguage = libraryLanguage(translation?.language ?? contentLanguage);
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
  const source = referenceParts(translation?.descriptionMarkdown ?? "",
    [...entry.conceptLinks, ...entry.problemLinks].filter(link => !link.pageId), fr);
  const contents = referenceContents(source.parts, entry.presentationPages, contentLanguage, workLanguage, entry.translations);
  // Keep old links from locators readable without adding empty pages to the contents.
  const part = contents.find(item => item.key === query.part);
  const presentation = { ...source, parts: contents.filter(item => item.pageId || item.start !== undefined) };
  if (query.part && !part) notFound();
  const editLanguage = libraryLanguage(part?.language ?? workLanguage);
  const baseHref = `/library/references/${entry.slug}`;
  const returnSuffix = returnTo.includes("?") ? "&returnTo=" + encodeURIComponent(returnTo) : "";
  const workHref = `${baseHref}?lang=${contentLanguage}${returnSuffix}`;
  const pageEditHref = (language: string, key?: string, embedded = false) =>
    `${baseHref}/pages/edit?lang=${language}${key ? "&part=" + key : ""}${embedded ? "&presentation=1" : ""}`;
  const otherLanguage = editLanguage === "fr" ? "en" : "fr";
  const otherEmbedded = !part || referenceParts(entry.translations.find(t => t.language === otherLanguage)?.descriptionMarkdown ?? "", [], fr)
    .parts.some(item => item.key === part.key);
  const activePage = part?.pageId ? await prisma.libraryReferencePage.findUnique({
    where: { id: part.pageId },
    select: {
      translations: { where: { language: editLanguage }, select: { html: true } },
      revisions: { where: { editedById: { not: null } }, distinct: ["editedById", "language"], orderBy: { id: "asc" },
        select: { language: true, previousTitle: true, editedBy: { select: referenceContributorUserSelect } } },
      // Editions and contributions may cite pages of their parent book.
      conceptLinks: { where: { reference: { OR: [{ workId: entry.id }, { containerId: entry.id }], status: "PUBLISHED", searchable: true, mergedIntoId: null },
          concept: { canAppearInConceptBrowser: true } },
        select: { id: true, resourceTitle: true, locator: true, role: true, pageId: true, concept: { select: { slug: true, title: true, language: true } } } },
      problemLinks: { where: { spoiler: user ? undefined : false, reference: { OR: [{ workId: entry.id }, { containerId: entry.id }], status: "PUBLISHED", searchable: true, mergedIntoId: null },
          problem: { listed: true, status: "PUBLISHED" } },
        select: { id: true, resourceTitle: true, locator: true, role: true, pageId: true, problem: { select: { slug: true, title: true, language: true } } } }
    }
  }) : null;
  const collection = !part && entry.collectionTitle ? await prisma.libraryReference.findMany({
    where: { collectionTitle: entry.collectionTitle, status: "PUBLISHED", searchable: true, mergedIntoId: null, id: { not: entry.id } },
    orderBy: { canonicalTitle: "asc" }, select: { canonicalTitle: true, slug: true }, take: 12
  }) : [];
  const partHref = (key: string) => `${workHref}&part=${key}`;
  const html = activePage ? activePage.translations[0]?.html ?? "" : part ? await renderMarkdown(part.markdown)
    : presentation.divided ? await renderMarkdown(presentation.introduction) : translation?.descriptionHtml ?? "";
  const linked = presentationTargets(part ? html : translation?.descriptionHtml ?? "");
  const inPart = (link: { pageId: number | null; locator: string | null }) =>
    !part || (link.pageId ? link.pageId === part.pageId : referencePartKey(link.locator) === part.key);
  const conceptLinks = [...entry.conceptLinks, ...activePage?.conceptLinks ?? []]
    .filter(link => inPart(link) && !linked.has(`/concepts/${link.concept.slug}`));
  const problemLinks = [...entry.problemLinks, ...activePage?.problemLinks ?? []]
    .filter(link => inPart(link) && !linked.has(`/problems/${link.problem.slug}`));
  const siteLinks = problemLinks.length + conceptLinks.length;
  const partIndex = part ? presentation.parts.indexOf(part) : -1;
  const previous = presentation.parts[partIndex - 1];
  const next = partIndex < 0 ? undefined : presentation.parts[partIndex + 1];
  const hasText = !!html.trim();
  const hasContents = presentation.parts.length > 0;
  const addPart = canEdit && !part && <Link className="reference-write-link reference-add-page" href={pageEditHref(contentLanguage) as never}>
    <Plus size={16} aria-hidden="true" />{fr ? "Ajouter une partie" : "Add a section"}
  </Link>;
  const writeText = canEdit && <Link className="reference-write-link" href={pageEditHref(
    hasText || part?.start !== undefined ? editLanguage : contentLanguage, part?.key, !part || part.start !== undefined
  ) as never}>
    {hasText ? <Pencil size={15} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
    {hasText ? (part ? (fr ? "Modifier cette partie" : "Edit this section") : (fr ? "Modifier la présentation" : "Edit overview"))
      : (fr ? "Rédiger une présentation" : "Write an overview")}
  </Link>;

  return (
    <LibraryPageLayout locale={locale}
      titleBelowHero
      className="library-entry-page reference-entry-page"
      eyebrow={<LibraryBreadcrumb locale={locale} section="references" backHref={returnTo} />}
      title={<>{translation?.displayTitle ?? entry.canonicalTitle}{part && <> · <AsyncMarkdownInline markdown={part.title} /></>}{(part?.language || translation) && <ContentLanguageFallback language={editLanguage} expectedLanguage={contentLanguage} />}</>}
      byline={byline || undefined}
      meta={<LibraryEntryToolbar locale={locale} backHref={returnTo} href={part ? `${baseHref}?part=${part.key}` : baseHref} languages={part?.languages ?? entry.translations.map(t => t.language)} activeLanguage={editLanguage} status={entry.status} reviewed={Boolean(entry.reviewedAt)} />}
    >
      <div className="library-detail-layout reference-detail-layout">
        <article className="library-entry-article reference-article">
          {query.duplicate && <p className="quality-banner">{fr ? "Cette référence existe déjà : vous avez été redirigé vers sa fiche." : "This reference already exists, so you were redirected to its record."}</p>}
          <LibraryReviewNote status={entry.status} note={entry.reviewNote} locale={locale} />

          {!part && (entry.url || doi || work) && <div className="reference-record-actions">
            {entry.url && <a className="button primary library-consult" href={entry.url} rel="noreferrer" target="_blank"><ExternalLink size={16} aria-hidden="true" />{fr ? "Consulter" : "Open"}<span className="reference-record-host">{hostName(entry.url)}</span></a>}
            {doi && <a className="button secondary" href={`https://doi.org/${doi}`} rel="noreferrer" target="_blank">DOI <span className="reference-record-host">{doi}</span></a>}
            {work && <p className="reference-record-work">{fr ? "Édition de " : "Edition of "}<Link href={`/library/references/${work.slug}` as never}>{work.canonicalTitle}</Link></p>}
          </div>}
          {part && (
            <nav className="reference-part-nav" aria-label={fr ? "Navigation dans l’œuvre" : "Browse this work"}>
              <Link href={workHref as never}>{fr ? "Sommaire" : "Contents"}</Link>
              {previous && <Link href={partHref(previous.key) as never}>← <AsyncMarkdownInline markdown={previous.title} /></Link>}
              {next && <Link href={partHref(next.key) as never}><AsyncMarkdownInline markdown={next.title} /> →</Link>}
            </nav>
          )}
          {!part && hasContents && <section className="library-entry-section reference-contents">
            <div className="reference-heading">
              <h2>{fr ? "Sommaire" : "Contents"}</h2>
              {addPart}
            </div>
            <ol>
              {presentation.parts.map(item => <li key={item.key}>
                <div>
                  <Link className="library-link-title" href={partHref(item.key) as never}><AsyncMarkdownInline markdown={item.title} /></Link>
                  {item.language && <ContentLanguageFallback language={item.language} expectedLanguage={contentLanguage} />}
                </div>
                {canEdit && <Link className="reference-write-link" prefetch={false}
                  aria-label={fr ? `Modifier « ${item.title} »` : `Edit “${item.title}”`}
                  href={pageEditHref(item.language ?? contentLanguage, item.key, item.start !== undefined) as never}>
                  <Pencil size={15} aria-hidden="true" />{fr ? "Modifier" : "Edit"}
                </Link>}
              </li>)}
            </ol>
          </section>}

          {canAccessArticles(user) && (!part || activePage) && (
            <ReferenceExplorations referenceId={entry.id} pageId={part?.pageId ?? undefined} language={contentLanguage} fr={fr} />
          )}
          {entry.slug === ELEMENTS_SLUG && entry.status === "PUBLISHED" && entry.searchable &&
            <EuclidTree fr={fr} initialBook={treeBook ?? bookNumber(part?.key) ?? 1} initialTree={!!treeBook} />}
          {(hasText || canEdit) && <section className="library-reading-card reference-overview">
            <div className="reference-heading">
              {!part && <h2>{fr ? "Présentation" : "Overview"}</h2>}
              {!hasContents && addPart}
              {hasText && writeText}
            </div>
            {hasText ? <MarkdownBlock html={html} /> : <div className="reference-empty">
              {!part && !hasContents && <p className="muted">{fr
                ? (entry.referenceType === "BOOK" ? "Cet ouvrage n’a pas encore de présentation." : "Cette référence n’a pas encore de présentation.")
                : "This entry has no overview yet."}</p>}
              {writeText}
            </div>}
            {part?.start !== undefined && canEdit && <Link className="muted text-sm" href={pageEditHref(editLanguage, part.key) as never}>
              {fr ? "Créer une page à partir de cette section" : "Create a page from this section"}
            </Link>}
          </section>}

          {!part && <details className="reference-info" open={!hasText && !hasContents}>
            <summary>{fr ? "Informations bibliographiques" : "Bibliographic information"}</summary>
            <section className="reference-record" data-type={entry.referenceType.toLowerCase()} aria-label={fr ? "Notice bibliographique" : "Bibliographic record"}>
              <div className="reference-record-cover">
                {entry.iconUrl
                  ? <><img src={entry.iconUrl} alt={entry.imageAlt ?? ""} /><ImageCredit credit={entry.imageCredit} creditUrl={entry.imageCreditUrl} license={entry.imageLicense} label={copy.imageCredit} /></>
                  : <LibraryReferenceTypeIcon type={entry.referenceType} size={30} />}
              </div>
              <div className="reference-record-body">
                <p className="library-kicker">{referenceTypeLabel(entry.referenceType, locale)}</p>
                <p className="library-citation">{formatLibraryReference(entry)}</p>
                {facts.length > 0 && <dl className="reference-record-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
              </div>
            </section>
          </details>}

          {!part && entry.container?.status === "PUBLISHED" && entry.container.searchable && !entry.container.mergedIntoId && <p>
            {fr ? "Dans " : "In "}<Link href={`/library/references/${entry.container.slug}` as never}>{entry.container.canonicalTitle}</Link>
          </p>}
          {!part && entry.collectionTitle && <section className="library-entry-section">
            <h2>{fr ? "Collection" : "Series"} · <Link href={{ pathname: "/library/references", query: { q: entry.collectionTitle } }}>{entry.collectionTitle}</Link></h2>
            <ul className="library-link-list">{collection.map(other => <li key={other.slug}>
              <Link className="library-link-title" href={`/library/references/${other.slug}` as never}>{other.canonicalTitle}</Link>
            </li>)}</ul>
          </section>}
          {!part && entry.chapters.length > 0 && <section className="library-entry-section">
            <h2>{fr ? "Textes du recueil" : "Contributions"}</h2>
            <ul className="library-link-list">{entry.chapters.map(chapter => <li key={chapter.slug}>
              <Link className="library-link-title" href={`/library/references/${chapter.slug}` as never}>{[chapter.authors,chapter.canonicalTitle].filter(Boolean).join(" — ")}</Link>
            </li>)}</ul>
          </section>}
          {!part && entry.editions.length > 0 && <details className="library-entry-section reference-info" data-category="editions">
            <summary><BookCopy size={18} aria-hidden="true" />{fr ? "Éditions et traductions" : "Editions and translations"}<span className="library-entry-section-count">{entry.editions.length}</span></summary>
            <ol className="library-link-list">{entry.editions.map(edition => <li key={edition.id} className="library-link-item">
              <span className="library-type-icon"><LibraryReferenceTypeIcon type={edition.referenceType} size={17} /></span>
              <div><Link className="library-link-title" href={`/library/references/${edition.slug}` as never}>{formatLibraryReference(edition)}</Link></div>
            </li>)}</ol>
          </details>}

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
                <div><span><Link className="library-link-title" href={`/concepts/${link.concept.slug}` as never}><AsyncMarkdownInline markdown={link.concept.title} /></Link><ContentLanguageFallback language={link.concept.language} expectedLanguage={locale} /></span><small className="library-link-meta">{fr ? "Concept" : "Concept"} · {referenceRoleLabel(link.role, locale)}{link.resourceTitle && <> · <cite>{link.resourceTitle}</cite></>}{link.locator ? `, ${link.locator}` : ""}</small></div>
              </li>)}
              {problemLinks.map(link => <li key={`p-${link.id}`} className="library-link-item">
                <span className="library-type-icon" data-kind="problem"><Puzzle size={17} aria-hidden="true" /></span>
                <div><span><Link className="library-link-title" href={`/problems/${link.problem.slug}` as never}><AsyncMarkdownInline markdown={link.problem.title} /></Link><ContentLanguageFallback language={link.problem.language} expectedLanguage={locale} /></span><small className="library-link-meta">{fr ? "Problème" : "Problem"} · {referenceRoleLabel(link.role, locale)}{link.resourceTitle && <> · <cite>{link.resourceTitle}</cite></>}{link.locator ? `, ${link.locator}` : ""}</small></div>
              </li>)}
            </ol>
          </details>}

          <details className="library-bibtex-panel">
            <summary><Code2 size={16} aria-hidden="true" />{fr ? "Citer cette référence (BibTeX)" : "Cite this reference (BibTeX)"}<span className="library-bibtex-key">{bibliography.key}</span></summary>
            {[...bibliography.errors, ...bibliography.warnings].map((message, index) => <p className="muted" key={index}>{message}</p>)}
            <pre className="library-bibtex">{bibliography.text}</pre>
          </details>
          <RelatedQuotes locale={locale} referenceId={entry.id} />
        </article>

        <LibraryEntryRail locale={locale} className="reference-rail"
          historyHref={user ? `${baseHref}/history?lang=${editLanguage}${activePage ? "&part="+part!.key : ""}` : undefined}
          editHref={canEdit ? `${baseHref}/edit?lang=${workLanguage}` : undefined}
          editLabel={fr ? "Modifier la fiche bibliographique" : "Edit bibliographic record"}
          translateHref={canEdit ? pageEditHref(otherLanguage, part?.key, otherEmbedded) : undefined}
        >
          {activePage ? <ReferenceContributors page creator={null} locale={locale}
            contributions={activePage.revisions.flatMap(r => r.editedBy ? [{ user: r.editedBy, edited: true, reviewed: false }] : [])} />
            : <ReferenceContributors creator={entry.createdBy} contributions={entry.contributions} locale={locale} />}
          {user && activePage?.revisions.find(r => r.language === editLanguage)?.previousTitle && (
            <Link className="muted text-sm" href={`${baseHref}/history?lang=${editLanguage}` as never}>
              {fr ? "Historique de la fiche d’origine" : "Original record history"}
            </Link>
          )}
        </LibraryEntryRail>
      </div>
    </LibraryPageLayout>
  );
}
