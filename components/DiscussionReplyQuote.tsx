import type { DiscussionReplyPreview } from "@/lib/discussion-reply-preview";

export function DiscussionReplyQuote({ reply, anchorPrefix, locale }: {
  reply: DiscussionReplyPreview | null;
  anchorPrefix: "post" | "comment";
  locale: "fr" | "en";
}) {
  if (!reply) return <div className="discussion-reply-quote muted">{locale === "fr" ? "Commentaire d’origine supprimé." : "Original comment deleted."}</div>;
  return <a className="discussion-reply-quote" href={`#${anchorPrefix}-${reply.id}`}>
    <strong><span aria-hidden="true">↳ </span><span className="sr-only">{locale === "fr" ? "En réponse à " : "In reply to "}</span>{reply.authorName}</strong>
    <span className="discussion-quote-text">{reply.excerpt}</span>
  </a>;
}
