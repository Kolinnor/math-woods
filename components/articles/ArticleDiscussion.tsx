import Link from "next/link";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserName } from "@/components/UserName";
import { HikeComment, HikeComments, HikeStepField } from "./HikeDiscussion";
import { HIKE_START } from "@/lib/hike";
import { addArticleComment, deleteArticleComment } from "@/lib/actions/article-actions";
import { articleDate, articlePerson, publicArticle } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import { canUseModerationTools, isVerifiedContributor } from "@/lib/permissions";

export async function ArticleDiscussion({ id, revision, fr, before, href, steps, general = false }: {
  id: number; revision: number; fr: boolean; before?: string; href: string;
  // On a hike, each step has its own discussion.
  steps?: { id: string; title: string }[];
  // In the list of explorations: only what is said about the exploration as a whole.
  general?: boolean;
}) {
  const cursor = Number(before);
  const user = await requireArticleAccess();
  const size = steps ? 200 : 30;
  const comments = await prisma.explorationComment.findMany({
    where: { articleId: id, article: publicArticle, ...(general && { stepId: null }), ...(Number.isSafeInteger(cursor) && cursor > 0 && { id: { lt: cursor } }) },
    orderBy: { id: "desc" }, take: size + 1, include: { author: { select: articlePerson } }
  });
  const aboutSteps = general ? await prisma.explorationComment.count({ where: { articleId: id, article: publicArticle, stepId: { not: null } } }) : 0;
  const shown = comments.slice(0, size);
  const stepName = (stepId: string | null) => {
    if (stepId === HIKE_START) return <span>{fr ? "Départ" : "Start"}</span>;
    if (stepId === null) return <span>{fr ? "Toute la randonnée" : "The whole hike"}</span>;
    const i = steps!.findIndex(step => step.id === stepId);
    return i >= 0 && <span>{fr ? "Étape" : "Step"} {i + 1} · <AsyncMarkdownInline markdown={steps![i].title} /></span>;
  };
  const content = (comment: (typeof comments)[number]) => <>
      <div className="essay-meta">
        <Link href={`/profile/${comment.author.profileSlug}`}><UserName user={comment.author} /></Link>
        {comment.correction && <strong>{fr ? "Correction proposée" : "Suggested correction"}</strong>}
        {steps && stepName(comment.stepId)}
        {articleDate(comment.createdAt, fr)} · v{comment.revision}
        {user && (user.id === comment.authorId || canUseModerationTools(user)) &&
          <form action={deleteArticleComment.bind(null, comment.id)}><button className="secondary">{fr ? "Supprimer" : "Delete"}</button></form>}
      </div>
      <MarkdownBlock html={comment.bodyHtml} />
  </>;
  return <section id={general ? undefined : "discussion"} className="essay-discussion">
    {!general && <h2>Discussion</h2>}
    {user && isVerifiedContributor(user) && <form action={addArticleComment.bind(null, id, revision)}>
      {steps && <HikeStepField />}
      <textarea name="comment" rows={3} required maxLength={CONTENT_LIMITS.discussionPost}
        aria-label={fr ? "Commentaire" : "Comment"} placeholder={fr ? "Écrire un commentaire…" : "Write a comment…"} />
      <div className="essay-meta">
        <label><input type="checkbox" name="correction" /> {fr ? "Proposer une correction" : "Suggest a correction"}</label>
        <button type="submit">{fr ? "Envoyer" : "Send"}</button>
      </div>
    </form>}
    {!steps && !comments.length && (general || !user) && <p className="muted">{fr ? "Aucun commentaire pour le moment." : "No comments yet."}</p>}
    {before && <Link href={(href + "#discussion") as never}>{fr ? "Derniers commentaires" : "Latest comments"}</Link>}
    {steps ? <HikeComments steps={shown.map(comment => comment.stepId)} fr={fr}>
      {shown.map(comment => <HikeComment key={comment.id} id={"comment-" + comment.id} step={comment.stepId}>{content(comment)}</HikeComment>)}
    </HikeComments> : shown.map(comment => <article key={comment.id} id={"comment-" + comment.id}>{content(comment)}</article>)}
    {comments.length > size && <Link href={`${href}&before=${comments[size - 1].id}#discussion` as never}>{fr ? "Commentaires précédents" : "Older comments"}</Link>}
    {aboutSteps > 0 && <p><Link href={(href + "#discussion") as never}>{fr ? `Commentaires sur les étapes (${aboutSteps})` : `Comments on the steps (${aboutSteps})`}</Link></p>}
  </section>;
}
