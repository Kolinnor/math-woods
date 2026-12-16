import type { ReactNode } from "react";
import { ArrowLeft, MessageCircle } from "lucide-react";
import Link from "next/link";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { DiscussionComposer } from "@/components/DiscussionComposer";
import { DiscussionFollowControl } from "@/components/DiscussionFollowControl";
import { DiscussionMessage } from "@/components/DiscussionMessage";
import { DiscussionReplyQuote } from "@/components/DiscussionReplyQuote";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { HiddenHint } from "@/components/HiddenHint";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { SignInLink } from "@/components/SignInLink";
import { UserName } from "@/components/UserName";
import { prisma } from "@/lib/db";
import type { DiscussionTarget } from "@/lib/discussion-follow-policy";
import { messageTypes, type DiscussionLocale, type EditMessage, type PublishMessage } from "@/lib/discussion-messages";
import { discussionReplyPreview } from "@/lib/discussion-reply-preview";
import { dictionaryForLocale } from "@/lib/i18n/server";
import { contentLanguageLabel } from "@/lib/languages";
import { isVerifiedContributor, type PermissionUser } from "@/lib/permissions";
import { getRequestTimeZone } from "@/lib/server-time-zone";

export const discussionAuthor = {
  username: true, profileSlug: true, displayName: true, avatarUrl: true, avatarBackground: true
} as const;

type Post = {
  id: number;
  authorId: number;
  author: { username: string; profileSlug: string; displayName: string | null };
  bodyMarkdown: string;
  bodyHtml: string;
  createdAt: Date;
  editedAt: Date | null;
  parentId: number | null;
  language?: string;
  type?: string;
};

type Props = {
  target: DiscussionTarget;
  posts: Post[];
  locale: DiscussionLocale;
  title: string;
  back: string;
  user: PermissionUser | null;
  isAuthor: boolean;
  publish?: PublishMessage;
  canEdit: (user: PermissionUser, post: Post) => boolean;
  editActions: (id: number) => Pick<EditMessage, "update" | "remove">;
  children?: ReactNode;
  after?: ReactNode;
};

async function messageVotes(target: DiscussionTarget, posts: Post[], userId?: number) {
  const where = { targetType: messageTypes[target.kind], targetId: { in: posts.map(post => post.id) } };
  const [counts, mine] = userId && posts.length ? await Promise.all([
    prisma.vote.groupBy({ by: ["targetId"], where, _count: { targetId: true } }),
    prisma.vote.findMany({ where: { ...where, userId }, select: { targetId: true } })
  ]) : [[], []];
  const totals = new Map(counts.map(row => [row.targetId, row._count.targetId]));
  const voted = new Set(mine.map(row => row.targetId));
  return (id: number) => ({ count: totals.get(id) ?? 0, active: voted.has(id) });
}

export async function DiscussionThread({
  target, posts, locale, title, back, user, isAuthor, publish, canEdit, editActions, children, after
}: Props) {
  const t = dictionaryForLocale(locale);
  const fr = locale === "fr";
  const concept = target.kind === "concept";
  const solution = target.kind === "proof";
  const anchorPrefix = solution ? "comment" : "post";
  const draftKey = `${concept ? "concept-talk" : solution ? "solution-discussion" : "problem-discussion"}:${target.id}`;
  const contributor = user && isVerifiedContributor(user) ? user : null;
  const [vote, timeZone] = await Promise.all([messageVotes(target, posts, contributor?.id), getRequestTimeZone()]);
  const dates = new Intl.DateTimeFormat(fr ? "fr-FR" : "en-US", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: timeZone ?? undefined
  });
  const shortDate = (date: Date) => fr ? dates.format(date).replace(", ", " ") : dates.format(date);
  const fullDates = new Intl.DateTimeFormat(fr ? "fr-FR" : "en-US", {
    dateStyle: "long", timeStyle: "short", timeZone: timeZone ?? undefined
  });
  const previews = new Map(posts.map(post => [post.id, discussionReplyPreview(post, locale)]));
  const count = posts.length;
  const messages = `${count} ${fr ? (count > 1 ? "messages" : "message") : (count === 1 ? "message" : "messages")}`;

  return (
    <ForestPageLayout
      className={`discussion-page discussion-page-${concept ? "concept" : "problem"}${solution ? " solution-discussion-page" : ""}`}
      title={<AsyncMarkdownInline markdown={title} />}
      heroImage={concept ? "/art/birch-grove.jpg" : "/art/hero-rye.jpg"}
      heroAlt={concept ? "Ivan Shishkin, Birch Grove" : "Ivan Shishkin, Rye (1878)"}
      description={`Discussion · ${messages}`}
      titleBelowHero workspaceClassName="discussion-page-workspace"
      actions={<>
        <Link href={back as never} className="discussion-back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          {concept ? (fr ? "Retour au concept" : "Back to concept") : (fr ? "Retour au problème" : "Back to problem")}
        </Link>
        {user && <DiscussionFollowControl target={target} userId={user.id} isAuthor={isAuthor} locale={locale} />}
      </>}
    >
      {children}
      {!user && <p className="discussion-sign-in">
        <SignInLink>{t.nav.signIn}</SignInLink> {fr ? "pour participer à la discussion." : "to join the discussion."}
      </p>}
      {user && !contributor && <p className="discussion-sign-in">
        <Link href="/settings?verify=required">{fr ? "Vérifiez votre adresse e-mail" : "Verify your email"}</Link>{" "}
        {fr ? "pour participer à la discussion." : "to join the discussion."}
      </p>}
      <section id="discussion-messages" className="discussion-thread" tabIndex={-1} aria-label={t.problemDetail.discussions}>
        {posts.map(post => (
          <DiscussionMessage key={post.id} message={previews.get(post.id)!} target={target} locale={locale}
            hint={post.type === "HINT"} draftKey={draftKey} vote={vote(post.id)}
            publish={contributor ? publish : undefined}
            edit={contributor && canEdit(contributor, post) ? { ...editActions(post.id), markdown: post.bodyMarkdown } : undefined}
            author={<>
              <Link href={`/profile/${post.author.profileSlug}`}><UserName user={post.author} /></Link>
              <time dateTime={post.createdAt.toISOString()} title={fullDates.format(post.createdAt)}>{shortDate(post.createdAt)}</time>
              {post.editedAt && <span className="discussion-edited" title={fullDates.format(post.editedAt)}>· {fr ? "modifié" : "edited"}</span>}
              {post.language && <span className="content-language-badge" title={contentLanguageLabel(post.language)}>{post.language.toUpperCase()}</span>}
            </>}>
            {post.parentId && <DiscussionReplyQuote reply={previews.get(post.parentId) ?? null} anchorPrefix={anchorPrefix} locale={locale} />}
            {post.type === "HINT"
              ? <HiddenHint postId={post.id} labels={{
                hint: fr ? "Afficher l’indication" : "Show hint",
                question: t.problemDetail.showHintQuestion, guidance: t.problemDetail.hiddenHintGuidance,
                loading: t.problemDetail.loadingHint, show: t.problemDetail.showHint,
                keepThinking: t.problemDetail.keepThinking, unavailable: t.problemDetail.hintUnavailable,
                loadError: t.problemDetail.hintLoadError
              }} />
              : <MarkdownBlock html={post.bodyHtml} />}
          </DiscussionMessage>
        ))}
        {!count && <p className="discussion-empty-state">
          <MessageCircle size={19} aria-hidden="true" />{fr ? "Aucun message pour l’instant." : "No messages yet."}
        </p>}
      </section>
      {contributor && publish && <DiscussionComposer action={publish} locale={locale} anchorPrefix={anchorPrefix} draftKey={`${draftKey}:reply`} />}
      {after}
    </ForestPageLayout>
  );
}
