import { notFound } from "next/navigation";
import { ForumComposer } from "@/components/forum/ForumComposer";
import { editForumPostAction } from "@/lib/actions/forum-actions";
import { prisma } from "@/lib/db";
import { requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { canEditForumPost, canModerateForum, forumId } from "@/lib/forum-policy";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function EditForumPost({ params }: { params: Promise<{ topicId: string; postId: string }> }) {
  const user = await requireForumUser();
  const raw = await params;
  const topicId = forumId(raw.topicId), postId = forumId(raw.postId);
  if (!topicId || !postId) notFound();
  const post = await prisma.forumPost.findFirst({ where: { id: postId, topicId, hiddenAt: null }, include: { topic: true } });
  if (!post || !canEditForumPost(user, post) || ((post.topic.hiddenAt || post.topic.closedAt) && !canModerateForum(user))) notFound();
  const locale = await getInterfaceLocale();
  return <><header className="forum-heading"><h1>{forumCopy[locale].editPost}</h1></header>
    <ForumComposer action={editForumPostAction.bind(null, topicId, postId)} locale={locale} userId={user.id} draftId={`edit:${postId}`} version={post.version} topicFields={post.number === 1}
      initial={{ bodyMarkdown: post.bodyMarkdown, title: post.topic.title, category: post.topic.category, language: post.topic.language }} submitLabel={forumCopy[locale].save} />
  </>;
}
