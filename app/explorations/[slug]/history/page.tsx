import Link from "next/link";
import { notFound } from "next/navigation";
import { articlePageNumber, atArticlePage } from "@/lib/article-pages";
import { requireArticleAccess } from "@/lib/article-access";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ConceptStatusBadge } from "@/components/ConceptStatusBadge";
import { UserName } from "@/components/UserName";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ArticleBody } from "@/components/articles/ArticleBody";
import { articleDate, articlePerson, articleSnapshot, articleUrl, publicArticle } from "@/lib/articles";
import { prisma } from "@/lib/db";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";

export default async function ArticleHistory({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ version?: string; page?: string }>;
}) {
  await requireArticleAccess();
  const [{ slug }, { version, page: requestedPage }, locale, t] = await Promise.all([params, searchParams, getInterfaceLocale(), getTranslations()]);
  const fr = locale === "fr";
  const entry = await prisma.explorationArticle.findFirst({
    where: { slug, ...publicArticle }, select: { id: true, slug: true, language: true, revision: true,
      revisions: { orderBy: { version: "desc" }, select: { version: true, publishedAt: true } } }
  });
  if (!entry) notFound();
  const chosen = version ? Number(version) : entry.revision;
  if (!entry.revisions.some(r => r.version === chosen)) notFound();
  const eventFields = { id: true, version: true, reviewed: true, reason: true, createdAt: true, actor: { select: articlePerson } } as const;
  const record = await prisma.explorationArticleRevision.findUnique({
    where: { articleId_version: { articleId: entry.id, version: chosen }, article: publicArticle },
    select: { snapshot: true, reviewEvents: { orderBy: { id: "desc" }, select: eventFields } }
  });
  if (!record) notFound();
  // In the absence of a decision on this version, show the status it inherited.
  const events = record.reviewEvents.length || chosen === 1 ? record.reviewEvents
    : await prisma.explorationArticleReviewEvent.findMany({
      where: { articleId: entry.id, version: { lt: chosen }, revision: { article: publicArticle } },
      orderBy: [{ version: "desc" }, { id: "desc" }], take: 1, select: eventFields
    });
  const text = articleSnapshot(record.snapshot);
  const page = articlePageNumber(requestedPage, 1 + text.additionalPages.length);
  const pathname = `/explorations/${slug}/history`;
  return <ForestPageLayout className="essay-shell essay-reader concept-detail-page" workspaceClassName="concept-detail-workspace" titleBelowHero heroImage="/art/playlists-forest-lodge.webp"
    description={fr ? "Historique" : "History"} title={<AsyncMarkdownInline markdown={text.title} />}
    actions={<Link className="button secondary" href={articleUrl(entry, page) as never}>{fr ? "Version actuelle" : "Current version"}</Link>}>
    <form className="essay-meta essay-history">
      {page > 1 && <input type="hidden" name="page" value={page} />}
      <select name="version" defaultValue={chosen} aria-label="Version">
      {entry.revisions.map(r => <option key={r.version} value={r.version}>v{r.version} · {articleDate(r.publishedAt, fr)}</option>)}
    </select><button className="secondary">{fr ? "Afficher" : "View"}</button></form>
    <div className="essay-history essay-review-history">
      {!events.length && <ConceptStatusBadge status="USABLE" label={t.quality.UNREVIEWED} />}
      {events.map(event => <div key={event.id} className="essay-meta">
        <ConceptStatusBadge status={event.reviewed ? "REVIEWED" : "USABLE"}
          label={event.reviewed ? t.quality.REVIEWED : t.quality.UNREVIEWED} />
        {event.version !== chosen && <Link href={atArticlePage(`${pathname}?version=${event.version}`, page) as never}>v{event.version}</Link>}
        {event.actor && <Link href={`/profile/${event.actor.profileSlug}`}><UserName user={event.actor} /></Link>}
        {event.createdAt && <time dateTime={event.createdAt.toISOString()}>{articleDate(event.createdAt, fr)}</time>}
        {event.reason && <span>{event.reason}</span>}
      </div>)}
    </div>
    <ArticleBody text={text} language={entry.language} page={page} pathname={pathname} query={{ version: String(chosen) }} />
  </ForestPageLayout>;
}
