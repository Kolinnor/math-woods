import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { ProblemCitations } from "@/components/ProblemCitations";
import { articleStructure } from "@/lib/article-structure";
import type { ArticleText } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { readerPageLinks } from "@/lib/citation-pages-db";
import { withCitationImages } from "@/lib/citation-images";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { renderMarkdownCollectionForContentLanguage, resolveProblemLinksForLanguage } from "@/lib/translated-markdown";

export async function ArticleBody({ text, language }: { text: ArticleText; language: string }) {
  const user = await requireArticleAccess();
  const [locale, [requirements, html], topics] = await Promise.all([
    getInterfaceLocale(),
    renderMarkdownCollectionForContentLanguage([text.prerequisites, text.bodyMarkdown], language),
    resolveAdditionalConceptLinks(text.topics, language)
  ]);
  const fr = locale === "fr";
  const { headings, parts } = articleStructure(html);
  const referenceIds = text.citations.flatMap(c => c.referenceId === null ? [] : [c.referenceId]);
  const [problems, pages, sources] = await Promise.all([
    resolveProblemLinksForLanguage(parts.flatMap(p => p.problem ? [p.problem] : []), language, { status: "PUBLISHED", listed: true }),
    readerPageLinks(prisma, user, text.citations, locale),
    referenceIds.length ? prisma.libraryReference.findMany({
      where: { id: { in: referenceIds }, status: "PUBLISHED", searchable: true, mergedIntoId: null },
      select: { id: true, referenceType: true, status: true, searchable: true, mergedIntoId: true, url: true, iconUrl: true,
        iconSize: true, imageAlt: true, imageCredit: true, imageCreditUrl: true, imageLicense: true }
    }) : []
  ]);
  const solved = new Set(user && problems.size ? (await prisma.problem.findMany({
    where: { translationGroupId: { in: Array.from(problems.values(), p => p.translationGroupId) },
      attempts: { some: { userId: user.id, status: "SOLVED" } } },
    select: { translationGroupId: true }
  })).map(p => p.translationGroupId) : []);
  const contents = headings.length > 1 && <nav aria-label={fr ? "Sommaire" : "Contents"}>
    {headings.map(h => <a key={h.id} href={"#" + h.id} data-level={h.level}>{h.label}</a>)}
  </nav>;
  const toc = fr ? "Sommaire" : "Contents";
  return <div className={"essay-reading" + (contents ? " has-toc" : "")}>
    {contents && <aside className="essay-toc"><strong>{toc}</strong>{contents}</aside>}
    <article lang={language} className="essay-paper">
      {text.summary && <div className="essay-lead"><AsyncMarkdownInline markdown={text.summary} /></div>}
      {contents && <details className="essay-toc-mobile"><summary>{toc}</summary>{contents}</details>}
      {text.prerequisites && <aside className="essay-pre"><strong>{fr ? "Prérequis" : "Prerequisites"}</strong>
        <MarkdownBlock html={requirements} />
      </aside>}
      {parts.map((part, i) => {
        const problem = part.problem && problems.get(part.problem);
        if (!problem) return <MarkdownBlock key={i} html={part.html} />;
        return <Link key={i} href={problem.href as never} className="essay-problem">
          <span className="essay-eyebrow">{fr ? "Problème" : "Problem"}
            {problem.difficulty !== null && (fr ? " · Niveau " : " · Level ") + problem.difficulty}
            {solved.has(problem.translationGroupId) && <span><Check size={15} />{fr ? "Résolu" : "Solved"}</span>}
          </span>
          <span><AsyncMarkdownInline markdown={problem.title} /></span><ArrowRight size={18} />
        </Link>;
      })}
      {!!topics.length && <div className="essay-meta essay-topics">Concepts
        {topics.map(topic => <Link key={topic.slug} href={`/concepts/${topic.slug}`}><AsyncMarkdownInline markdown={topic.title} /></Link>)}
      </div>}
      <ProblemCitations citations={withCitationImages(text.citations, sources.map(reference => ({ reference })))} pageLinks={pages} locale={locale} />
    </article>
  </div>;
}
