import Link from "next/link";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserName } from "@/components/UserName";
import { addArticleComment, deleteArticleComment } from "@/lib/actions/article-actions";
import { articleDate, articlePerson, publicArticle } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import { canUseModerationTools, isVerifiedContributor } from "@/lib/permissions";

export async function ArticleDiscussion({ id, revision, fr, before, href }: {
  id: number; revision: number; fr: boolean; before?: string; href: string;
}) {
  const cursor = Number(before);
  const user = await requireArticleAccess();
  const comments = await prisma.explorationComment.findMany({
    where: { articleId: id, article: publicArticle, ...(Number.isSafeInteger(cursor) && cursor > 0 && { id: { lt: cursor } }) },
    orderBy: { id: "desc" }, take: 31, include: { author: { select: articlePerson } }
  });
  return <section id="discussion" className="essay-discussion">
    <h2>Discussion</h2>
    {user && isVerifiedContributor(user) && <form action={addArticleComment.bind(null, id, revision)}>
      <textarea name="comment" rows={3} required maxLength={CONTENT_LIMITS.discussionPost}
        aria-label={fr ? "Commentaire" : "Comment"} placeholder={fr ? "Écrire un commentaire…" : "Write a comment…"} />
      <div className="essay-meta">
        <label><input type="checkbox" name="correction" /> {fr ? "Proposer une correction" : "Suggest a correction"}</label>
        <button type="submit">{fr ? "Envoyer" : "Send"}</button>
      </div>
    </form>}
    {!comments.length && !user && <p className="muted">{fr ? "Aucun commentaire pour le moment." : "No comments yet."}</p>}
    {before && <Link href={(href + "#discussion") as never}>{fr ? "Derniers commentaires" : "Latest comments"}</Link>}
    {comments.slice(0, 30).map(comment => <article key={comment.id} id={"comment-" + comment.id}>
      <div className="essay-meta">
        <Link href={`/profile/${comment.author.profileSlug}`}><UserName user={comment.author} /></Link>
        {comment.correction && <strong>{fr ? "Correction proposée" : "Suggested correction"}</strong>}
        {articleDate(comment.createdAt, fr)} · v{comment.revision}
        {user && (user.id === comment.authorId || canUseModerationTools(user)) &&
          <form action={deleteArticleComment.bind(null, comment.id)}><button className="secondary">{fr ? "Supprimer" : "Delete"}</button></form>}
      </div>
      <MarkdownBlock html={comment.bodyHtml} />
    </article>)}
    {comments.length > 30 && <Link href={`${href}&before=${comments[29].id}#discussion` as never}>{fr ? "Commentaires précédents" : "Older comments"}</Link>}
  </section>;
}
