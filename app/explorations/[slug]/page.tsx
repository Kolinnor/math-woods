import { Bookmark, CheckCheck, Heart, History, MessageCircle, PenLine } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ContentTranslations } from "@/components/ContentTranslations";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { UserName } from "@/components/UserName";
import { ArticleBody } from "@/components/articles/ArticleBody";
import { ArticleDiscussion } from "@/components/articles/ArticleDiscussion";
import { moderateArticle, reactToArticle, reviewArticle } from "@/lib/actions/article-actions";
import { articleDate, articleLink, articlePerson, articleSnapshot, articleUrl, canWriteArticle, publicArticle } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { translatedDomainLabel } from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { canUseModerationTools, isVerifiedContributor } from "@/lib/permissions";
import { getPreferredContentLanguage } from "@/lib/server-language";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ viewLanguage?: string; before?: string }> };

export async function generateMetadata({ params }: Props) {
  await requireArticleAccess();
  const entry = await prisma.explorationArticle.findFirst({
    where: { slug: (await params).slug, ...publicArticle }, select: { title: true, summary: true }
  });
  return entry ? { title: entry.title + " · Math Woods", description: entry.summary } : {};
}

export default async function ArticlePage({ params, searchParams }: Props) {
  const [{ slug }, query, user, locale, language, t] = await Promise.all([
    params, searchParams, requireArticleAccess(), getInterfaceLocale(), getPreferredContentLanguage(), getTranslations()
  ]);
  const fr = locale === "fr";
  const viewer = { where: { id: user?.id ?? -1 }, select: { id: true } };
  const entry = await prisma.explorationArticle.findFirst({
    where: { slug, ...publicArticle },
    select: { ...articleLink, revision: true, publishedAt: true, originalId: true, authorId: true, author: { select: articlePerson },
      reviewedBy: { select: articlePerson }, editors: viewer, contributors: { select: articlePerson }, likedBy: viewer, savedBy: viewer,
      _count: { select: { likedBy: true, comments: true } },
      revisions: { orderBy: { version: "desc" }, take: 1, select: { snapshot: true } } }
  });
  if (!entry || !entry.publishedAt) notFound();
  const translations = await prisma.explorationArticle.findMany({
    where: { translationGroupId: entry.translationGroupId, id: { not: entry.id }, ...publicArticle },
    select: { ...articleLink, author: { select: articlePerson } }
  });
  const alternate = translations.find(item => item.language === (query.viewLanguage || language));
  if (alternate && !query.before) redirect(articleUrl(alternate) as never);
  const text = articleSnapshot(entry.revisions[0].snapshot);
  const original = entry.originalId && translations.find(other => other.id === entry.originalId);
  const canWrite = user && isVerifiedContributor(user);
  const edit = canWrite && canWriteArticle(user.id, entry);
  const moderator = user && canUseModerationTools(user);
  const reviewed = entry.reviewedBy;
  const liked = entry.likedBy.length > 0;
  const saved = entry.savedBy.length > 0;
  return <ForestPageLayout heroImage="/art/playlists-forest-lodge.webp" titleBelowHero className="essay-shell essay-reader"
    title={<AsyncMarkdownInline markdown={text.title} />}
    eyebrow={<><Link href="/explorations">Explorations</Link> · {text.domainCodes.map(code => translatedDomainLabel(code, t.home.domainLabels)).join(" · ")}</>}
    meta={<div className="essay-meta">
      {original && <><Link href={articleUrl(original) as never}><UserName user={original.author} /></Link> · {fr ? "Traduction de" : "Translated by"}</>}
      {[entry.author, ...entry.contributors].map(author => <Link key={author.id} href={`/profile/${author.profileSlug}`}><UserName user={author} /></Link>)}
      <time>{articleDate(entry.publishedAt, fr)}</time>
      {reviewed && <span className="essay-reviewed"><CheckCheck size={16} />{fr ? "Relue par" : "Reviewed by"} <UserName user={reviewed} /></span>}
    </div>}
    actions={<div className="essay-meta">
      <ContentTranslations currentLanguage={entry.language} translations={translations.map(({ language, title, slug }) => ({ language, title, slug }))}
        hrefPrefix="/explorations" addTranslationLabel={fr ? "Traduire" : "Translate"}
        createHref={canWrite && !translations.length && !entry.originalId ? "/explorations/new?translate=" + slug : undefined} />
      {edit && <Link className="button secondary" href={`/explorations/${slug}/edit`}><PenLine size={15} />{fr ? "Modifier" : "Edit"}</Link>}
    </div>}>
    <ArticleBody text={text} language={entry.language} />
    <div className="essay-meta essay-toolbar">
      {canWrite && entry.authorId !== user.id ?
        <form action={reactToArticle.bind(null, entry.id, "like", !liked)}><button className="secondary" aria-pressed={liked}>
          <Heart size={16} fill={liked ? "currentColor" : "none"} />{fr ? "J’aime" : "Like"} · {entry._count.likedBy}</button></form>
        : <span><Heart size={16} /> {entry._count.likedBy}</span>}
      {canWrite && <form action={reactToArticle.bind(null, entry.id, "save", !saved)}><button className="secondary" aria-pressed={saved}>
        <Bookmark size={16} fill={saved ? "currentColor" : "none"} />{fr ? "Favoris" : "Bookmark"}</button></form>}
      <a href="#discussion"><MessageCircle size={16} />{entry._count.comments}</a>
      <Link href={`/explorations/${slug}/history`}><History size={16} />{fr ? "Historique" : "History"}</Link>
      {moderator && !reviewed && !edit && !entry.contributors.some(c => c.id === user.id) &&
        <form action={reviewArticle.bind(null, entry.id, entry.revision)}><button className="secondary">{fr ? "Marquer comme relue" : "Mark as reviewed"}</button></form>}
      {moderator && <details><summary>{fr ? "Modération" : "Moderation"}</summary>
        <form action={moderateArticle.bind(null, entry.id, true)}><button className="secondary">{fr ? "Masquer l’exploration" : "Hide exploration"}</button></form>
      </details>}
    </div>
    <ArticleDiscussion id={entry.id} revision={entry.revision} fr={fr} before={query.before} />
  </ForestPageLayout>;
}
