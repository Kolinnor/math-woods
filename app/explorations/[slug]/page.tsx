import { Clock3, Heart, History, MessageCircle, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionFeedbackForm } from "@/components/ActionFeedbackForm";
import { ConceptStatusBadge } from "@/components/ConceptStatusBadge";
import { ReviewDisclosure, StatusChangeFields } from "@/components/ReviewControls";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ContentTranslations } from "@/components/ContentTranslations";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { UserName } from "@/components/UserName";
import { ArticleBody } from "@/components/articles/ArticleBody";
import { ArticleCorrection, ArticleShare } from "@/components/articles/ArticleMenu";
import { ArticleDelete } from "@/components/articles/ArticleDelete";
import { ArticleDiscussion } from "@/components/articles/ArticleDiscussion";
import { moderateArticle, reactToArticle, setArticleReview } from "@/lib/actions/article-actions";
import { articleDate, articleLink, articlePerson, articleSnapshot, articleUrl,
  canDeleteArticle, canReopenArticle, canReviewArticle, canWriteArticle, latestArticleReview, publicArticle } from "@/lib/articles";
import { articlePageNumber, atArticlePage } from "@/lib/article-pages";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { translatedDomainLabel } from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { canUseAdminTools, isVerifiedContributor } from "@/lib/permissions";
import { getPreferredContentLanguage } from "@/lib/server-language";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ viewLanguage?: string; before?: string; page?: string }> };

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
    select: { ...articleLink, version: true, revision: true, publishedAt: true, originalId: true, authorId: true, author: { select: articlePerson },
      reviewedById: true, editors: viewer, contributors: { select: articlePerson }, likedBy: viewer, savedBy: viewer,
      _count: { select: { likedBy: true, comments: true } },
      revisions: { orderBy: { version: "desc" }, take: 1, select: { snapshot: true, reviewEvents: latestArticleReview } } }
  });
  if (!entry || !entry.publishedAt) notFound();
  const translations = await prisma.explorationArticle.findMany({
    where: { translationGroupId: entry.translationGroupId, id: { not: entry.id }, ...publicArticle },
    select: { ...articleLink, author: { select: articlePerson } }
  });
  const alternate = translations.find(item => item.language === (query.viewLanguage || language));
  if (alternate && !query.before) redirect(articleUrl(alternate, articlePageNumber(query.page)) as never);
  const text = articleSnapshot(entry.revisions[0].snapshot);
  const page = articlePageNumber(query.page, 1 + text.additionalPages.length);
  const pathname = "/explorations/" + slug;
  const hike = text.steps.length > 0;
  const href = articleUrl(entry, page);
  const original = entry.originalId && translations.find(other => other.id === entry.originalId);
  const canWrite = user && isVerifiedContributor(user);
  const edit = canWriteArticle(user, entry);
  const editPath = pathname + "/edit" + (entry.editors.length ? "?published=1" : "");
  const canModerate = user && canUseAdminTools(user);
  const reviewed = entry.reviewedById !== null;
  const lastEventId = entry.revisions[0].reviewEvents[0]?.id ?? null;
  const liked = entry.likedBy.length > 0;
  const saved = entry.savedBy.length > 0;
  const discussion = <ArticleDiscussion href={href} id={entry.id} revision={entry.revision} fr={fr} before={query.before}
    steps={hike ? text.steps.map(({ id, title }) => ({ id, title })) : undefined} />;
  return <ForestPageLayout heroImage="/art/playlists-forest-lodge.webp" titleBelowHero className="essay-shell essay-reader concept-detail-page" workspaceClassName="concept-detail-workspace"
    title={<AsyncMarkdownInline markdown={text.title} />}
    description={<>
      <span>
        {text.domainCodes.map(code => translatedDomainLabel(code, t.home.domainLabels)).join(" · ")} /{" "}
        {reviewed ? <ConceptStatusBadge status="REVIEWED" label={t.quality.REVIEWED} /> : (
          <ReviewDisclosure label={t.quality.UNREVIEWED} closeLabel={t.common.close}
            notice={fr ? "Cette exploration n’a pas encore été relue par un autre utilisateur de confiance."
              : "This exploration has not yet been reviewed by another trusted user."}
            markLabel={fr ? "Marquer cette exploration comme relue" : "Mark this exploration as reviewed"}
            action={canReviewArticle(user, entry)
              ? setArticleReview.bind(null, entry.id, entry.revision, lastEventId, true) : undefined}
            requirement={fr ? "La relecture doit être effectuée par une personne qui n’a pas participé à la rédaction."
              : "The reviewer must be someone who did not help write this exploration."} />
        )}
      </span>
      <span className="essay-meta">
        {original && <><Link href={articleUrl(original, page) as never}><UserName user={original.author} /></Link> · {fr ? "Traduction de" : "Translated by"}</>}
        {[entry.author, ...entry.contributors].map(author => <Link key={author.id} href={`/profile/${author.profileSlug}`}><UserName user={author} /></Link>)}
        <time>{articleDate(entry.publishedAt, fr)}</time>
        {(!canWrite || entry.authorId === user.id) && <span className="essay-likes">
          <Heart size={16} aria-label={fr ? "Mentions J’aime" : "Likes"} />{entry._count.likedBy}
        </span>}
      </span>
    </>}
    meta={<div className="concept-translation-row">
      <ContentTranslations currentLanguage={entry.language} translations={translations.map(({ language, title, slug }) => ({ language, title, slug }))}
        hrefPrefix="/explorations" page={page} addTranslationLabel={fr ? "Traduire" : "Translate"}
        createHref={canWrite && (!hike || canModerate) && !translations.length && !entry.originalId ? atArticlePage("/explorations/new?translate=" + slug, page) : undefined} />
    </div>}>
    <ArticleBody text={text} articleId={entry.id} discussion={hike && discussion} language={entry.language} pathname={pathname} page={page} query={{ viewLanguage: entry.language }} actions={
      <div className="essay-toolbar">
        <form>
          <nav className="problem-rail-actions" aria-label="Exploration">
            {edit && <Link href={atArticlePage(editPath, page) as never}>
              <span className="problem-rail-action-label"><Pencil size={16} aria-hidden="true" />{t.conceptDetail.edit}</span>
            </Link>}
            <a href="#discussion">
              <span className="problem-rail-action-label"><MessageCircle size={16} aria-hidden="true" />{t.conceptDetail.talk}</span>
              <span className="problem-rail-action-count">{entry._count.comments}</span>
            </a>
            <Link href={atArticlePage(pathname + "/history", page) as never}>
              <span className="problem-rail-action-label"><History size={16} aria-hidden="true" />{t.conceptDetail.history}</span>
            </Link>
            <ArticleShare href={href} fr={fr} />
            {canWrite && entry.authorId !== user.id && <ArticleCorrection fr={fr} />}
            {canWrite && entry.authorId !== user.id && <button formAction={reactToArticle.bind(null, entry.id, "like", !liked)} aria-pressed={liked}>
              <span className="problem-rail-action-label"><Heart size={16} aria-hidden="true" fill={liked ? "currentColor" : "none"} />{fr ? "J’aime" : "Like"}</span>
              <span className="problem-rail-action-count">{entry._count.likedBy}</span>
            </button>}
            {canWrite && <button formAction={reactToArticle.bind(null, entry.id, "save", !saved)} aria-pressed={saved}>
              <span className="problem-rail-action-label"><Clock3 size={16} aria-hidden="true" />{fr ? "À voir plus tard" : "Watch later"}</span>
            </button>}
          </nav>
        </form>
        {reviewed && canReopenArticle(user, entry) && (
          <details className="concept-status-controls">
            <summary>{t.conceptDetail.changeStatus}</summary>
            <ActionFeedbackForm action={setArticleReview.bind(null, entry.id, entry.revision, lastEventId, false)}>
              <StatusChangeFields labels={t.conceptDetail} targets={[{ value: "USABLE", label: t.quality.UNREVIEWED }]}
                help={fr ? "Rétrogradez cette exploration lorsque son statut actuel ne correspond plus à son contenu."
                  : "Downgrade this exploration when its current status no longer reflects its content."}
                confirmation={fr ? "Repasser cette exploration au statut « Non relu » ? La raison figurera dans l’historique."
                  : "Mark this exploration as unreviewed? The reason will appear in the history."} />
            </ActionFeedbackForm>
          </details>
        )}
        {canModerate && <details className="essay-moderation"><summary>{fr ? "Modération" : "Moderation"}</summary>
          <form action={moderateArticle.bind(null, entry.id, true)}><button className="secondary">{fr ? "Masquer l’exploration" : "Hide exploration"}</button></form>
        </details>}
        {canDeleteArticle(user, entry) && <ArticleDelete entry={entry} fr={fr} />}
      </div>
    } />
    {!hike && discussion}
  </ForestPageLayout>;
}
