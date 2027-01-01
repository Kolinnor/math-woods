import { ConceptMergeStatus, Role } from "@prisma/client";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight } from "lucide-react";
import { Activity } from "./Activity";
import styles from "./activity.module.css";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { UserName } from "@/components/UserName";
import { markErrorReportReviewedAction } from "@/lib/actions/error-report-actions";
import {
  dismissReportAction,
  hideReportedPostAction,
  hideReportedProblemAction,
  markConceptUsableAction,
  markReportedProblemNeedsWorkAction,
  markReportedConceptControversialAction,
  publishProblemAction,
  resolveReportedProofAction
} from "@/lib/actions/moderation-actions";
import {
  cancelSiteAnnouncementAction,
  sendSiteAnnouncementAction
} from "@/lib/actions/site-announcement-actions";
import { requireModerator } from "@/lib/auth";
import { formatUserDateTime } from "@/lib/date-format";
import { prisma } from "@/lib/db";
import { isMetaCrawlerErrorReport } from "@/lib/client-error-filter";
import { qualityLabel } from "@/lib/quality";
import { canUseAdminTools, canUseOwnerTools } from "@/lib/permissions";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { getRequestTimeZone } from "@/lib/server-time-zone";

export const dynamic = "force-dynamic";

type ModerationPageProps = {
  searchParams?: Promise<{
    announcementSent?: string;
    announcementError?: string;
  }>;
};

export default async function ModerationPage({ searchParams }: ModerationPageProps) {
  const user = await requireModerator();
  const fr = (await getInterfaceLocale()) === "fr";
  const canReviewProposedEdits = canUseAdminTools(user);
  const canSendSiteAnnouncements = canUseOwnerTools(user);
  const [timeZone, rawQueryParams] = await Promise.all([
    getRequestTimeZone(),
    searchParams ?? Promise.resolve({})
  ]);
  const queryParams = rawQueryParams as { announcementSent?: string; announcementError?: string };

  const recentAnnouncements = canSendSiteAnnouncements
    ? await prisma.siteAnnouncement.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { _count: { select: { recipients: true } } }
      })
    : [];
  const acknowledgedByAnnouncement = recentAnnouncements.length > 0
    ? new Map((await prisma.siteAnnouncementRecipient.groupBy({
        by: ["announcementId"],
        where: {
          announcementId: { in: recentAnnouncements.map(({ id }) => id) },
          acknowledgedAt: { not: null }
        },
        _count: { _all: true }
      })).map((row) => [row.announcementId, row._count._all]))
    : new Map<number, number>();
  const conceptMergeProposals = await prisma.conceptMergeProposal.findMany({
    where: { status: ConceptMergeStatus.PENDING },
    orderBy: { createdAt: "asc" },
    include: { proposedBy: true },
    take: 100
  });

  const reports = await prisma.report.findMany({
    orderBy: { createdAt: "desc" },
    include: { reporter: true },
    take: 100
  });

  const problemIds = reports.filter((report) => report.targetType === "PROBLEM").map((report) => report.targetId);
  const conceptIds = reports.filter((report) => report.targetType === "CONCEPT").map((report) => report.targetId);
  const postIds = reports.filter((report) => report.targetType === "POST").map((report) => report.targetId);
  const proofIds = reports.filter((report) => report.targetType === "PROOF").map((report) => report.targetId);

  const proofCommentIds = reports.filter(r => r.targetType === "PROOF_COMMENT").map(r => r.targetId);
  const talkIds = reports.filter(r => r.targetType === "CONCEPT_TALK_POST").map(r => r.targetId);
  const [comments, talkPosts, problems, concepts, posts, proofs, flaggedProblems, controversialConcepts, errorReports, proposedEdits, proposedConceptEdits] = await Promise.all([
    prisma.proofComment.findMany({
      where: { id: { in: proofCommentIds } },
      include: { author: true, proof: { select: { problem: { select: { slug: true, title: true } } } } }
    }),
    prisma.conceptTalkPost.findMany({
      where: { id: { in: talkIds } },
      include: { author: true, concept: { select: { slug: true, title: true } } }
    }),
    prisma.problem.findMany({
      where: { id: { in: problemIds } },
      select: { id: true, slug: true, title: true, status: true, qualityStatus: true }
    }),
    prisma.concept.findMany({
      where: { id: { in: conceptIds } },
      select: { id: true, slug: true, title: true, status: true }
    }),
    prisma.discussionPost.findMany({
      where: { id: { in: postIds } },
      include: { author: true, thread: { include: { problem: true } } }
    }),
    prisma.problemProof.findMany({
      where: { id: { in: proofIds } },
      select: {
        id: true,
        bodyMarkdown: true,
        author: true,
        problem: { select: { slug: true, title: true } }
      }
    }),
    prisma.problem.findMany({
      where: { status: "FLAGGED" },
      orderBy: { updatedAt: "desc" },
      select: { id: true, slug: true, title: true, updatedAt: true }
    }),
    prisma.concept.findMany({
      where: { status: "CONTROVERSIAL" },
      orderBy: { updatedAt: "desc" },
      select: { id: true, slug: true, title: true, updatedAt: true }
    }),
    prisma.errorReport.findMany({
      where: { reviewedAt: null },
      orderBy: { createdAt: "desc" },
      include: { user: true },
      take: 30
    }),
    canReviewProposedEdits
      ? prisma.problemEditProposal.findMany({
          where: { status: "PENDING" },
          orderBy: { createdAt: "asc" },
          include: { problem: { select: { title: true } }, proposer: true },
          take: 100
        })
      : [],
    canReviewProposedEdits
      ? prisma.conceptEditProposal.findMany({
          where: { status: "PENDING" },
          orderBy: { createdAt: "asc" },
          include: { concept: { select: { title: true } }, proposer: true },
          take: 100
        })
      : []
  ]);

  const problemById = new Map(problems.map((problem) => [problem.id, problem]));
  const conceptById = new Map(concepts.map((concept) => [concept.id, concept]));
  const messages = [
    ...posts.map(post => ({ ...post, typeKey: "POST", title: post.thread.problem.title,
      href: `/problems/${post.thread.problem.slug}/discussion#post-${post.id}` })),
    ...comments.map(post => ({ ...post, typeKey: "PROOF_COMMENT", title: post.proof.problem.title,
      href: `/problems/${post.proof.problem.slug}/proofs/${post.proofId}/discussion#comment-${post.id}` })),
    ...talkPosts.map(post => ({ ...post, typeKey: "CONCEPT_TALK_POST", title: post.concept.title,
      href: `/concepts/${post.concept.slug}/talk#post-${post.id}` }))
  ];
  const postById = new Map(messages.map(post => [`${post.typeKey}:${post.id}`, post]));
  const proofById = new Map(proofs.map((proof) => [proof.id, proof]));

  return (
    <ForestPageLayout
      title={fr ? "Modération" : "Moderation"}
      heroImage="/art/oak-grove.jpg"
      heroAlt="Ivan Shishkin, Oak Grove"
      actions={(
        <div className="flex flex-wrap gap-2">
          <Link href="/moderation/profile-name-changes" className="button secondary">
            {fr ? "Historique des noms" : "Profile name history"}
          </Link>
          {canReviewProposedEdits && (
            <Link href="/library/references" className="button secondary">
              {fr ? "Références" : "References"}
            </Link>
          )}
        </div>
      )}
      meta={
        <>
          <p>{reports.length} {fr ? "signalements récents" : "recent reports"}</p>
          <p>{errorReports.length} {fr ? "erreurs à vérifier" : "site errors"}</p>
          <p>{conceptMergeProposals.length} {fr ? "propositions de fusion" : "concept merge proposals"}</p>
        </>
      }
    >
      {canSendSiteAnnouncements && (
        <>
          <section className={styles.overview}>
            <div className={styles.heading}>
              <h2>{fr ? "Activité du jour" : "Today’s activity"}</h2>
              <Link href={"/moderation/performance" as never} className={styles.link}>
                {fr ? "Bilan quotidien" : "Daily breakdown"} <ArrowRight size={16} aria-hidden />
              </Link>
            </div>
            <Suspense fallback={<p className="panel mb-4 p-3" role="status">…</p>}>
              <Activity compact />
            </Suspense>
          </section>
          <details className="mb-8" id="site-announcements" open={Boolean(queryParams.announcementError || queryParams.announcementSent)}>
            <summary className="mb-3 cursor-pointer font-semibold">{fr ? "Annonces du site" : "Site announcements"}</summary>
            {queryParams.announcementSent && (
              <p className="panel mb-3 border-accent p-3" role="status">
                {fr ? "Annonce envoyée à " : "Announcement sent to "}{queryParams.announcementSent}
                {fr ? " destinataire" : " recipient"}{queryParams.announcementSent === "1" ? "" : "s"}.
              </p>
            )}
            {queryParams.announcementError && (
              <p className="form-error panel mb-3 p-3" role="alert">
                {queryParams.announcementError === "audience"
                  ? (fr ? "Choisis au moins un groupe de destinataires." : "Select at least one recipient role.")
                  : (fr ? "Aucun compte actif dans ces groupes." : "No active account matches the selected roles.")}
              </p>
            )}
            <form action={sendSiteAnnouncementAction} className="panel grid gap-4 p-4">
              <label className="grid gap-1.5 font-medium">
                {fr ? "Titre" : "Title"}
                <input name="title" required maxLength={160} />
              </label>
              <label className="grid gap-1.5 font-medium">
                Message
                <textarea name="bodyMarkdown" required maxLength={4000} rows={6} />
              </label>
              <fieldset className="grid gap-2">
                <legend className="mb-1 font-medium">{fr ? "Destinataires" : "Recipients"}</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <label className="inline-flex items-center gap-2">
                    <input name="audienceRoles" type="checkbox" value={Role.USER} />
                    {fr ? "Membres" : "Members"}
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input name="audienceRoles" type="checkbox" value={Role.MODERATOR} />
                    {fr ? "Utilisateurs de confiance" : "Trusted users"}
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input name="audienceRoles" type="checkbox" value={Role.ADMIN} />
                    {fr ? "Admins" : "Admins"}
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input name="audienceRoles" type="checkbox" value={Role.OWNER} defaultChecked />
                    {fr ? "Propriétaire" : "Owner"}
                  </label>
                </div>
              </fieldset>
              <button type="submit" className="justify-self-start">{fr ? "Envoyer l’annonce" : "Send announcement"}</button>
            </form>

            <div className="mt-4 grid gap-2">
              {recentAnnouncements.map((announcement) => {
                const acknowledged = acknowledgedByAnnouncement.get(announcement.id) ?? 0;
                return (
                  <article key={announcement.id} className="panel flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <p className="font-medium">{announcement.title}</p>
                      <p className="muted text-sm">
                        {announcement.audienceRoles.map((role) => role === Role.MODERATOR ? "trusted" : role.toLowerCase()).join(", ")}
                        {" · "}{acknowledged}/{announcement._count.recipients} {fr ? "accusés de lecture" : "acknowledged"}
                        {" · "}{formatUserDateTime(announcement.createdAt, timeZone)}
                        {announcement.cancelledAt ? (fr ? " · annulée" : " · cancelled") : ""}
                      </p>
                    </div>
                    {!announcement.cancelledAt && acknowledged < announcement._count.recipients && (
                      <form action={cancelSiteAnnouncementAction.bind(null, announcement.id)}>
                        <button type="submit" className="secondary">{fr ? "Annuler" : "Cancel"}</button>
                      </form>
                    )}
                  </article>
                );
              })}
              {recentAnnouncements.length === 0 && <p className="muted text-sm">{fr ? "Aucune annonce envoyée." : "No announcements sent yet."}</p>}
            </div>
          </details>
        </>
      )}

      <section className="mb-8" hidden={!conceptMergeProposals.length}>
        <h2 className="mb-3 font-semibold">{fr ? "Fusions de concepts et liens de traduction" : "Concept merges and translation links"}</h2>
        <div className="grid gap-3">
          {conceptMergeProposals.map((proposal) => (
            <article key={proposal.id} className="panel flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-medium">
                  <AsyncMarkdownInline markdown={proposal.sourceTitle} />
                  {" → "}
                  <AsyncMarkdownInline markdown={proposal.targetTitle} />
                </p>
                <p className="muted text-sm">
                  {proposal.kind === "DUPLICATE" ? "same-language duplicate" : "translation link"}
                  {" · proposed by "}<UserName user={proposal.proposedBy} />
                  {" · "}{formatUserDateTime(proposal.createdAt, timeZone)}
                </p>
              </div>
              <Link href={`/moderation/concept-merges/${proposal.id}` as never} className="button secondary">
                Review
              </Link>
            </article>
          ))}
        </div>
      </section>

      {canReviewProposedEdits && proposedEdits.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-semibold">{fr ? "Modifications de problèmes proposées" : "Proposed problem edits"}</h2>
          <div className="grid gap-3">
            {proposedEdits.map((proposal) => (
              <div key={proposal.id} className="panel flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <Link href={`/moderation/problem-edits/${proposal.id}` as never} className="font-medium underline">
                    <AsyncMarkdownInline markdown={proposal.problem.title} />
                  </Link>
                  <p className="muted text-sm">
                    proposed by <UserName user={proposal.proposer} /> - {formatUserDateTime(proposal.createdAt, timeZone)}
                  </p>
                  {proposal.editSummary && <p className="mt-1 text-sm">{proposal.editSummary}</p>}
                </div>
                <Link href={`/moderation/problem-edits/${proposal.id}` as never} className="button">
                  Review changes
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {canReviewProposedEdits && proposedConceptEdits.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-semibold">{fr ? "Modifications de concepts proposées" : "Proposed concept edits"}</h2>
          <div className="grid gap-3">
            {proposedConceptEdits.map((proposal) => (
              <div key={proposal.id} className="panel flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <Link href={`/moderation/concept-edits/${proposal.id}` as never} className="font-medium underline">
                    <AsyncMarkdownInline markdown={proposal.concept.title} />
                  </Link>
                  <p className="muted text-sm">
                    proposed by <UserName user={proposal.proposer} /> - {formatUserDateTime(proposal.createdAt, timeZone)}
                  </p>
                  {proposal.editSummary && <p className="mt-1 text-sm">{proposal.editSummary}</p>}
                </div>
                <Link href={`/moderation/concept-edits/${proposal.id}` as never} className="button">
                  Review changes
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mb-8" hidden={!errorReports.length}>
        <h2 className="mb-3 font-semibold">{fr ? "Erreurs du site" : "Site errors"}</h2>
        <div className="grid gap-3">
          {errorReports.map((errorReport) => (
            <section key={errorReport.id} id={`error-report-${errorReport.id}`} className="panel p-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">
                    {errorReport.source} / {formatUserDateTime(errorReport.createdAt, timeZone)}
                  </div>
                  <p className="muted text-sm">
                    {errorReport.user
                      ? <>reported while signed in as <UserName user={errorReport.user} /></>
                      : isMetaCrawlerErrorReport(errorReport)
                        ? "Crawler (identifies as Meta/Facebook)"
                        : "anonymous user"}
                  </p>
                </div>
                <Link href={errorReport.path as never} className="underline">
                  {errorReport.path}
                </Link>
              </div>

              <p className="mt-3 font-medium">{errorReport.message}</p>
              {errorReport.digest && <p className="muted mt-2 text-sm">Digest: {errorReport.digest}</p>}
              {errorReport.userAgent && <p className="muted mt-2 text-sm">Browser: {errorReport.userAgent}</p>}
              {errorReport.stack && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-semibold">Stack trace</summary>
                  <pre className="mt-2 overflow-auto rounded border border-line bg-code p-3 text-xs">{errorReport.stack}</pre>
                </details>
              )}

              <form action={markErrorReportReviewedAction.bind(null, errorReport.id)} className="mt-4">
                <button type="submit" className="secondary">
                  Mark reviewed
                </button>
              </form>
            </section>
          ))}
        </div>
      </section>

      <section className="mb-8" hidden={!flaggedProblems.length}>
        <h2 className="mb-3 font-semibold">{fr ? "Problèmes signalés" : "Flagged problems"}</h2>
        <div className="grid gap-3">
          {flaggedProblems.map((problem) => (
            <div key={problem.id} className="panel flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <Link href={`/problems/${problem.slug}`} className="font-medium underline">
                  <AsyncMarkdownInline markdown={problem.title} />
                </Link>
                <p className="muted text-sm">updated {formatUserDateTime(problem.updatedAt, timeZone)}</p>
              </div>
              <form action={publishProblemAction.bind(null, problem.id)}>
                <button type="submit" className="secondary">
                  Publish again
                </button>
              </form>
            </div>
          ))}
        </div>
      </section>

      <section className="mb-8" hidden={!controversialConcepts.length}>
        <h2 className="mb-3 font-semibold">{fr ? "Concepts controversés" : "Controversial concepts"}</h2>
        <div className="grid gap-3">
          {controversialConcepts.map((concept) => (
            <div key={concept.id} className="panel flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <Link href={`/concepts/${concept.slug}`} className="font-medium underline">
                  <AsyncMarkdownInline markdown={concept.title} />
                </Link>
                <p className="muted text-sm">updated {formatUserDateTime(concept.updatedAt, timeZone)}</p>
              </div>
              <form action={markConceptUsableAction.bind(null, concept.id)}>
                <button type="submit" className="secondary">
                  Mark usable
                </button>
              </form>
            </div>
          ))}
        </div>
      </section>

      <h2 className="mb-3 font-semibold">{fr ? "Signalements" : "Reports"}</h2>
      <div className="grid gap-3">
        {reports.map((report) => {
          const problem = problemById.get(report.targetId);
          const concept = conceptById.get(report.targetId);
          const post = postById.get(`${report.targetType}:${report.targetId}`);
          const proof = report.targetType === "PROOF" ? proofById.get(report.targetId) : undefined;

          return (
            <section key={report.id} className="panel p-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">
                    {report.targetType.toLowerCase()} · {report.status.toLowerCase()}
                  </div>
                  <p className="muted text-sm">
                    reported by <UserName user={report.reporter} /> · {formatUserDateTime(report.createdAt, timeZone)}
                  </p>
                </div>
                {report.targetType === "PROBLEM" && problem && (
                  <div className="text-right">
                    <Link href={`/problems/${problem.slug}`} className="underline">
                      <AsyncMarkdownInline markdown={problem.title} />
                    </Link>
                    <p className="muted text-sm">{qualityLabel(problem.qualityStatus)}</p>
                  </div>
                )}
                {report.targetType === "CONCEPT" && concept && (
                  <Link href={`/concepts/${concept.slug}`} className="underline">
                    <AsyncMarkdownInline markdown={concept.title} />
                  </Link>
                )}
                {post && (
                  <Link href={post.href as never} className="underline">
                    Post on <AsyncMarkdownInline markdown={post.title} />
                  </Link>
                )}
                {report.targetType === "PROOF" && proof && (
                  <Link href={`/problems/${proof.problem.slug}#solution-${proof.id}`} className="underline">
                    Solution on <AsyncMarkdownInline markdown={proof.problem.title} />
                  </Link>
                )}
              </div>

              {report.category && (
                <p className="eyebrow mt-3">{report.category.toLowerCase().replaceAll("_", " ")}</p>
              )}
              <p className="mt-3">{report.reason}</p>
              {post && (
                <blockquote className="mt-3 border-l-2 border-line pl-3 text-sm">
                  <div className="muted mb-1">
                    {post.deletedAt ? "Hidden post" : "Visible post"} by <UserName user={post.author} />
                  </div>
                  {post.bodyMarkdown}
                </blockquote>
              )}
              {proof && (
                <blockquote className="mt-3 border-l-2 border-line pl-3 text-sm">
                  <div className="muted mb-1">
                    Solution by <UserName user={proof.author} />
                  </div>
                  {proof.bodyMarkdown.slice(0, 700)}
                  {proof.bodyMarkdown.length > 700 ? "..." : ""}
                </blockquote>
              )}

              {report.status === "OPEN" && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {report.targetType === "PROBLEM" && problem && (
                    <>
                      <form action={markReportedProblemNeedsWorkAction.bind(null, report.id, problem.id)}>
                        <button type="submit" className="secondary">
                          Mark needs work
                        </button>
                      </form>
                      <form action={hideReportedProblemAction.bind(null, report.id, problem.id)}>
                        <button type="submit">Hide problem</button>
                      </form>
                    </>
                  )}
                  {report.targetType === "CONCEPT" && concept && (
                    <form action={markReportedConceptControversialAction.bind(null, report.id, concept.id)}>
                      <button type="submit">Mark controversial</button>
                    </form>
                  )}
                  {post && !post.deletedAt && (
                    <form action={hideReportedPostAction.bind(null, report.id)}>
                      <button type="submit">Hide post</button>
                    </form>
                  )}
                  {report.targetType === "PROOF" && proof && (
                    <form action={resolveReportedProofAction.bind(null, report.id, proof.id)}>
                      <button type="submit">Mark addressed</button>
                    </form>
                  )}
                  <form action={dismissReportAction.bind(null, report.id)}>
                    <button type="submit" className="secondary">
                      Dismiss
                    </button>
                  </form>
                </div>
              )}
            </section>
          );
        })}

        {reports.length === 0 && <p className="muted panel p-5">{fr ? "Aucun signalement." : "No reports."}</p>}
      </div>
    </ForestPageLayout>
  );
}
