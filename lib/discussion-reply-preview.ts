import { displayNameForUser } from "./user-display.ts";

export type DiscussionReplyPreview = { id: number; authorName: string; excerpt: string };

export function discussionReplyPreview(post: {
  id: number;
  author: { username: string; displayName?: string | null };
  bodyMarkdown: string;
  type?: string;
}, locale: "fr" | "en"): DiscussionReplyPreview {
  // Never leak an unrevealed hint through a quote or a reply button's props.
  const text = post.type === "HINT"
    ? (locale === "fr" ? "Indication masquée — ouvrir le message pour la consulter." : "Hidden hint — open the message to view it.")
    : post.bodyMarkdown
      .replace(/```[\s\S]*?```/g, "…")
      .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, "…")
      .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
      .replace(/\s+/g, " ").trim();
  const excerpt = !text || text === "…" ? (locale === "fr" ? "Voir le message" : "View message") : text;
  return {
    id: post.id,
    authorName: displayNameForUser(post.author),
    excerpt: excerpt.length > 120 ? `${excerpt.slice(0, 119)}…` : excerpt
  };
}
