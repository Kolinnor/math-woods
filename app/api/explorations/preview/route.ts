import { NextResponse } from "next/server";
import { canAccessArticles } from "@/lib/articles";
import type { ArticlePreview } from "@/lib/article-links";
import { conceptIntroduction } from "@/lib/article-structure";
import { getCurrentUser } from "@/lib/auth";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { conceptDomainCodes } from "@/lib/concept-domains";
import { splitConceptNote } from "@/lib/concept-note";
import { prisma } from "@/lib/db";
import { translatedDomainLabel } from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { renderInlineMarkdown } from "@/lib/markdown";
import { canViewProblem, visibleProblemWhere } from "@/lib/problem-visibility";
import { assertRateLimit, isRateLimitError } from "@/lib/rate-limit";
import { renderMarkdownForContentLanguage, resolveProblemLinksForLanguage } from "@/lib/translated-markdown";
import { contentLanguageViewHref } from "@/lib/translation-routing";

function reply(data: ArticlePreview | null, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || !canAccessArticles(user)) return reply(null, 404);
  const params = new URL(request.url).searchParams;
  const type = params.get("type"), slug = params.get("slug"), language = params.get("language");
  if ((type !== "concept" && type !== "problem") || !slug || !/^[a-z0-9-]{1,160}$/.test(slug) ||
      (language !== "fr" && language !== "en")) return reply(null, 400);

  try {
    await assertRateLimit("article-preview:" + user.id, 100, 60_000);
  } catch (error) {
    if (isRateLimitError(error)) return reply(null, 429);
    throw error;
  }

  if (type === "concept") {
    const [target] = await resolveAdditionalConceptLinks([slug], language);
    if (!target) return reply(null, 404);
    const concept = await prisma.concept.findFirst({
      where: { id: target.id, status: { not: "MISSING" } },
      select: { title: true, bodyMarkdown: true, kind: true, domainCode: true, domainCodes: true, slug: true, language: true }
    });
    if (!concept) return reply(null, 404);
    const [t, titleHtml, html] = await Promise.all([
      getTranslations(), renderInlineMarkdown(concept.title),
      renderMarkdownForContentLanguage(splitConceptNote(concept.bodyMarkdown).body, concept.language)
    ]);
    const bodyHtml = conceptIntroduction(html);
    if (!bodyHtml) return reply(null, 404);
    const domains = conceptDomainCodes(concept).map(code => translatedDomainLabel(code, t.home.domainLabels));
    return reply({
      titleHtml, bodyHtml, language: concept.language, label: [t.concepts.kinds[concept.kind], ...domains].join(" · "),
      href: contentLanguageViewHref("/concepts", concept.slug, concept.language)
    });
  }

  // Fetch only the statement. Opening an excerpt must never start an attempt.
  const visible = { ...visibleProblemWhere(user), listed: true, status: "PUBLISHED" as const };
  const problemLink = (await resolveProblemLinksForLanguage([slug], language, visible)).get(slug);
  if (!problemLink) return reply(null, 404);
  const problem = await prisma.problem.findFirst({
    where: { ...visible, slug: problemLink.slug },
    select: { slug: true, language: true, title: true, bodyMarkdown: true, isExercise: true,
      difficulty: true, authorId: true, qualityStatus: true }
  });
  if (!problem || !canViewProblem(user, problem)) return reply(null, 404);
  const [locale, titleHtml, bodyHtml] = await Promise.all([
    getInterfaceLocale(), renderInlineMarkdown(problem.title),
    renderMarkdownForContentLanguage(problem.bodyMarkdown, problem.language)
  ]);
  const fr = locale === "fr";
  const kind = problem.isExercise ? (fr ? "Exercice" : "Exercise") : (fr ? "Problème" : "Problem");
  return reply({
    titleHtml, bodyHtml, language: problem.language, isExercise: problem.isExercise,
    label: kind + (problem.difficulty == null ? "" : (fr ? " · Niveau " : " · Level ") + problem.difficulty),
    href: contentLanguageViewHref("/problems", problem.slug, problem.language)
  });
}
