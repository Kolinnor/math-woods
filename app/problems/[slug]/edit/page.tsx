import { AdditionalConceptLinksEditor } from "@/components/AdditionalConceptLinksEditor";
import { resolveAdditionalConceptLinks } from "@/lib/additional-concept-links-db";
import { contentHistory } from "@/lib/content-history";
import { ContentHistoryEditor } from "@/components/ContentHistoryEditor";
import { redirectHistoricalContentSlug } from "@/lib/content-slug-redirect";
import { notFound } from "next/navigation";
import { QualityStatus } from "@prisma/client";
import Link from "next/link";
import { ContentPreviewButton } from "@/components/ContentPreviewButton";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { DeleteProblemButton } from "@/components/DeleteProblemButton";
import { EditSummaryInput } from "@/components/EditSummaryInput";
import { FieldHelp } from "@/components/FieldHelp";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { LanguageField } from "@/components/LanguageField";
import { canUseModerationTools as canLinkLibraryPages } from "@/lib/permissions";
import { ProblemCitationEditor } from "@/components/ProblemCitationEditor";
import { canRevealProblemCitations } from "@/lib/problem-citation-access";
import { parseProblemCitations } from "@/lib/problem-citations";
import { LiveMarkdownTitleField } from "@/components/LiveMarkdownTitleField";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { ProblemDifficultyField } from "@/components/ProblemDifficultyField";
import { ProblemContentOptions } from "@/components/ProblemContentOptions";
import { ProblemClassificationFields } from "@/components/ProblemClassificationFields";
import { ProblemAttributionTransferForm } from "@/components/ProblemAttributionTransferForm";
import { ProblemDetailsDisclosure } from "@/components/ProblemDetailsDisclosure";
import { ProblemConcurrentEditForm } from "@/components/ProblemConcurrentEditForm";
import { ProblemDomainPicker } from "@/components/ProblemDomainPicker";
import { ProblemRelationPicker } from "@/components/ProblemRelationPicker";
import { ProblemVerificationFields } from "@/components/ProblemVerificationFields";
import { TranslationReferencePanel } from "@/components/TranslationReferencePanel";
import {
  createProblemHintAction,
  deleteProblemAction,
  deleteProblemHintAction,
  updateProblemAction,
  updateProblemHintAction
} from "@/lib/actions/problem-actions";
import { requireVerifiedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { SELECTABLE_PROBLEM_DOMAINS, parentProblemDomainForCode, translatedDomainOptions } from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import {
  canDeleteProblem,
  canEditProblem,
  canSetProblemQualityStatus,
  canTransferProblemAttribution
} from "@/lib/permissions";
import { HintSolutionField } from "@/components/HintSolutionField";
import { selectProblemProofsForPage } from "@/lib/problem-proof-translations";
import { canPublishProblemEditForProblem } from "@/lib/problem-edit-access";
import { renderInlineMarkdown } from "@/lib/markdown";
import { latestProblemTextRevisionId } from "@/lib/translation-freshness";

export const dynamic = "force-dynamic";

export default async function EditProblemPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ attribution?: string }>;
}) {
  const user = await requireVerifiedUser();
  const [t, interfaceLocale] = await Promise.all([getTranslations(), getInterfaceLocale()]);
  const { slug } = await params;
  await redirectHistoricalContentSlug("problem", slug);
  const attributionTransferred = (await searchParams).attribution === "transferred";
  const problem = await prisma.problem.findUnique({
    where: { slug },
    include: {
      domains: { orderBy: { position: "asc" } },
      author: {
        select: { profileSlug: true, displayName: true, avatarBackground: true, avatarUrl: true }
      },
      hints: { orderBy: [{ position: "asc" }, { id: "asc" }] },
      translatedFromProblem: {
        select: { id: true, slug: true, title: true, language: true, bodyMarkdown: true, historyMarkdown: true }
      },
      relatedGroups: {
        include: {
          relations: {
            include: {
              targetProblem: {
                select: { title: true, slug: true, difficulty: true, listed: true, language: true }
              }
            },
            orderBy: { position: "asc" }
          }
        },
        orderBy: { position: "asc" }
      },
      libraryReferences: {
        orderBy: { position: "asc" },
      }
    }
  });

  if (!problem) notFound();
  const canEditArchivedProblem = canEditProblem(user, problem);
  const canDeleteCurrentProblem = canDeleteProblem(user, problem);
  const canTransferAttribution = canTransferProblemAttribution(user);
  const publishesImmediately = await canPublishProblemEditForProblem(user, problem);
  const canManageProblemHints = publishesImmediately && !problem.hasGuidedExercise;
  const pendingProposal = publishesImmediately
    ? null
    : await prisma.problemEditProposal.findFirst({
        where: { problemId: problem.id, proposerId: user.id, status: "PENDING" },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, editSummary: true }
      });
  const canSetCurrentQualityStatus = publishesImmediately && canSetProblemQualityStatus(user.role, problem.qualityStatus);
  const canSetUnreviewedStatus = canSetProblemQualityStatus(user.role, QualityStatus.UNREVIEWED);
  const canSetNeedsWorkStatus = canSetProblemQualityStatus(user.role, QualityStatus.NEEDS_WORK);
  const canKeepReviewedStatus =
    problem.qualityStatus === QualityStatus.REVIEWED &&
    canSetProblemQualityStatus(user.role, QualityStatus.REVIEWED);
  if (problem.status === "ARCHIVED" && !canEditArchivedProblem) notFound();
  const [siblingTranslations, sourceRevisionId, proofFamily] = await Promise.all([
    prisma.problem.findMany({
      where: {
        translationGroupId: problem.translationGroupId,
        id: { not: problem.id }
      },
      select: { language: true }
    }),
    problem.translatedFromProblemId
      ? latestProblemTextRevisionId(problem.translatedFromProblemId)
      : null,
    canManageProblemHints
      ? prisma.problemProof.findMany({
          where: { problem: { translationGroupId: problem.translationGroupId } },
          select: {
            id: true, problemId: true, translationGroupId: true, language: true,
            author: { select: { username: true, displayName: true } },
            hint: { select: { translationGroupId: true } }
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }]
        })
      : []
  ]);
  const hintProofs = selectProblemProofsForPage(proofFamily, problem.id, problem.language);
  const fixedHintLinks = new Map(proofFamily.flatMap(proof =>
    proof.hint ? [[proof.hint.translationGroupId, proof.translationGroupId] as const] : []
  ));
  const hintFieldProps = { locale: interfaceLocale, proofs: hintProofs, showAuthors: canEditArchivedProblem };
  const initialDomains = (problem.domains.length ? problem.domains.map((item) => item.mscCode) : [problem.domain])
    .filter((code) => parentProblemDomainForCode(code)?.value !== "other");
  const staleTranslation = Boolean(
    sourceRevisionId && problem.translatedFromRevisionId && sourceRevisionId > problem.translatedFromRevisionId
  );
  const draftResetSignal = publishesImmediately
    ? problem.version
    : `${problem.version}:${pendingProposal?.createdAt.getTime() ?? 0}`;
  const revealCitations = await canRevealProblemCitations(user, problem);
  const relatedGroups = await Promise.all(problem.relatedGroups.map(async (group) => ({
    title: group.title,
    problems: await Promise.all(group.relations.map(async ({ targetProblem }) => ({
      ...targetProblem,
      titleHtml: await renderInlineMarkdown(targetProblem.title)
    })))
  })));

  return (
    <ForestPageLayout
      title={publishesImmediately ? t.contentEditor.editProblem : t.contentEditor.proposeEdit}
      eyebrow={<AsyncMarkdownInline markdown={problem.title} />}
      heroImage="/art/rye.jpg"
      heroAlt="Ivan Shishkin, Rye"
      description={publishesImmediately
        ? t.contentEditor.editProblemDescription
        : t.contentEditor.proposalDescription}
      workspaceClassName={problem.translatedFromProblem ? undefined : "forest-page-workspace-narrow"}
      actions={
        <>
          <Link href={`/problems/${problem.slug}`} className="button secondary">
            {t.contentEditor.viewProblem}
          </Link>
          <Link href={`/problems/${problem.slug}/history`} className="button secondary">
            {t.contentEditor.history}
          </Link>
        </>
      }
    >
      <div className={problem.translatedFromProblem ? "translation-compose-page" : ""}>
        <div className="translation-compose-main">
          {attributionTransferred && (
            <p className="quality-banner quality-reviewed mb-4" role="status">
              {t.contentEditor.attributionTransferred}
            </p>
          )}
          {pendingProposal && (
            <section className="quality-banner quality-unreviewed mb-4" role="status">
              <strong>{t.contentEditor.pendingProposal}</strong>{" "}
              {t.contentEditor.pendingProposalHelp}
              {pendingProposal.editSummary ? ` ${t.contentEditor.currentSummary(pendingProposal.editSummary)}` : ""}
            </section>
          )}
          <ProblemConcurrentEditForm
            action={updateProblemAction.bind(null, problem.id)}
            baseVersion={problem.version}
            latestHref={`/problems/${problem.slug}`}
            historyHref={`/problems/${problem.slug}/history`}
            locale={interfaceLocale}
          >
            <section className="problem-compose-card">
              <div className="problem-compose-section-title">
                {publishesImmediately ? t.contentEditor.essentialInformation : t.contentEditor.proposeEdit}
              </div>
              <LiveMarkdownTitleField
                contentKind="problem"
                defaultValue={problem.title}
                locale={interfaceLocale}
              />
              <div className="grid gap-2">
                <span className="text-sm font-medium">{t.contentEditor.statement}</span>
                <MarkdownEditor
                  mode="prose"
                  name="bodyMarkdown"
                  initialValue={problem.bodyMarkdown}
                  draftKey={`problem:${problem.id}:statement`}
                  confirmDraftSave
                  resetSignal={draftResetSignal}
                  sourceUpdatedAt={problem.updatedAt.getTime()}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-[1fr_0.85fr]">
                <LanguageField
                  defaultValue={problem.language}
                  disabledValues={siblingTranslations.map((translation) => translation.language)}
                  help={t.contentEditor.languageMoveHelp}
                  label={t.languageSelector.label}
                />
                <ProblemDifficultyField
                  defaultValue={problem.editorialDifficulty ?? problem.difficulty}
                  help={t.contentEditor.difficultyHelp}
                  label={t.contentEditor.difficulty}
                />
              </div>
              <ProblemDomainPicker
                domains={translatedDomainOptions(SELECTABLE_PROBLEM_DOMAINS, t.home.domainLabels)}
                allowEmpty={!initialDomains.length}
                initialValues={initialDomains}
                initialSpoilers={problem.domains.filter((item) => item.spoiler).map((item) => item.mscCode)}
                labels={t.problems.domainPicker}
                locale={interfaceLocale}
                showSubdomains
              />
            </section>

            <div className="problem-compose-actions">
              <button type="submit">{publishesImmediately ? t.contentEditor.saveChanges : t.contentEditor.submitForReview}</button>
              <ContentPreviewButton contentType="problem" locale={interfaceLocale} />
              <ProblemDetailsDisclosure locale={interfaceLocale}>
                  <AdditionalConceptLinksEditor locale={interfaceLocale} initial={await resolveAdditionalConceptLinks(problem.additionalConceptSlugs, problem.language, undefined, problem.additionalConceptNotations)} />
        <ContentHistoryEditor locale={interfaceLocale} initial={contentHistory(problem)} allowSpoiler={true}
          draftKey={`problem:${problem.id}:history`} resetSignal={draftResetSignal} sourceUpdatedAt={problem.updatedAt.getTime()} />
        <ProblemCitationEditor allowPages={canLinkLibraryPages(user)} locale={interfaceLocale} initialOriginal={problem.isOriginal} initial={parseProblemCitations(problem.libraryReferences.filter((item) => revealCitations || !item.spoiler))} draftKey={`mw-citations:${user.id}:problem:${problem.id}`} />

                  <ProblemClassificationFields
                    initialStyles={problem.styles}
                    initialIsConjecture={problem.isConjecture}
                    locale={interfaceLocale}
                  />

                  <section className="problem-compose-subsection">
                    <h2>{t.contentEditor.publishingOptions}</h2>
                    <label className="checkbox-field">
                      <input name="listed" type="checkbox" defaultChecked={problem.listed} />
                      <span>
                        <strong>{t.contentEditor.listed}</strong>
                      </span>
                    </label>
                    <ProblemContentOptions
                      initialIsExercise={problem.isExercise}
                      initialShowRelatedProblems={problem.showRelatedProblems}
                      labels={{
                        exercise: t.contentEditor.exercise,
                        exerciseHelp: t.contentEditor.exerciseHelp,
                        showRelatedProblems: t.contentEditor.showRelatedProblems,
                        showRelatedProblemsHelp: t.contentEditor.showRelatedProblemsHelp
                      }}
                    />
                    {canSetCurrentQualityStatus && (
                      <label className="grid gap-2">
                        <span className="field-label-with-help text-sm font-medium">
                          {t.contentEditor.status}
                          <FieldHelp text={t.contentEditor.qualityStatusHelp} />
                        </span>
                        <select name="qualityStatus" defaultValue={problem.qualityStatus}>
                          {canSetUnreviewedStatus && <option value="UNREVIEWED">{t.contentEditor.unreviewedDefault}</option>}
                          {canSetNeedsWorkStatus && <option value="NEEDS_WORK">{t.contentEditor.needsWork}</option>}
                          {canKeepReviewedStatus && <option value="REVIEWED">{t.contentEditor.reviewed}</option>}
                        </select>
                      </label>
                    )}
                    {publishesImmediately && problem.translatedFromProblem && (
                      <label className="checkbox-field">
                        <input name="markTranslationFresh" type="checkbox" defaultChecked={false} />
                        <span>
                          <strong>{t.contentEditor.markTranslationFresh}</strong>
                        </span>
                      </label>
                    )}
                    {publishesImmediately && (
                      <ProblemVerificationFields
                        initialMode={problem.verificationMode}
                        initialPrompt={problem.verificationPrompt ?? ""}
                        initialAnswer={problem.verificationAnswer ?? ""}
                        modeOptions={Object.entries(t.contentEditor.verificationModes)}
                        labels={{
                          title: t.contentEditor.solveVerification,
                          mode: t.contentEditor.verificationMode,
                          question: t.contentEditor.verificationQuestion,
                          questionPlaceholder: t.contentEditor.verificationQuestionPlaceholder,
                          answer: t.contentEditor.expectedAnswer,
                          answerPlaceholder: t.contentEditor.expectedAnswerPlaceholder
                        }}
                      />
                    )}
                    <label className="grid gap-2">
                      <span className="field-label-with-help text-sm font-medium">
                        {t.contentEditor.editSummary}
                        <FieldHelp text={t.contentEditor.editSummaryHelp} />
                      </span>
                      <EditSummaryInput
                        locale={interfaceLocale}
                        draftKey={`problem:${problem.id}:edit-summary`}
                        resetSignal={draftResetSignal}
                        placeholder={t.contentEditor.problemEditSummaryPlaceholder}
                      />
                    </label>
                  </section>

                  <section id="related-problems-editor" className="problem-compose-subsection">
                    <h2>{t.contentEditor.relatedProblems}</h2>
                    <ProblemRelationPicker
                      excludeSlug={problem.slug}
                      initialGroups={relatedGroups}
                    />
                  </section>
              </ProblemDetailsDisclosure>
            </div>
          </ProblemConcurrentEditForm>

          {canManageProblemHints && (
            <section className="problem-hint-admin panel mt-6 grid gap-5 p-5">
              <div>
                <h2 className="text-lg font-semibold">{t.contentEditor.hintsBeforeSolutions}</h2>
                {hintProofs.length > 0 && (
                  <p className="meta">
                    {interfaceLocale === "fr"
                      ? "Les indications d’une même solution se dévoilent dans l’ordre choisi. Les pistes sont indépendantes et communes aux traductions."
                      : "Hints for the same solution appear in the chosen order. Approaches are independent and shared across translations."}
                  </p>
                )}
              </div>

              {problem.hints.length > 0 && (
                <div className="grid gap-4">
                  {problem.hints.map((hint, index) => (
                    <article key={hint.id} className="problem-hint-admin-card">
                      <form action={updateProblemHintAction.bind(null, hint.id, problem.slug)} className="grid gap-3">
                        <div className="flex flex-wrap items-end gap-3">
                          <label className="grid gap-2">
                            <span className="text-sm font-medium">{t.contentEditor.hintOrder(index + 1)}</span>
                            <input name="position" type="number" defaultValue={hint.position} />
                          </label>
                          <HintSolutionField
                            {...hintFieldProps}
                            fixed={fixedHintLinks.has(hint.translationGroupId)}
                            value={fixedHintLinks.get(hint.translationGroupId) ?? hint.solutionGroupId}
                          />
                        </div>
                        <div className="grid gap-2">
                          <span className="text-sm font-medium">{t.contentEditor.hintMarkdown}</span>
                          <MarkdownEditor
                            name="bodyMarkdown"
                            initialValue={hint.bodyMarkdown}
                            minHeight="8rem"
                            draftKey={`problem:${problem.id}:hint:${hint.id}`}
                          />
                        </div>
                        <button type="submit">{t.contentEditor.saveHint}</button>
                      </form>
                      <form action={deleteProblemHintAction.bind(null, hint.id, problem.slug)}>
                        <button type="submit" className="danger">
                          {t.contentEditor.deleteHint}
                        </button>
                      </form>
                    </article>
                  ))}
                </div>
              )}

              <form action={createProblemHintAction.bind(null, problem.id, problem.slug)} className="problem-hint-admin-card grid gap-3">
                <h3 className="font-semibold">{t.contentEditor.addHint}</h3>
                <HintSolutionField {...hintFieldProps} />
                <div className="grid gap-2">
                  <span className="text-sm font-medium">{t.contentEditor.hintMarkdown}</span>
                  <MarkdownEditor
                    name="bodyMarkdown"
                    minHeight="8rem"
                    draftKey={`problem:${problem.id}:new-hint`}
                    resetSignal={problem.hints.length}
                  />
                </div>
                <button type="submit" className="secondary">
                  {t.contentEditor.addHint}
                </button>
              </form>
            </section>
          )}

          {canTransferAttribution && (
            <ProblemAttributionTransferForm
              currentAuthor={{
                avatarBackground: problem.author.avatarBackground,
                avatarUrl: problem.author.avatarUrl,
                name: problem.author.displayName?.trim() || problem.author.profileSlug,
                profileSlug: problem.author.profileSlug
              }}
              labels={{
                title: t.contentEditor.transferAttribution,
                help: t.contentEditor.transferAttributionHelp,
                currentAuthor: t.contentEditor.currentAuthor,
                newAuthor: t.contentEditor.newAuthor,
                searchPlaceholder: t.contentEditor.searchNewAuthor,
                searching: t.contentEditor.searchingUsers,
                noUsersFound: t.contentEditor.noUsersFound,
                reason: t.contentEditor.transferReason,
                reasonPlaceholder: t.contentEditor.transferReasonPlaceholder,
                transfer: t.contentEditor.transferAttributionAction,
                transferring: t.contentEditor.transferringAttribution,
                confirm: t.contentEditor.confirmAttributionTransfer("{name}")
              }}
              problemId={problem.id}
            />
          )}
          {canDeleteCurrentProblem && (
            <section className="danger-zone mt-6">
              <div>
                <h2>{t.contentEditor.deleteProblem}</h2>
                <p>{t.contentEditor.deleteProblemHelp}</p>
              </div>
              <form action={deleteProblemAction.bind(null, problem.id)}>
                <DeleteProblemButton title={problem.title} />
              </form>
            </section>
          )}
        </div>
        {problem.translatedFromProblem && (
          <TranslationReferencePanel
            basedOnRevisionId={problem.translatedFromRevisionId}
            href={`/problems/${problem.translatedFromProblem.slug}`}
            idPrefix={`problem-${problem.id}-translation-source`}
            latestRevisionId={sourceRevisionId}
            markdown={problem.translatedFromProblem.bodyMarkdown}
          historyMarkdown={problem.translatedFromProblem.historyMarkdown}
            language={problem.translatedFromProblem.language}
            stale={staleTranslation}
            title={problem.translatedFromProblem.title}
          />
        )}
      </div>
    </ForestPageLayout>
  );
}
