import { QuoteFace } from "@/components/quotes/QuoteFace";
import { canUseModerationTools } from "@/lib/permissions";
import { ContentTranslations } from "@/components/ContentTranslations";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserName } from "@/components/UserName";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { canViewProblem, visibleProblemWhere } from "@/lib/problem-visibility";
import { problemStyleLabel } from "@/lib/problem-styles";
import {
  resolveConceptLinksForLanguage,
  resolveConceptTitlesForLanguage,
  resolveProblemLinksForLanguage
} from "@/lib/translated-markdown";

export const dynamic = "force-dynamic";

export default async function QuotePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [user, t, interfaceLocale] = await Promise.all([
    getCurrentUser(),
    getTranslations(),
    getInterfaceLocale()
  ]);
  const quote = await prisma.quote.findUnique({
    where: { slug, archivedAt: null },
    include: {
      contributor: true,
      mathematician: { select: { slug: true, status: true } },
      reference: { select: { slug: true, status: true, searchable: true, mergedIntoId: true } },
      relatedProblems: {
        where: { problem: { status: "PUBLISHED", listed: true } },
        include: {
          problem: true
        },
        orderBy: { problem: { title: "asc" } }
      },
      relatedConcepts: {
        where: { concept: { canAppearInConceptBrowser: true } },
        include: {
          concept: {
            include: { aliases: { orderBy: { alias: "asc" } } }
          }
        },
        orderBy: { concept: { title: "asc" } }
      }
    }
  });

  if (!quote) notFound();
  const canEdit = Boolean(user && canUseModerationTools(user));
  const fr = interfaceLocale === "fr";
  const translations = await prisma.quote.findMany({
    where: { translationGroupId: quote.translationGroupId, id: { not: quote.id }, archivedAt: null },
    select: { language: true, slug: true }
  });
  const relatedProblems = quote.relatedProblems.filter(({ problem }) => canViewProblem(user, problem));
  const relatedProblemSlugs = relatedProblems.map(({ problem }) => problem.slug);
  const relatedConceptSlugs = quote.relatedConcepts.map(({ concept }) => concept.slug);
  const [problemLinkBySlug, conceptLinkBySlug, conceptTitleBySlug] = await Promise.all([
    resolveProblemLinksForLanguage(relatedProblemSlugs, quote.language, {
      status: "PUBLISHED",
      listed: true,
      ...visibleProblemWhere(user)
    }),
    resolveConceptLinksForLanguage(relatedConceptSlugs, quote.language),
    resolveConceptTitlesForLanguage(relatedConceptSlugs, quote.language)
  ]);

  return (
    <ForestPageLayout
      title={quote.attribution === "ANONYMOUS" ? (fr ? "Anonyme" : "Anonymous") : quote.attributedTo ?? t.quotePage.unattributed}
      eyebrow={t.quotePage.eyebrow}
      heroImage="/art/pine-forest.jpg"
      heroAlt="Ivan Shishkin, Pine Forest"
      description={
        <span>
          {t.quotePage.addedBy} {quote.contributor ? <UserName user={quote.contributor} /> : t.quotePage.formerUser} {t.quotePage.on}{" "}
          {quote.createdAt.toLocaleDateString(interfaceLocale)}
        </span>
      }
      meta={
        <>
          <p>{t.quotePage.relatedProblemsCount(relatedProblems.length)}</p>
          <p>{t.quotePage.relatedConceptsCount(quote.relatedConcepts.length)}</p>
        </>
      }
    >
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <article>
        <QuoteFace locale={interfaceLocale} quote={quote} />

        {quote.noteHtml && (
          <section className="mt-6 reading-surface">
            <h2 className="mb-3 text-lg font-semibold">{t.quotePage.note}</h2>
            <MarkdownBlock html={quote.noteHtml} />
          </section>
        )}

        <section className="mt-6 grid gap-4 md:grid-cols-2">
          <div>
            <h2 className="mb-3 text-lg font-semibold">{t.quotePage.relatedProblems}</h2>
            <div className="grid gap-3">
              {relatedProblems.map(({ problem }) => (
                <Link key={problem.id} href={(problemLinkBySlug.get(problem.slug)?.href ?? `/problems/${problem.slug}`) as never} className="panel block p-4">
                  <div className="font-medium">
                    <AsyncMarkdownInline markdown={problemLinkBySlug.get(problem.slug)?.title ?? problem.title} />
                    <ContentLanguageFallback language={problemLinkBySlug.get(problem.slug)?.language ?? problem.language} expectedLanguage={quote.language} />
                  </div>
                  <div className="muted mt-2 flex flex-wrap gap-2 text-xs">
                    {problem.styles.map((style) => (
                      <span key={style} className="tag">
                        {problemStyleLabel(style, problem.language)}
                      </span>
                    ))}
                  </div>
                </Link>
              ))}
              {relatedProblems.length === 0 && <p className="empty-state">{t.quotePage.noRelatedProblems}</p>}
            </div>
          </div>

          <div>
            <h2 className="mb-3 text-lg font-semibold">{t.quotePage.relatedConcepts}</h2>
            <div className="grid gap-3">
              {quote.relatedConcepts.map(({ concept }) => (
                <Link key={concept.id} href={(conceptLinkBySlug.get(concept.slug)?.href ?? `/concepts/${concept.slug}`) as never} className="panel block p-4">
                  <div className="font-medium"><AsyncMarkdownInline markdown={conceptTitleBySlug.get(concept.slug) ?? concept.title} /><ContentLanguageFallback language={conceptLinkBySlug.get(concept.slug)?.language ?? concept.language} expectedLanguage={quote.language} /></div>
                  {concept.aliases.length > 0 && (
                    <div className="muted mt-1 text-xs"><AsyncMarkdownInline markdown={concept.aliases.map((alias) => alias.alias).join(", ")} /></div>
                  )}
                </Link>
              ))}
              {quote.relatedConcepts.length === 0 && <p className="empty-state">{t.quotePage.noRelatedConcepts}</p>}
            </div>
          </div>
        </section>
      </article>

      <aside className="grid content-start gap-5">
        <section className="action-surface">
          <ContentTranslations currentLanguage={quote.language} hrefPrefix="/quotes"
            translations={translations.map(item => ({ ...item, title: item.language }))}
            createHref={canEdit && !translations.length ? "/library/quotes/new?translate=" + quote.slug : undefined}
            addTranslationLabel={fr ? "Traduire la citation" : "Translate quote"} />
          {canEdit && <>
            <Link href={`/library/quotes/${quote.slug}/edit`} className="button">{fr ? "Modifier la citation" : "Edit quote"}</Link>
            <Link href="/library/quotes">{fr ? "Citations de la bibliothèque" : "Library quotes"}</Link>
            {quote.mathematician?.status === "PUBLISHED" && <Link href={`/library/mathematicians/${quote.mathematician.slug}`}>{quote.attributedTo}</Link>}
            {quote.reference?.status === "PUBLISHED" && quote.reference.searchable && !quote.reference.mergedIntoId &&
              <Link href={`/library/references/${quote.reference.slug}`}>{quote.provenance}</Link>}
          </>}
          <Link href="/quotes" className="button secondary">
            {t.quotePage.allQuotes}
          </Link>
          <details className="problem-origin text-sm" open>
            <summary>
              <span className="muted">{t.quotePage.provenance}</span>
              <span>{quote.provenance === "Unknown" && fr ? "Inconnue" : quote.provenance}</span>
            </summary>
            <p className="whitespace-pre-wrap pt-3">
              {quote.provenanceDetails || t.quotePage.noProvenanceDetails}
            </p>
          </details>
        </section>
      </aside>
    </div>
    </ForestPageLayout>
  );
}
