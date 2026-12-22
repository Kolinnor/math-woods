import Link from "next/link";
import { notFound } from "next/navigation";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ArticleBody } from "@/components/articles/ArticleBody";
import { articleAccess, articleSnapshot } from "@/lib/articles";
import { articlePageNumber, atArticlePage } from "@/lib/article-pages";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function Preview({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }>;
}) {
  const [{ slug }, query, user, locale] = await Promise.all([params, searchParams, requireArticleAccess(), getInterfaceLocale()]);
  const entry = await prisma.explorationArticle.findFirst({
    where: { slug, ...articleAccess(user.id), hiddenAt: null }, select: { draft: true, language: true }
  });
  if (!entry?.draft) notFound();
  const text = articleSnapshot(entry.draft);
  const page = articlePageNumber(query.page, 1 + text.additionalPages.length);
  const fr = locale === "fr";
  return <ForestPageLayout className="essay-shell essay-reader concept-detail-page" workspaceClassName="concept-detail-workspace" titleBelowHero heroImage="/art/playlists-forest-lodge.webp"
    description={fr ? "Aperçu du brouillon" : "Draft preview"}
    title={<AsyncMarkdownInline markdown={text.title || (fr ? "Sans titre" : "Untitled")} />}
    actions={<Link className="button secondary" href={atArticlePage(`/explorations/${slug}/edit`, page) as never}>{fr ? "Reprendre la rédaction" : "Resume editing"}</Link>}>
    <ArticleBody text={text} language={entry.language} pathname={`/explorations/${slug}/preview`} page={page} />
  </ForestPageLayout>;
}
