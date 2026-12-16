import { redirectHistoricalContentSlug } from "@/lib/content-slug-redirect";
import { ProblemVerificationMode, ReportStatus, TargetType } from "@prisma/client";
import { ArrowDown, Flag } from "lucide-react";
import { DiscussionThread, discussionAuthor } from "@/components/DiscussionThread";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserName } from "@/components/UserName";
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
import { contentLanguageLabel } from "@/lib/languages";

export const dynamic = "force-dynamic";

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
  const fr = interfaceLocale === "fr";
  const proof = await prisma.problemProof.findFirst({
    where: { id: proofId, problem: { slug } },
    include: {
      author: { select: discussionAuthor },
      translatedBy: { select: discussionAuthor },
      comments: {
        where: { deletedAt: null },
        include: { author: { select: discussionAuthor } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }]
      },
      problem: {
        select: {
          slug: true, title: true, authorId: true, status: true, qualityStatus: true,
          translationGroupId: true, verificationMode: true
        }
      }
    }
  });

  if (!proof) notFound();
  const problem = proof.problem;
  if (problem.status === "ARCHIVED" && !canViewArchivedProblem(user, problem)) notFound();
  if (!canViewProblem(user, problem)) notFound();

  const canEditCurrentProblem = Boolean(user && canEditProblem(user, problem));
  const requiresVerification = problem.verificationMode !== ProblemVerificationMode.NONE;
  const [solvedAttempt, ownOpenReport] = await Promise.all([
    user && requiresVerification && !canEditCurrentProblem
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
      : null
  ]);

  const canViewSolution = canViewProblemSolutions({
    requiresVerification,
    hasSolvedAttempt: Boolean(solvedAttempt),
    canEditProblem: canEditCurrentProblem
  });
  if (!canViewSolution) notFound();

  // Summaries may reveal the solution: keep them behind the same visibility guard.
  const [renderedSolution, edits] = await Promise.all([
    renderMarkdownCollectionForContentLanguage([proof.bodyMarkdown], proof.language),
    prisma.pageRevision.findMany({
      where: { pageType: "PROOF", pageId: proof.id },
      select: { id: true, createdAt: true, editSummary: true, editedBy: {
        select: { username: true, displayName: true }
      } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50
    })
  ]);

  const isOwnProof = user?.id === proof.authorId || user?.id === proof.translatedById;
  const canContribute = Boolean(user && isVerifiedContributor(user));
  const canReport = Boolean(canContribute && !isOwnProof);
  const dateFormatter = new Intl.DateTimeFormat(interfaceLocale === "fr" ? "fr-FR" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timeZone ?? undefined
  });

  return (
    <DiscussionThread target={{ kind: "proof", id: proof.id }} title={problem.title}
      back={`/problems/${problem.slug}#solution-${proof.id}`} posts={proof.comments}
      locale={interfaceLocale} user={user} isAuthor={isOwnProof}
      publish={canContribute ? createProofCommentAction.bind(null, proof.id, problem.slug) : undefined}
      canEdit={canEditProofComment}
      editActions={id => ({
        update: updateProofCommentAction.bind(null, id, problem.slug),
        remove: deleteProofCommentAction.bind(null, id, problem.slug)
      })}
      after={canReport && (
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
      )}>
      <a href="#discussion-messages" className="discussion-jump">
        <ArrowDown size={15} aria-hidden="true" />{fr ? "Aller aux messages" : "Skip to messages"}
      </a>
      <details className="discussion-solution" open>
        <summary className="discussion-solution-header">
          <strong>{fr ? "Solution de" : t.problemDetail.solutionBy}</strong>{" "}
          <span className="meta">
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
          </span>
        </summary>
        <div className="discussion-solution-body">
          <MarkdownBlock html={renderedSolution[0] ?? proof.bodyHtml} />
        </div>
      </details>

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
    </DiscussionThread>
  );
}
