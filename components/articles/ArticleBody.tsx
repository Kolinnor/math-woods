import type { ComponentProps, ReactNode } from "react";
import { ChevronDown, Check, List } from "lucide-react";
import { EuclidTree } from "@/components/library/EuclidTree";
import { ArticleMenu } from "./ArticleMenu";
import { ArticlePreviews } from "./ArticlePreviews";
import { HikeReader } from "./HikeReader";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ProblemCitations } from "@/components/ProblemCitations";
import { articleStructure, resolveArticlePageLinks } from "@/lib/article-structure";
import { ArticlePagination } from "./ArticlePagination";
import { articleChapters, articleFolds } from "@/lib/article-chapters";
import { articlePages, atArticlePage } from "@/lib/article-pages";
import { HIKE_START, withHikeStart } from "@/lib/hike";
import type { ArticleText } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { readerPageLinks } from "@/lib/citation-pages-db";
import { withCitationImages } from "@/lib/citation-images";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { renderMarkdownCollectionForContentLanguage, resolveProblemLinksForLanguage } from "@/lib/translated-markdown";

export async function ArticleBody({ text, language, actions, pathname, page, query = {}, articleId = null, discussion }: {
  text: ArticleText; language: string; actions?: ReactNode;
  pathname: string; page: number; query?: Record<string, string>;
  // For hikes: where progress is saved, and the discussion of the steps.
  articleId?: number | null; discussion?: ReactNode;
}) {
  const pages = articlePages(text);
  const markdown = pages[page - 1], hike = text.steps.length > 0;
  const user = await requireArticleAccess();
  const [locale, [requirements, ...bodies], topics, progress] = await Promise.all([
    getInterfaceLocale(),
    renderMarkdownCollectionForContentLanguage(
      [text.prerequisites, ...(hike ? text.steps.map(step => step.bodyMarkdown) : [markdown])],
      language, { preserveParagraphGaps: !hike }
    ),
    resolveAdditionalConceptLinks(text.topics, language),
    !hike || articleId === null ? null : prisma.explorationProgress.findUnique({
      where: { userId_articleId: { userId: user.id, articleId } }, select: { stepId: true, completedStepIds: true }
    })
  ]);
  const fr = locale === "fr";
  const outline = hike ? [] : pages.map(articleChapters);
  const sections = bodies.map(html => articleStructure(
    hike ? html : resolveArticlePageLinks(html, pages.length, query, page), language, outline[page - 1],
    hike ? [] : articleFolds(markdown)
  ));
  const referenceIds = text.citations.flatMap(c => c.referenceId === null ? [] : [c.referenceId]);
  const [problems, citationPages, sources] = await Promise.all([
    resolveProblemLinksForLanguage(sections.flatMap(section => section.parts).flatMap(p => p.problem ? [p.problem] : []), language, { status: "PUBLISHED", listed: true }),
    readerPageLinks(prisma, user, text.citations, locale),
    referenceIds.length ? prisma.libraryReference.findMany({
      where: { id: { in: referenceIds }, status: "PUBLISHED", searchable: true, mergedIntoId: null },
      select: { id: true, referenceType: true, status: true, searchable: true, mergedIntoId: true, url: true, iconUrl: true,
        iconSize: true, imageAlt: true, imageCredit: true, imageCreditUrl: true, imageLicense: true }
    }) : []
  ]);
  const states = user && problems.size ? await prisma.problem.findMany({
    where: { translationGroupId: { in: Array.from(problems.values(), p => p.translationGroupId) } },
    select: { slug: true, isExercise: true, translationGroupId: true,
      attempts: { where: { userId: user.id, status: "SOLVED" }, take: 1, select: { id: true } } }
  }) : [];
  const solved = new Set(states.filter(p => p.attempts.length).map(p => p.translationGroupId));
  const exercises = new Set(states.filter(p => p.isExercise).map(p => p.slug));
  const preLabel = fr ? "Prérequis" : "Prerequisites";
  // On a hike, the prerequisites are on the first page.
  const aside = !hike && text.prerequisites;
  const menuLabel = !actions ? preLabel : aside
    ? (fr ? "Actions et prérequis" : "Actions and prerequisites")
    : (fr ? "Actions de l’exploration" : "Exploration actions");
  const rail = (actions || aside) && <aside className="essay-rail">
    {(actions || aside) && <ArticleMenu label={menuLabel}>
      {actions}
      {aside && <section className="essay-pre">
        <strong>{preLabel}</strong>
        <div lang={language}><MarkdownBlock html={requirements} /></div>
      </section>}
    </ArticleMenu>}
  </aside>;
  const content = (section: number) => sections[section].parts.map((part, i) => {
    if (part.euclid) return <EuclidTree key={i} fr={fr} {...part.euclid} />;
    const problem = part.problem && problems.get(part.problem);
    if (!problem) return <MarkdownBlock key={i} html={part.html} />;
    const exercise = exercises.has(problem.slug);
    return <a key={i} href={problem.href} className="essay-problem">
      <span className="essay-eyebrow">{exercise ? (fr ? "Exercice" : "Exercise") : (fr ? "Problème" : "Problem")}
        {problem.difficulty !== null && (fr ? " · Niveau " : " · Level ") + problem.difficulty}
        {solved.has(problem.translationGroupId) && <span><Check size={15} />{fr ? "Résolu" : "Solved"}</span>}
      </span>
      <span><AsyncMarkdownInline markdown={problem.title} /></span><ChevronDown size={18} />
    </a>;
  });
  const notes = <>
    {!!topics.length && <div className="essay-meta essay-topics">Concepts
      {topics.map(topic => <a key={topic.slug} href={`/concepts/${topic.slug}`}><AsyncMarkdownInline markdown={topic.title} /></a>)}
    </div>}
    <ProblemCitations citations={withCitationImages(text.citations, sources.map(reference => ({ reference })))} pageLinks={citationPages} locale={locale} />
  </>;
  if (hike) {
    const steps = withHikeStart<ComponentProps<typeof HikeReader>["steps"][number]>({
      id: HIKE_START, parentId: null, joins: [], difficulty: "EASY", title: fr ? "Avant de partir" : "Before you leave",
      content: <>
        <div className="hike-lead">{text.summary ? <AsyncMarkdownInline markdown={text.summary} />
          : <span className="muted">{fr ? "Le résumé apparaîtra ici." : "The summary will appear here."}</span>}</div>
        {text.prerequisites && <section className="hike-prerequisites"><strong>{preLabel}</strong><MarkdownBlock html={requirements} /></section>}
      </>
    }, text.steps.map((step, i) => ({
      id: step.id, parentId: step.parentId, joins: step.joins, difficulty: step.difficulty,
      title: step.title ? <AsyncMarkdownInline markdown={step.title} /> : (fr ? "Étape " : "Step ") + (i + 1), content: content(i)
    })));
    return <HikeReader articleId={articleId} steps={steps} progress={progress} language={language} fr={fr} rail={rail} discussion={discussion}>{notes}</HikeReader>;
  }
  const search = new URLSearchParams(query).toString();
  const navigation = { path: search ? pathname + "?" + search : pathname, active: page - 1, total: pages.length, fr };
  // Extracted MathML text loses fractions and exponents. Keep the source
  // labels for formulas and only the anchors actually rendered on this page.
  const current = new Map(outline[page - 1].map(heading => [heading.id, heading]));
  outline[page - 1] = sections[0].headings.map(heading => current.get(heading.id) ?? heading);
  const toc = fr ? "Sommaire" : "Contents";
  const contents = (pages.length > 1 || outline[0].length > 1) && <details className="essay-toc">
    <summary><List size={17} aria-hidden />{toc}<ChevronDown size={16} aria-hidden /></summary>
    <nav aria-label={toc}>
      {outline.map((chapters, i) => {
        const path = i + 1 === page ? "" : atArticlePage(navigation.path, i + 1);
        const levels = [...new Set(chapters.map(h => h.level))].sort();
        return <div key={i}>
          {pages.length > 1 && <a className="essay-toc-page" aria-current={path ? undefined : "page"}
            href={path + "#exploration-text"}>Page {i + 1}</a>}
          {chapters.map(h => <a key={h.id} href={path + "#" + h.id}
            style={{ paddingInlineStart: levels.indexOf(h.level) * .85 + "rem" }}>
            {h.label.includes("$") ? <AsyncMarkdownInline markdown={h.label} links={false} /> : h.label}
          </a>)}
        </div>;
      })}
    </nav>
  </details>;
  return <ArticlePreviews key={language + locale + page} language={language} fr={fr} rail={rail}>
    <ArticlePagination {...navigation} top />
    {!markdown && <p className="muted">{fr ? "Cette page est vide." : "This page is empty."}</p>}
    {contents}
    {content(0)}
    {notes}
    <ArticlePagination {...navigation} />
  </ArticlePreviews>;
}
