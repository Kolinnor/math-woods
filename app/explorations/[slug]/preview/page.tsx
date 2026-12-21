import Link from "next/link";
import { notFound } from "next/navigation";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ArticleBody } from "@/components/articles/ArticleBody";
import { articleAccess, articleSnapshot } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function Preview({ params }: { params: Promise<{ slug: string }> }) {
  const [{ slug }, user, locale] = await Promise.all([params, requireArticleAccess(), getInterfaceLocale()]);
  const entry = await prisma.explorationArticle.findFirst({
    where: { slug, ...articleAccess(user.id), hiddenAt: null }, select: { draft: true, language: true }
  });
  if (!entry?.draft) notFound();
  const text = articleSnapshot(entry.draft);
  const fr = locale === "fr";
  return <ForestPageLayout className="essay-shell essay-reader" titleBelowHero heroImage="/art/playlists-forest-lodge.webp"
    eyebrow={fr ? "Aperçu du brouillon" : "Draft preview"}
    title={<AsyncMarkdownInline markdown={text.title || (fr ? "Sans titre" : "Untitled")} />}
    actions={<Link className="button secondary" href={`/explorations/${slug}/edit`}>{fr ? "Reprendre la rédaction" : "Resume editing"}</Link>}>
    <ArticleBody text={text} language={entry.language} />
  </ForestPageLayout>;
}
