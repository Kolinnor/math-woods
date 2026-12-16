import { notFound } from "next/navigation";
import { DiscussionThread, discussionAuthor } from "@/components/DiscussionThread";
import { createDiscussionPostAction, deleteDiscussionPostAction, updateDiscussionPostAction } from "@/lib/actions/problem-actions";
import { getCurrentUser } from "@/lib/auth";
import { redirectHistoricalContentSlug } from "@/lib/content-slug-redirect";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { canEditDiscussionPost, canViewArchivedProblem } from "@/lib/permissions";
import { canViewProblem } from "@/lib/problem-visibility";

export const dynamic = "force-dynamic";

export default async function ProblemDiscussionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await redirectHistoricalContentSlug("problem", slug);
  const [locale, user, problem] = await Promise.all([
    getInterfaceLocale(), getCurrentUser(),
    prisma.problem.findUnique({
      where: { slug },
      select: {
        id: true, slug: true, title: true, authorId: true, status: true, qualityStatus: true,
        thread: {
          select: {
            posts: {
              where: { deletedAt: null },
              include: { author: { select: discussionAuthor } },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }]
            }
          }
        }
      }
    })
  ]);
  if (!problem || !canViewProblem(user, problem)) notFound();
  if (problem.status === "ARCHIVED" && !canViewArchivedProblem(user, problem)) notFound();

  return (
    <DiscussionThread target={{ kind: "problem", id: problem.id }} title={problem.title} back={`/problems/${problem.slug}`}
      posts={problem.thread?.posts ?? []} locale={locale} user={user} isAuthor={user?.id === problem.authorId}
      publish={createDiscussionPostAction.bind(null, problem.id, true)} canEdit={canEditDiscussionPost}
      editActions={id => ({
        update: updateDiscussionPostAction.bind(null, id, problem.slug, true),
        remove: deleteDiscussionPostAction.bind(null, id, problem.slug, true)
      })} />
  );
}
