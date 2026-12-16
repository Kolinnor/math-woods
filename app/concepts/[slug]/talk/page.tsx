import { notFound, redirect } from "next/navigation";
import { DiscussionThread, discussionAuthor } from "@/components/DiscussionThread";
import { createConceptTalkPostAction, deleteConceptTalkPostAction, updateConceptTalkPostAction } from "@/lib/actions/concept-community-actions";
import { getCurrentUser } from "@/lib/auth";
import { redirectHistoricalContentSlug } from "@/lib/content-slug-redirect";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { canEditConceptTalkPost } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function ConceptTalkPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await redirectHistoricalContentSlug("concept", slug);
  const [locale, user, concept] = await Promise.all([
    getInterfaceLocale(), getCurrentUser(),
    prisma.concept.findUnique({
      where: { slug },
      select: {
        id: true, slug: true, title: true,
        talkPosts: {
          where: { deletedAt: null },
          include: { author: { select: discussionAuthor } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }]
        }
      }
    })
  ]);
  if (!concept) {
    const merged = await prisma.conceptRedirect.findUnique({
      where: { sourceSlug: slug },
      include: { targetConcept: true }
    });
    if (merged) redirect(`/concepts/${merged.targetConcept.slug}/talk`);
    notFound();
  }

  return (
    <DiscussionThread target={{ kind: "concept", id: concept.id }} title={concept.title} back={`/concepts/${concept.slug}`}
      posts={concept.talkPosts} locale={locale} user={user} isAuthor={false}
      publish={createConceptTalkPostAction.bind(null, concept.id, concept.slug)} canEdit={canEditConceptTalkPost}
      editActions={id => ({
        update: updateConceptTalkPostAction.bind(null, id, concept.slug),
        remove: deleteConceptTalkPostAction.bind(null, id, concept.slug)
      })} />
  );
}
