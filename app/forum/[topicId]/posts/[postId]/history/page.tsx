import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { canEditForumPost, canModerateForum, forumId, forumPage, forumPath } from "@/lib/forum-policy";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function ForumHistory({ params, searchParams }: { params: Promise<{ topicId: string; postId: string }>; searchParams: Promise<{ page?: string }> }) {
  const user = await requireForumUser();
  const raw = await params;
  const topicId = forumId(raw.topicId), postId = forumId(raw.postId);
  if (!topicId || !postId) notFound();
  const post = await prisma.forumPost.findFirst({ where: { id: postId, topicId }, include: { topic: true } });
  if (!post || !canEditForumPost(user, post) || ((post.hiddenAt || post.topic.hiddenAt) && !canModerateForum(user))) notFound();
  const locale = await getInterfaceLocale();
  const copy = forumCopy[locale];
  const page = forumPage((await searchParams).page);
  const revisions = await prisma.forumRevision.findMany({ where: { postId }, orderBy: { id: "desc" }, skip: (page - 1) * 25, take: 26, include: { actor: { select: { username: true } } } });
  const actions: Record<string, string> = { edit: copy.edited, close: copy.close, reopen: copy.reopen, "hide-post": copy.hide, "restore-post": copy.restore, "hide-topic": copy.hideTopic, "restore-topic": copy.restoreTopic, resolve: copy.resolve };
  return <><header className="forum-heading"><h1>{copy.history}</h1><Link href={forumPath(topicId, post.number) as never}>{copy.back}</Link></header>
    <p className="muted">{copy.historyPrivate}</p>
    {!revisions.length && <p>{copy.historyEmpty}</p>}
    {revisions.slice(0, 25).map(revision => {
      const previous = revision.previous as Record<string, unknown>;
      return <article className="forum-post" key={revision.id}>
        <p>{revision.createdAt.toLocaleString(locale)} · {actions[revision.action] ?? copy.edited} · {revision.actor?.username ?? copy.deletedUser}</p>
        {typeof previous.title === "string" && <p>{copy.title} : {previous.title}</p>}
        {typeof previous.bodyMarkdown === "string" && <details><summary>{locale === "fr" ? "Texte de la version précédente" : "Previous version text"}</summary><pre className="forum-history-text">{previous.bodyMarkdown}</pre></details>}
      </article>;
    })}
    <nav className="forum-pagination">{page > 1 && <Link href={`?page=${page - 1}` as never}>{copy.previous}</Link>}{revisions.length > 25 && <Link href={`?page=${page + 1}` as never}>{copy.next}</Link>}</nav>
  </>;
}
