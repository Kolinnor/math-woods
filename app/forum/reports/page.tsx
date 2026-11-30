import Link from "next/link";
import { notFound } from "next/navigation";
import { ForumForm } from "@/components/forum/ForumForm";
import { moderateForumAction } from "@/lib/actions/forum-actions";
import { prisma } from "@/lib/db";
import { requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { canModerateForum, forumPage, forumPath } from "@/lib/forum-policy";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function ForumReports({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireForumUser();
  if (!canModerateForum(user)) notFound();
  const copy = forumCopy[await getInterfaceLocale()];
  const page = forumPage((await searchParams).page);
  const reports = await prisma.forumReport.findMany({ where: { resolvedAt: null }, orderBy: { id: "asc" }, skip: (page - 1) * 25, take: 26,
    include: { post: { select: { topicId: true, number: true, topic: { select: { title: true } } } }, user: { select: { username: true } } } });
  return <><header className="forum-heading"><h1>{copy.reports}</h1></header>{!reports.length && <p>{copy.noReports}</p>}
    {reports.slice(0, 25).map(report => <article className="forum-post" key={report.id}>
      <h2><Link href={forumPath(report.post.topicId, report.post.number) as never}>{report.post.topic.title} · #{report.post.number}</Link></h2>
      <p className="muted">{report.user.username}</p><p>{report.reason}</p>
      <ForumForm action={moderateForumAction.bind(null, report.post.topicId)}><input type="hidden" name="operation" value="resolve" /><input type="hidden" name="reportId" value={report.id} /><button>{copy.resolve}</button></ForumForm>
    </article>)}
    <nav className="forum-pagination">{page > 1 && <Link href={`?page=${page - 1}` as never}>{copy.previous}</Link>}{reports.length > 25 && <Link href={`?page=${page + 1}` as never}>{copy.next}</Link>}</nav>
  </>;
}
