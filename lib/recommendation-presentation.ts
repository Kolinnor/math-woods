import { recommendationsForUser } from "@/lib/recommendation-engine";
import { dictionaryForContentLanguage } from "@/lib/i18n/dictionary";
import { translatedDomainLabel } from "@/lib/domains";
import { renderInlineMarkdown } from "@/lib/markdown";
import { renderMarkdownForContentLanguage } from "@/lib/translated-markdown";
import type { RecommendationBatchView, RecommendationViewMode } from "@/lib/recommendation-view-types";

export async function recommendationBatchView(data: Awaited<ReturnType<typeof recommendationsForUser>>,
  locale: string, mode: RecommendationViewMode = "reader"): Promise<RecommendationBatchView | null> {
  if (!data?.batchId || !data.expiresAt) return null;
  const t = dictionaryForContentLanguage(locale);
  return { id: data.batchId, expiresAt: data.expiresAt, language: data.language,
    customDifficulty: Boolean(data.adaptation.offset || data.adaptation.boost),
    items: await Promise.all(data.recommendations.map(async ({problem}) => ({
      id: problem.id, slug: problem.slug, title: problem.title,
      titleHtml: await renderInlineMarkdown(problem.title),
      bodyHtml: mode === "reader" ? await renderMarkdownForContentLanguage(problem.bodyMarkdown, problem.language) : "",
      difficulty: problem.difficulty,
      domain: problem.visibleDomains.map(domain => translatedDomainLabel(domain, t.home.domainLabels)).join(" · "),
      isExercise: problem.isExercise
    }))) };
}
