import { redirectHistoricalContentSlug } from "@/lib/content-slug-redirect";
import { ProblemVerificationMode, ReportStatus, TargetType } from "@prisma/client";
import { ArrowLeft, Flag, MessageCircle, MessageSquarePlus, Pencil, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { DiscussionFollowControl } from "@/components/DiscussionFollowControl";
import { DiscussionReplyForm } from "@/components/DiscussionReplyForm";
import { DiscussionReplyQuote } from "@/components/DiscussionReplyQuote";
import { discussionReplyPreview } from "@/lib/discussion-reply-preview";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { LazyMarkdownEditor } from "@/components/markdown/LazyMarkdownEditor";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { SignInLink } from "@/components/SignInLink";
import { UserName } from "@/components/UserName";
import { ConfirmSubmitButton } from "@/app/settings/ConfirmSubmitButton";
import { reportProofAction } from "@/lib/actions/moderation-actions";
import {
  createProofCommentAction,
  deleteProofCommentAction,
  updateProofCommentAction
} from "@/lib/actions/proof-actions";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import {
  canEditProblem,
  canEditProofComment,
  canViewArchivedProblem,
  isVerifiedContributor
} from "@/lib/permissions";
import { canViewProblemSolutions } from "@/lib/problem-solution-visibility";
import { canViewProblem } from "@/lib/problem-visibility";
import { getRequestTimeZone } from "@/lib/server-time-zone";
import { renderMarkdownCollectionForContentLanguage } from "@/lib/translated-markdown";
import { LanguageField } from "@/components/LanguageField";
import { contentLanguageLabel } from "@/lib/languages";

export const dynamic = "force-dynamic";

const discussionCopy = {
  en: {
    add: "Add to the discussion",
    back: "Back to problem",
    by: "by",
    confirmDelete: "Delete this message? This cannot be undone.",
    delete: "Delete",
    edit: "Edit",
    edited: "Edited",
    join: "to join the discussion.",
    messages: (count: number) => `${count} ${count === 1 ? "message" : "messages"}`,
    noMessages: "No messages yet.",
    post: "Post",
    save: "Save",
    solution: "Solution",
    verify: "Verify your email to join the discussion.",
    language: "Language"
  },
  fr: {
    add: "Ajouter à la discussion",
    back: "Retour au problème",
    by: "par",
    confirmDelete: "Supprimer ce message ? Cette action est irréversible.",
    delete: "Supprimer",
    edit: "Modifier",
    edited: "Modifié",
    join: "pour participer à la discussion.",
    messages: (count: number) => `${count} message${count === 1 ? "" : "s"}`,
    noMessages: "Aucun message pour l'instant.",
    post: "Publier",
    save: "Enregistrer",
    solution: "Solution",
    verify: "Vérifiez votre adresse e-mail pour participer à la discussion.",
    language: "Langue"
  }
} as const;

export default async function SolutionDiscussionPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string; proofId: string }>;
  searchParams?: Promise<{ report?: string; history?: string }>;
}) {
  const { slug, proofId: proofIdParam } = await params;
  await redirectHistoricalContentSlug("problem", slug);
  const query = searchParams ? await searchParams : {};
  const proofId = Number(proofIdParam);
  if (!Number.isInteger(proofId) || proofId <= 0) notFound();

  const [t, interfaceLocale, user, timeZone] = await Promise.all([
    getTranslations(),
    getInterfaceLocale(),
    getCurrentUser(),
    getRequestTimeZone()
  ]);
  const copy = discussionCopy[interfaceLocale];
  const proof = await prisma.problemProof.findFirst({
    where: { id: proofId, problem: { slug } },
    include: {
      author: true,
      translatedBy: true,
      comments: {
        where: { deletedAt: null },
        include: { author: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }]
      },
      problem: {
        include: { author: true }
      }
    }
  });

  if (!proof) notFound();
  const problem = proof.problem;
  if (problem.status === "ARCHIVED" && !canViewArchivedProblem(user, problem)) notFound();
  if (!canViewProblem(user, problem)) notFound();

  const [solvedAttempt, ownOpenReport, renderedSolution] = await Promise.all([
    user
      ? prisma.problemAttempt.findFirst({
          where: {
            userId: user.id,
            status: "SOLVED",
            problem: { translationGroupId: problem.translationGroupId }
          },
          select: { id: true }
        })
      : null,
    user
      ? prisma.report.findFirst({
          where: {
            reporterId: user.id,
            targetType: TargetType.PROOF,
            targetId: proof.id,
            status: ReportStatus.OPEN
          },
          select: { category: true, reason: true }
        })
      : null,
    renderMarkdownCollectionForContentLanguage([proof.bodyMarkdown], proof.language)
  ]);

  const canEditCurrentProblem = Boolean(user && canEditProblem(user, problem));
  const canViewSolution = canViewProblemSolutions({
    requiresVerification: problem.verificationMode !== ProblemVerificationMode.NONE,
    hasSolvedAttempt: Boolean(solvedAttempt),
    canEditProblem: canEditCurrentProblem
  });
  if (!canViewSolution) notFound();

  // Summaries may reveal the solution: keep them behind the same visibility guard.
  const edits = await prisma.pageRevision.findMany({
    where: { pageType: "PROOF", pageId: proof.id },
    select: { id: true, createdAt: true, editSummary: true, editedBy: {
      select: { username: true, displayName: true }
    } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50
  });

  const isOwnProof = user?.id === proof.authorId || user?.id === proof.translatedById;
  const canContribute = Boolean(user && isVerifiedContributor(user));
  const replyPreviews = new Map(proof.comments.map((comment) => [comment.id, discussionReplyPreview(comment, interfaceLocale)]));
  const canReport = Boolean(canContribute && !isOwnProof);
  const ownCommentResetSignal = user
    ? proof.comments.filter((comment) => comment.authorId === user.id).at(-1)?.id ?? 0
    : 0;
  const dateFormatter = new Intl.DateTimeFormat(interfaceLocale === "fr" ? "fr-FR" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timeZone ?? undefined
  });

  return (
    <ForestPageLayout
      className="discussion-page discussion-page-problem solution-discussion-page"
      title={<AsyncMarkdownInline markdown={problem.title} />}
      eyebrow={t.problemDetail.discussions}
      heroImage="/art/hero-rye.jpg"
      heroAlt="Ivan Shishkin, Rye (1878)"
      description={copy.messages(proof.comments.length)}
      titleBelowHero
      workspaceClassName="discussion-page-workspace"
      actions={
        <Link href={`/problems/${problem.slug}#solution-${proof.id}`} className="button secondary discussion-back-link">
          <ArrowLeft size={17} aria-hidden="true" />
          {copy.back}
        </Link>
      }
    >
      <article className="discussion-solution" aria-labelledby="solution-discussion-heading">
        <header className="discussion-solution-header">
          <h2 id="solution-discussion-heading">{copy.solution}</h2>
          <p className="meta">
            {t.problemDetail.solutionBy}{" "}
            <Link href={`/profile/${proof.author.profileSlug}`}>
              <UserName user={proof.author} />
            </Link>
            {proof.translatedBy && (
              <>
                {" · "}{t.translations.translatedBy}{" "}
                <Link href={`/profile/${proof.translatedBy.profileSlug}`}>
                  <UserName user={proof.translatedBy} />
                </Link>
              </>
            )}
            {" · "}<span className="content-language-badge" title={contentLanguageLabel(proof.language)}>{proof.language.toUpperCase()}</span>
          </p>
        </header>
        <div className="discussion-solution-body">
          <MarkdownBlock html={renderedSolution[0] ?? proof.bodyHtml} />
        </div>
      </article>

      {edits.length > 0 && <details open={query.history === "1"} id="solution-edit-history" className="panel my-4 p-4">
        <summary className="cursor-pointer text-sm">{interfaceLocale === "fr" ? "Modifications de la solution" : "Solution edit history"}</summary>
        <p className="muted mt-2 text-xs">{interfaceLocale === "fr" ? "Les 50 dernières modifications enregistrées." : "The latest 50 recorded edits."}</p>
        <ol className="mt-3 grid gap-3 text-sm">
          {edits.map((edit) => <li key={edit.id}>
            <p className="muted"><time dateTime={edit.createdAt.toISOString()}>{dateFormatter.format(edit.createdAt)}</time>
              {edit.editedBy && <>{" · "}<UserName user={edit.editedBy} /></>}
            </p>
            <p className="whitespace-pre-wrap break-words">{edit.editSummary || (interfaceLocale === "fr" ? "Modification sans résumé." : "Edit without a summary.")}</p>
          </li>)}
        </ol>
      </details>}

      {!user && (
        <p className="discussion-sign-in">
          <SignInLink>{t.nav.signIn}</SignInLink> {copy.join}
        </p>
      )}
      {user && !canContribute && <p className="discussion-sign-in">{copy.verify}</p>}

      {user && <DiscussionFollowControl target={{ kind: "proof", id: proof.id }} userId={user.id} isAuthor={isOwnProof} locale={interfaceLocale} />}

      <section className="discussion-thread solution-comment-thread" aria-label={t.problemDetail.discussions}>
        {proof.comments.map((comment) => {
          const canManageComment = Boolean(user && canEditProofComment(user, comment));

          return (
            <article id={`comment-${comment.id}`} key={comment.id} className="discussion-post">
              <header className="discussion-post-header">
                <div className="discussion-post-author">
                  <Link href={`/profile/${comment.author.profileSlug}`}>
                    <UserName user={comment.author} />
                  </Link>
                  <span className="discussion-post-byline">{copy.by}</span>
                  <time dateTime={comment.createdAt.toISOString()}>{dateFormatter.format(comment.createdAt)}</time>
                  <span className="content-language-badge" title={contentLanguageLabel(comment.language)}>{comment.language.toUpperCase()}</span>
                  {comment.editedAt && <span className="muted">{" · "}{copy.edited}</span>}
                </div>
              </header>
              <div className="discussion-post-body">
                {comment.parentId && <DiscussionReplyQuote reply={replyPreviews.get(comment.parentId) ?? null} anchorPrefix="comment" locale={interfaceLocale} />}
                <MarkdownBlock html={comment.bodyHtml} />
              </div>
              {(canManageComment || canContribute) && (
                <footer className="discussion-post-footer">
                  {canContribute && <DiscussionReplyForm action={createProofCommentAction.bind(null, proof.id, problem.slug)}
                    reply={replyPreviews.get(comment.id)!} locale={interfaceLocale} anchorPrefix="comment" withLanguage
                    draftKey={`solution-discussion:${proof.id}`} resetSignal={ownCommentResetSignal} />}
                  {canManageComment && <>
                  <details>
                    <summary>
                      <Pencil size={14} aria-hidden="true" />
                      {copy.edit}
                    </summary>
                    <form action={updateProofCommentAction.bind(null, comment.id, problem.slug)} className="discussion-inline-form">
                      <LazyMarkdownEditor
                        name="bodyMarkdown"
                        initialValue={comment.bodyMarkdown}
                        minHeight="7rem"
                        lineNumbers={false}
                      />
                      <button type="submit" className="secondary">
                        {copy.save}
                      </button>
                    </form>
                  </details>
                  <form action={deleteProofCommentAction.bind(null, comment.id, problem.slug)}>
                    <ConfirmSubmitButton className="discussion-text-action discussion-delete-action" message={copy.confirmDelete}>
                      <Trash2 size={14} aria-hidden="true" />
                      {copy.delete}
                    </ConfirmSubmitButton>
                  </form>
                  </>}
                </footer>
              )}
            </article>
          );
        })}

        {proof.comments.length === 0 && (
          <div className="discussion-empty-state">
            <MessageCircle size={25} aria-hidden="true" />
            <p>{copy.noMessages}</p>
          </div>
        )}
      </section>

      {canContribute && (
        <form
          action={createProofCommentAction.bind(null, proof.id, problem.slug)}
          className="discussion-composer"
        >
          <h2>
            <MessageSquarePlus size={19} aria-hidden="true" />
            {copy.add}
          </h2>
          <LazyMarkdownEditor
            name="bodyMarkdown"
            minHeight="9rem"
            lineNumbers={false}
            draftKey={`solution-discussion:${proof.id}:reply`}
            resetSignal={ownCommentResetSignal}
          />
          <LanguageField defaultValue={interfaceLocale} label={copy.language} />
          <div className="discussion-composer-actions">
            <button type="submit">
              <Send size={16} aria-hidden="true" />
              {copy.post}
            </button>
          </div>
        </form>
      )}

      {canReport && (
        <details
          id="report-solution"
          className="solution-report-control discussion-solution-report"
          open={query.report === "saved"}
        >
          <summary>
            <Flag size={14} aria-hidden="true" />
            {ownOpenReport ? t.problemDetail.updateSolutionReport : t.problemDetail.reportSolution}
          </summary>
          <form
            action={reportProofAction.bind(null, proof.id, problem.slug)}
            className="solution-report-form"
          >
            {query.report === "saved" && (
              <p className="success-text" role="status" aria-live="polite">
                {t.problemDetail.solutionReportSaved}
              </p>
            )}
            <label>
              <span>{t.problemDetail.solutionReportReason}</span>
              <select name="category" defaultValue={ownOpenReport?.category ?? "MATHEMATICAL_ERROR"}>
                <option value="MATHEMATICAL_ERROR">
                  {t.problemDetail.solutionReportReasons.mathematicalError}
                </option>
                <option value="INCOMPLETE_ARGUMENT">
                  {t.problemDetail.solutionReportReasons.incompleteArgument}
                </option>
                <option value="UNCLEAR_EXPLANATION">
                  {t.problemDetail.solutionReportReasons.unclearExplanation}
                </option>
                <option value="IRRELEVANT_OR_ABUSIVE">
                  {t.problemDetail.solutionReportReasons.irrelevantOrAbusive}
                </option>
                <option value="OTHER">{t.problemDetail.solutionReportReasons.other}</option>
              </select>
            </label>
            <label>
              <span>{t.problemDetail.solutionReportExplanation}</span>
              <textarea
                name="reason"
                defaultValue={ownOpenReport?.reason ?? ""}
                placeholder={t.problemDetail.solutionReportPlaceholder}
                minLength={10}
                maxLength={4000}
                required
              />
            </label>
            <div className="solution-report-submit">
              <small>{t.problemDetail.solutionReportGuidance}</small>
              <button type="submit" className="secondary">
                <Flag size={15} aria-hidden="true" />
                {t.problemDetail.submitSolutionReport}
              </button>
            </div>
          </form>
        </details>
      )}
    </ForestPageLayout>
  );
}
