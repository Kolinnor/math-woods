import Link from "next/link";
import { notFound } from "next/navigation";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserName } from "@/components/UserName";
import { ForumComposer } from "@/components/forum/ForumComposer";
import { ForumForm } from "@/components/forum/ForumForm";
import { ForumReadMarker } from "@/components/forum/ForumReadMarker";
import { followForumAction, likeForumAction, moderateForumAction, replyForumAction, reportForumAction } from "@/lib/actions/forum-actions";
import { prisma } from "@/lib/db";
import { forumUserSelect, requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { canEditForumPost, canModerateForum, FORUM_PAGE_SIZE, forumId, forumPage, forumPath } from "@/lib/forum-policy";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function ForumTopicPage({ params, searchParams }: {
  params: Promise<{ topicId: string }>; searchParams: Promise<{ page?: string; replyTo?: string }>;
}) {
  const user = await requireForumUser();
  const [{ topicId: raw }, query, locale] = await Promise.all([params, searchParams, getInterfaceLocale()]);
  const id = forumId(raw);
  if (!id) notFound();
  const admin = canModerateForum(user);
  const copy = forumCopy[locale];
  const topic = await prisma.forumTopic.findUnique({ where: { id }, include: { memberships: { where: { userId: user.id } } } });
  if (!topic || (topic.hiddenAt && !admin)) notFound();
  const member = topic.memberships[0];
  const pages = Math.max(1, Math.ceil(topic.lastPostNumber / FORUM_PAGE_SIZE));
  const page = Math.min(pages, query.page ? forumPage(query.page) : Math.floor(Math.min(member?.lastReadNumber ?? 0, topic.lastPostNumber - 1) / FORUM_PAGE_SIZE) + 1);
  const posts = await prisma.forumPost.findMany({ where: { topicId: id, number: { gt: (page - 1) * FORUM_PAGE_SIZE, lte: page * FORUM_PAGE_SIZE } }, orderBy: { number: "asc" },
    include: { author: { select: forumUserSelect }, parent: { select: { number: true, hiddenAt: true } },
      likes: { where: { userId: user.id }, select: { userId: true } }, _count: { select: { likes: true } } } });
  const parentId = forumId(query.replyTo);
  const replyTarget = parentId ? await prisma.forumPost.findFirst({ where: { id: parentId, topicId: id, hiddenAt: null }, select: { id: true, number: true } }) : null;
  const following = member?.following === true;
  return <>
    <header className="forum-heading"><div><p className="forum-topic-meta">{copy.categories[topic.category]} · {topic.language.toUpperCase()}{topic.closedAt && ` · ${copy.closed}`}{topic.hiddenAt && ` · ${copy.hidden}`}</p><h1>{topic.title}</h1></div></header>
    <div className="forum-topic-tools">
      <ForumForm action={followForumAction.bind(null, id)}><input type="hidden" name="following" value={String(!following)} /><button type="submit" className="secondary">{following ? copy.unfollow : copy.follow}</button></ForumForm>
      {following ? <small className="muted">{copy.followingHint}</small> : member?.following === false && <small className="muted">{copy.mutedHint}</small>}
      {admin && <details className="forum-moderation"><summary>{copy.moderation}</summary><div className="forum-inline-actions">
        <ForumForm action={moderateForumAction.bind(null, id)}><input type="hidden" name="operation" value={topic.closedAt ? "reopen" : "close"} /><button className="secondary">{topic.closedAt ? copy.reopen : copy.close}</button></ForumForm>
        <ForumForm action={moderateForumAction.bind(null, id)}><input type="hidden" name="operation" value={topic.hiddenAt ? "restore-topic" : "hide-topic"} /><button className="secondary">{topic.hiddenAt ? copy.restoreTopic : copy.hideTopic}</button></ForumForm>
      </div></details>}
    </div>
    <div className="forum-posts">
      {posts.map(post => <article className="forum-post" key={post.id} id={`post-${post.number}`}>
        <header className="forum-post-header"><div>{post.author ? <UserName user={post.author} /> : copy.deletedUser}<time dateTime={post.createdAt.toISOString()}>{post.createdAt.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" })}</time>{post.editedAt && <span>{copy.edited}</span>}</div>
          <Link aria-label={`${copy.permalink} ${post.number}`} href={forumPath(id, post.number) as never}>#{post.number}</Link></header>
        {post.parent && !post.parent.hiddenAt && !post.hiddenAt && <Link className="forum-reply-context" href={forumPath(id, post.parent.number) as never}>{copy.replyTo} #{post.parent.number}</Link>}
        {post.hiddenAt && <p className="quality-banner">{copy.hiddenMessage}</p>}
        {(!post.hiddenAt || admin) && <MarkdownBlock html={post.bodyHtml} />}
        <footer className="forum-post-actions">
          {!post.hiddenAt && <>
            {!topic.closedAt && !topic.hiddenAt && <Link href={`/forum/${id}?page=${page}&replyTo=${post.id}#reply` as never}>{copy.reply}</Link>}
            <ForumForm action={likeForumAction.bind(null, id, post.id)}><input type="hidden" name="liked" value={String(post.likes.length === 0)} /><button className="forum-text-button" aria-pressed={post.likes.length > 0}>{post.likes.length ? copy.unlike : copy.like} · {post._count.likes}</button></ForumForm>
            {canEditForumPost(user, post) && (!topic.closedAt || admin) && <Link href={`/forum/${id}/posts/${post.id}/edit` as never}>{copy.edit}</Link>}
            <details><summary>{copy.report}</summary><ForumForm action={reportForumAction.bind(null, id, post.id)} success={copy.reported} className="forum-report-form"><label>{copy.reason}<textarea name="reason" required maxLength={2000} rows={3} /></label><button>{copy.sendReport}</button></ForumForm></details>
          </>}
          {canEditForumPost(user, post) && (!post.hiddenAt || admin) && <Link href={`/forum/${id}/posts/${post.id}/history` as never}>{copy.history}</Link>}
          {admin && post.number > 1 && <ForumForm action={moderateForumAction.bind(null, id)}><input type="hidden" name="operation" value={post.hiddenAt ? "restore-post" : "hide-post"} /><input type="hidden" name="postId" value={post.id} /><button className="forum-text-button">{post.hiddenAt ? copy.restore : copy.hide}</button></ForumForm>}
        </footer>
        <span data-forum-read={post.number} className="forum-read-sentinel" aria-hidden="true" />
      </article>)}
    </div>
    <ForumReadMarker topicId={id} lastRead={member?.lastReadNumber ?? 0} page={page} />
    <nav className="forum-pagination" aria-label={copy.page}>{page > 1 && <Link href={`/forum/${id}?page=${page - 1}` as never}>{copy.previous}</Link>}<span>{copy.page} {page}/{pages}</span>{page < pages && <Link href={`/forum/${id}?page=${page + 1}` as never}>{copy.next}</Link>}</nav>
    <section id="reply" className="forum-reply-form">
      {topic.closedAt || topic.hiddenAt ? <p className="quality-banner">{copy.closedHint}</p> : <>
        {replyTarget && <p>{copy.replyTo} <Link href={forumPath(id, replyTarget.number) as never}>#{replyTarget.number}</Link> · <Link href={`/forum/${id}?page=${page}#reply` as never}>{copy.cancelReply}</Link></p>}
        <ForumComposer key={`${topic.lastPostNumber}:${replyTarget?.id ?? 0}`} action={replyForumAction.bind(null, id)} locale={locale} userId={user.id}
          draftId={`reply:${id}:${replyTarget?.id ?? 0}`} parentId={replyTarget?.id} expanded={Boolean(replyTarget)} submitLabel={copy.reply} />
      </>}
    </section>
  </>;
}
