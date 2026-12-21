import Link from "next/link";
import { notFound } from "next/navigation";
import { requireArticleAccess } from "@/lib/article-access";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ArticleBody } from "@/components/articles/ArticleBody";
import { articleDate, articleSnapshot, articleUrl, publicArticle } from "@/lib/articles";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function ArticleHistory({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ version?: string }>;
}) {
  await requireArticleAccess();
  const [{ slug }, { version }, locale] = await Promise.all([params, searchParams, getInterfaceLocale()]);
  const fr = locale === "fr";
  const entry = await prisma.explorationArticle.findFirst({
    where: { slug, ...publicArticle }, select: { id: true, slug: true, language: true, revision: true,
      revisions: { orderBy: { version: "desc" }, select: { version: true, publishedAt: true } } }
  });
  if (!entry) notFound();
  const chosen = version ? Number(version) : entry.revision;
  if (!entry.revisions.some(r => r.version === chosen)) notFound();
  const record = await prisma.explorationArticleRevision.findUnique({
    where: { articleId_version: { articleId: entry.id, version: chosen }, article: publicArticle }
  });
  if (!record) notFound();
  const text = articleSnapshot(record.snapshot);
  return <ForestPageLayout className="essay-shell essay-reader" titleBelowHero heroImage="/art/playlists-forest-lodge.webp"
    eyebrow={fr ? "Historique" : "History"} title={<AsyncMarkdownInline markdown={text.title} />}
    actions={<Link className="button secondary" href={articleUrl(entry) as never}>{fr ? "Version actuelle" : "Current version"}</Link>}>
    <form className="essay-meta essay-history"><select name="version" defaultValue={chosen} aria-label="Version">
      {entry.revisions.map(r => <option key={r.version} value={r.version}>v{r.version} · {articleDate(r.publishedAt, fr)}</option>)}
    </select><button className="secondary">{fr ? "Afficher" : "View"}</button></form>
    <ArticleBody text={text} language={entry.language} />
  </ForestPageLayout>;
}
