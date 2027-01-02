import * as problemLinkReminder from "../lib/problem-link-reminder.ts";
import * as problemDomains from "../lib/problem-domains.ts";
import * as conceptDomains from "../lib/concept-domains.ts";
import * as conceptProofs from "../lib/concept-proofs.ts";
import * as additionalLinks from '../lib/additional-concept-links.ts';
import * as conceptLinkReferences from '../lib/concept-link-references.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as wikilinks from '../lib/wikilinks.ts';
import * as feedback from '../lib/form-feedback.ts';
import * as limits from '../lib/content-limits.ts';
import * as permissions from '../lib/permissions.ts';
import * as languages from '../lib/languages.ts';
import * as aliases from '../lib/concept-aliases.ts';
import * as titleGuard from '../lib/translation-title-guard.ts';
import * as contests from '../lib/problem-contests.ts';
import * as solutionVisibility from '../lib/problem-solution-visibility.ts';
import * as quality from '../lib/quality.ts';
import * as contentHistory from '../lib/content-history.ts';
import * as conceptRevisions from '../lib/concept-revisions.ts';

const require = createRequire(import.meta.url);
const redirectError = new Error('NEXT_REDIRECT');
function load(file, overrides = {}) {
  const modules = {
    '@/lib/problem-link-reminder': problemLinkReminder,
    '@/lib/concept-domains': conceptDomains,
    '@/lib/additional-concept-links': additionalLinks, './concept-link-references.ts': conceptLinkReferences,
    '@prisma/client': require('@prisma/client'), 'react/jsx-runtime': require('react/jsx-runtime'),
    '@/lib/wikilinks': wikilinks, '@/lib/form-feedback': feedback,
    '@/lib/content-limits': limits, '@/lib/permissions': permissions, '@/lib/languages': languages,
    '@/lib/problem-contests': contests,
    '@/lib/content-history': contentHistory, '@/lib/concept-proofs': conceptProofs,
    '@/lib/auth': { requireVerifiedUser: async () => ({ id: 1, role: 'OWNER' }), requireModerator: async () => ({ id: 1 }) },
    '@/lib/rate-limit': { assertRateLimit: async () => {}, isRateLimitError: e => e?.name === 'RateLimitError' },
    '@/lib/transaction-lock': { acquireTransactionLock: async () => {} },
    '@/lib/i18n/server': { getInterfaceLocale: async () => 'fr' },
    '@/lib/citation-draft-receipt': { acknowledgeCitationDraft: async () => {} },
    'next/cache': { revalidatePath() {} },
    'next/navigation': { redirect() { throw redirectError; } },
    ...overrides
  };
  const exports = {};
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
  } }).outputText;
  vm.runInNewContext(code, { exports, require: n => modules[n] ?? {}, Date, FormData });
  return exports;
}

test('problem and exercise edits preserve reviews; explicit downgrades and rollback keep their meaning', async () => {
  // Observe the real action's database write, stopping before unrelated notifications.
  const writeReached = new Error('write inspected');
  for (const isExercise of [false, true]) {
    for (const status of ['REVIEWED', 'UNREVIEWED', 'NEEDS_WORK']) {
      const current = {
        id: 7, authorId: 2, title: 'Old title', bodyMarkdown: 'Old statement', slug: 'old-title', language: 'fr',
        translationGroupId: 'g', version: 3, status: 'PUBLISHED', qualityStatus: status,
        reviewedById: status === 'REVIEWED' ? 9 : null, needsReviewAfterEdit: status === 'UNREVIEWED',
        difficulty: null, origin: 'Unknown', tags: [], spoilerTags: [], domains: [], styles: [], isExercise,
        translatedFromRevisionId: null, translatedFromProblemId: null
      };
      let written;
      const db = {
        problem: {
          findUnique: async () => current,
          updateMany: async ({ data }) => { written = { ...current, ...data }; throw writeReached; }
        },
        problemEditProposal: { findFirst: async () => ({ id: 4, proposerId: 3 }) },
        pageRevision: { findFirst: async () => ({ markdown: 'Historical statement', problemSnapshot: {
          ...current, title: 'Historical title', bodyMarkdown: 'Historical statement', qualityStatus: 'UNREVIEWED'
        } }) }
      };
      db.$transaction = callback => callback(db);
      const actions = load('lib/actions/problem-actions.ts', {
        '@/lib/db': { prisma: db }, '@/lib/quality': quality,
        '@/lib/problem-edit-access': { canPublishProblemEditForProblem: async () => true },
        '@/lib/problem-citations': { submittedProblemCitations: () => undefined },
        '@/lib/problem-citation-access': { canRevealProblemCitations: async () => true },
        '@/lib/problem-domains': problemDomains,
        '@/lib/problems': { parseProblemDifficulty: () => null },
        '@/lib/problem-styles': { parseProblemStyles: () => [] },
        '@/lib/problem-relations': { parseProblemRelationGroups: () => [] },
        '@/lib/problem-verification': { parseProblemVerificationMode: () => 'NONE' },
        '@/lib/markdown': { renderMarkdown: async text => text },
        '@/lib/content-slug': { renamedContentSlug: async () => 'new-title' },
        '@/lib/problem-revisions': {
          buildProblemRevisionSnapshot: problem => ({ ...problem, schemaVersion: 1 }),
          changedProblemSnapshotFields: (before, after) => ['title', 'bodyMarkdown', ...contentHistory.HISTORY_FIELDS].filter(key => before[key] !== after[key]),
          parseProblemRevisionSnapshot: snapshot => snapshot
        }
      });
      const data = new FormData();
      data.set('conceptLinkReminderSeen', '1');
      data.set('baseVersion', '3'); data.set('language', 'fr');
      data.set('historyMarkdown', 'Un contexte historique'); data.set('historyEnabled', 'on'); data.set('historySpoiler', 'on');
      if (isExercise) data.set('isExercise', 'on');
      for (const field of ['title', 'bodyMarkdown']) {
        data.set('title', current.title); data.set('bodyMarkdown', current.bodyMarkdown);
        data.set(field, `Corrected ${field}`);
        await assert.rejects(actions.updateProblemAction(7, { status: 'idle' }, data), error => error === writeReached);
        assert.equal(written[field], `Corrected ${field}`);
        assert.equal(written.historyMarkdown, 'Un contexte historique');
        assert.equal(written.historyEnabled, true); assert.equal(written.historySpoiler, true);
        assert.equal(written.qualityStatus, status);
        assert.equal(written.reviewedById, current.reviewedById);
        assert.equal(written.needsReviewAfterEdit, current.needsReviewAfterEdit);
      }
      data.set('approvedProposalId', '4');
      await assert.rejects(actions.updateProblemAction(7, { status: 'idle' }, data), error => error === writeReached);
      assert.equal(written.qualityStatus, status, 'accepting an edit proposal preserves the review');
      data.delete('approvedProposalId');
      if (status === 'REVIEWED') {
        data.set('qualityStatus', 'UNREVIEWED');
        await assert.rejects(actions.updateProblemAction(7, { status: 'idle' }, data), error => error === writeReached);
        assert.equal(written.qualityStatus, 'UNREVIEWED'); assert.equal(written.reviewedById, null);
      } else {
        data.set('qualityStatus', 'REVIEWED');
        await assert.rejects(actions.updateProblemAction(7, { status: 'idle' }, data), error => error === writeReached);
        assert.equal(written.qualityStatus, status, 'ordinary editing cannot grant a review');
      }
      await assert.rejects(actions.rollbackProblemRevisionAction(7, 1, 3), error => error === writeReached);
      assert.equal(written.title, 'Historical title');
      assert.equal(written.qualityStatus, status);
      assert.equal(written.reviewedById, current.reviewedById);
      assert.equal(written.needsReviewAfterEdit, current.needsReviewAfterEdit);
    }
  }
});

test('concept history is persisted by direct edits, proposed edits and rollback without invalidating review', async () => {
  const stop = new Error('inspected database write');
  const current = { id: 7, title: 'Concept', slug: 'concept', language: 'fr', translationGroupId: 'family',
    kind: 'DEFINITION', domainCode: 'other', status: 'REVIEWED', needsReviewAfterEdit: false, createdById: 2,
    updatedAt: new Date('2026-10-12'), bodyMarkdown: 'Definition', references: [], aliases: [], practiceExercises: [],
    libraryReferences: [], ...contentHistory.contentHistory() };
  let written, proposed;
  const restored = { ...conceptRevisions.buildConceptRevisionSnapshot(current), historyMarkdown: 'Old history', historyEnabled: true };
  const db = {
    concept: { findUnique: async () => current, update: async ({ data }) => { written = data; throw stop; } },
    pageRevision: { findFirst: async () => ({ markdown: 'Definition', conceptSnapshot: restored }) },
    conceptEditProposal: { findMany: async () => [], create: async ({ data }) => { proposed = data; throw stop; } }
  };
  db.$transaction = callback => callback(db);
  for (const publishes of [true, false]) {
    const actions = load('lib/actions/concept-actions.ts', {
      '@/lib/db': { prisma: db }, '@/lib/auth': { requireVerifiedUser: async () => ({ id: 1, role: 'OWNER', conceptGuideAcknowledgedAt: new Date() }) },
      '@/lib/concept-edit-access': { canPublishConceptEditForConcept: async () => publishes },
      '@/lib/concept-kinds': { parseConceptKind: () => 'DEFINITION' },
      '@/lib/domains': { parseDomainCode: () => 'other', coarseDomainForCode: () => 'OTHER' },
      '@/lib/concept-metadata': { parseAliases: () => [] },
      '@/lib/concept-citations': { submittedConceptCitations: () => undefined },
      '@/lib/concept-exercises': { parseConceptExerciseIds: () => [] },
      '@/lib/concept-revisions': conceptRevisions,
      '@/lib/problem-citations': { mergeProblemCitations: () => ({ merged: undefined, conflict: false }) },
      '@/lib/markdown': { renderMarkdown: async value => value },
      '@/lib/content-slug': { renamedContentSlug: async () => 'concept' }
    });
    const form = new FormData(); form.set('title', current.title); form.set('bodyMarkdown', current.bodyMarkdown);
    form.set('language', 'fr'); form.set('baseUpdatedAt', current.updatedAt.toISOString());
    form.set('historyMarkdown', 'New history'); form.set('historyEnabled', 'on');
    await assert.rejects(actions.updateConceptAction(7, form), e => e === stop);
    const saved = publishes ? { ...current, ...written } : proposed.snapshot;
    assert.equal(saved.historyMarkdown, 'New history'); assert.equal(saved.historyEnabled, true);
    assert.equal(saved.needsReviewAfterEdit, current.needsReviewAfterEdit);
    if (publishes) {
      await assert.rejects(actions.rollbackConceptRevisionAction(7, 1), e => e === stop);
      assert.equal(written.historyMarkdown, 'Old history'); assert.equal(written.historyEnabled, true);
      assert.equal(({ ...current, ...written }).needsReviewAfterEdit, current.needsReviewAfterEdit);
    }
  }
});

test('edit summaries accept 240 trimmed characters and reject excess inline for all three editors', async () => {
  assert.equal(feedback.parseEditSummary('  ' + 'x'.repeat(240) + '  '), 'x'.repeat(240));
  assert.equal(feedback.parseEditSummary(null), '');
  assert.throws(() => feedback.parseEditSummary('x'.repeat(241)), feedback.EditSummaryValidationError);
  const db = new Proxy({}, { get() { throw new Error('Unexpected database access'); } });
  const overrides = { '@/lib/db': { prisma: db } };
  const concept = load('lib/actions/concept-actions.ts', overrides);
  const problem = load('lib/actions/problem-actions.ts', overrides);
  const proof = load('lib/actions/proof-actions.ts', overrides);
  const data = new FormData(); data.set('editSummary', 'x'.repeat(241)); data.set('bodyMarkdown', 'Valid solution');
  for (const locale of ['fr', 'en']) {
    assert.match((await concept.updateConceptFormAction(1, locale, { error: '' }, data)).error, /240/);
    assert.match((await proof.updateProofFormAction(1, 'test', locale, { error: '' }, data)).error, /240/);
  }
  const result = await problem.updateProblemAction(1, { status: 'idle' }, data);
  assert.equal(result.status, 'invalid'); assert.match(result.error, /240/);
  assert.equal(data.get('editSummary').length, 241);
});

test('solution edits persist the optional reason atomically, skip no-ops and retain permission checks', async () => {
  let writes = 0, current = { id: 8, authorId: 1, translatedById: null, language: 'fr', bodyMarkdown: 'Before', problem: { slug: 'test', language: 'fr' } };
  const revisions = [], links = [];
  const db = {
    problemProof: { findUnique: async () => current, update: async ({ data }) => { writes++; current = { ...current, ...data }; } },
    pageRevision: { create: async ({ data }) => { revisions.push(data); } }
  };
  let inTransaction = false;
  db.$transaction = async callback => { inTransaction = true; try { return await callback(db); } finally { inTransaction = false; } };
  const actions = load('lib/actions/proof-actions.ts', {
    '@/lib/content-edit-notifications': { notifyContentEdit: async () => { assert.equal(inTransaction, true); } },
    '@/lib/user-display': { displayNameForUser: () => 'Editor' },
    '@/lib/db': { prisma: db }, '@/lib/markdown': { renderMarkdown: async text => text },
    '@/lib/internal-links': { syncInternalLinks: async (...args) => { assert.equal(inTransaction, true); links.push(args); } },
    '@/lib/translation-routing': { contentLanguageViewHref: () => '/problems/test' },
    '@/lib/permissions': { ...permissions, canEditSolution: (user, proof) => user.id === proof.authorId }
  });
  const data = new FormData(); data.set('bodyMarkdown', 'After'); data.set('language', 'fr'); data.set('editSummary', '  Fixed a sign  ');
  await assert.rejects(actions.updateProofFormAction(8, 'test', 'fr', { error: '' }, data), e => e === redirectError);
  assert.equal(writes, 1); assert.equal(revisions.length, 1); assert.equal(links.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(revisions[0])), { pageType: 'PROOF', pageId: 8, markdown: 'After', editedById: 1, editSummary: 'Fixed a sign' });
  await assert.rejects(actions.updateProofFormAction(8, 'test', 'fr', { error: '' }, data), e => e === redirectError);
  assert.equal(revisions.length, 1, 'unchanged text and language do not create phantom edits');
  data.set('bodyMarkdown', 'Another edit'); data.delete('editSummary');
  await assert.rejects(actions.updateProofFormAction(8, 'test', 'fr', { error: '' }, data), e => e === redirectError);
  assert.equal(revisions[1].editSummary, null);
  current.authorId = 9;
  await assert.rejects(actions.updateProofFormAction(8, 'test', 'fr', { error: '' }, data), /cannot edit/);
  assert.equal(writes, 2);
  for (const body of ['', 'x'.repeat(60001)]) {
    data.set('bodyMarkdown', body);
    assert.ok((await actions.updateProofFormAction(8, 'test', 'fr', { error: '' }, data)).error);
  }
  assert.equal(writes, 2);
});

test('solution history shows the editor’s avatar and keeps edit reasons behind the visibility check and out of the public feed', async () => {
  let reads = 0;
  const notFoundError = new Error('NOT_FOUND');
  const proof = { id: 8, language: 'fr', authorId: 1, translatedById: null,
    author: { username: 'author', profileSlug: 'author' }, comments: [], bodyMarkdown: 'A proof',
    problem: { id: 4, slug: 'test', title: 'Problem', status: 'PUBLISHED', verificationMode: 'SELF_CHECK' } };
  const shared = {
    '@/lib/auth': { getCurrentUser: async () => null },
    '@/lib/i18n/server': { getInterfaceLocale: async () => 'fr', getTranslations: async () => ({ problemDetail: {}, nav: {}, translations: {} }) }
  };
  const editor = { username: 'editor', displayName: 'Editor', avatarUrl: '/avatars/default/frog.svg', avatarBackground: 'mint' };
  const page = load('app/problems/[slug]/proofs/[proofId]/discussion/page.tsx', {
    ...shared,
    '@/components/DiscussionThread': load('components/DiscussionThread.tsx'),
    'next/navigation': { notFound() { throw notFoundError; } },
    '@/lib/content-slug-redirect': { redirectHistoricalContentSlug: async () => {} },
    '@/lib/problem-visibility': { canViewProblem: () => true },
    '@/lib/problem-solution-visibility': solutionVisibility,
    '@/lib/server-time-zone': { getRequestTimeZone: async () => 'Europe/Paris' },
    '@/lib/translated-markdown': { renderMarkdownCollectionForContentLanguage: async () => ['A proof'] },
    '@/lib/db': { prisma: { problemProof: { findFirst: async () => proof }, pageRevision: { findMany: async query => {
      reads++; assert.deepEqual(JSON.parse(JSON.stringify(query.where)), { pageType: 'PROOF', pageId: 8 });
      const editedBy = Object.fromEntries(Object.entries(editor).filter(([key]) => query.select.editedBy.select[key]));
      return [
        { id: 2, editSummary: 'Correction', editedBy, createdAt: new Date('2026-09-24') },
        { id: 1, editSummary: 'The answer is 42', editedBy: null, createdAt: new Date('2026-09-23') }
      ];
    } } } }
  }).default;
  const params = Promise.resolve({ slug: 'test', proofId: '8' });
  await assert.rejects(page({ params }), e => e === notFoundError);
  assert.equal(reads, 0, 'no edit reasons queried for a locked solution');
  proof.problem.verificationMode = 'NONE';
  const rendered = await page({ params });
  assert.equal(reads, 1); assert.match(JSON.stringify(rendered), /The answer is 42/);
  assert.ok(JSON.stringify(rendered).includes(JSON.stringify(editor)), 'pass the selected avatar and background to the editor’s UserName');
  const done = new Error('QUERY_CAPTURED');
  let where;
  const recent = load('app/recent-changes/page.tsx', { ...shared,
    '@/lib/db': { prisma: { pageRevision: { findMany: async query => { where = query.where; throw done; } } } }
  }).default;
  await assert.rejects(recent(), e => e === done);
  assert.deepEqual([...where.pageType.in], ['CONCEPT', 'PROBLEM']);
});

test('aliases, redirects and translations deduplicate after resolution while preserving distinct labels and missing targets', async () => {
  const fr = { id: 1, slug: 'nombre-premier', language: 'fr', translationGroupId: 'primes' };
  const en = { id: 2, slug: 'prime-number', language: 'en', translationGroupId: 'primes' };
  const rows = [];
  const db = {
    concept: { findMany: async ({ where }) => {
      const slug = where.OR[0].slug;
      return slug === 'prime-number' ? [en] : ['nombre-premier', 'premier'].includes(slug) ? [fr] : [];
    }, findFirst: async () => fr },
    conceptRedirect: { findUnique: async ({ where }) => where.sourceSlug === 'old-prime' ? { targetConcept: fr } : null },
    internalLink: { deleteMany: async () => { rows.length = 0; }, create: async ({ data }) => {
      assert.ok(!rows.some(row => row.targetSlug === data.targetSlug && row.label === data.label), 'Duplicate resolved link');
      rows.push(data);
    } }
  };
  const { syncInternalLinks } = load('lib/internal-links.ts', { '@/lib/db': { prisma: db } });
  const source = '[[nombre-premier|premier]] [[premier|premier]] [[prime-number|premier]] [[old-prime|premier]] [[nombre-premier|autre libellé]] [[missing|inconnu]]';
  for (const kind of ['CONCEPT', 'PROBLEM', 'PROOF']) {
    await syncInternalLinks(kind, 7, source, db, 'fr');
    assert.deepEqual(rows.map(r => [r.targetSlug, r.label, r.exists]), [
      ['nombre-premier', 'premier', true], ['nombre-premier', 'autre libellé', true], ['missing', 'inconnu', false]
    ]);
    await syncInternalLinks(kind, 7, source, db, 'fr');
    assert.equal(rows.length, 3);
  }
});

test('empty and overlong solutions return localized errors without database writes', async () => {
  const db = new Proxy({}, { get() { throw new Error('Unexpected database write'); } });
  const { createProofFormAction } = load('lib/actions/proof-actions.ts', { '@/lib/db': { prisma: db } });
  for (const locale of ['fr', 'en']) for (const body of ['', ' \n ', 'x'.repeat(60001)]) {
    const data = new FormData(); data.set('bodyMarkdown', body); data.set('language', 'fr');
    const result = await createProofFormAction(1, 'test', locale, { error: '' }, data);
    assert.match(result.error, body.length > 60000 ? /60[ ,]000/ : locale === 'fr' ? /Écrivez votre solution/ : /Write your solution/);
    assert.equal(data.get('bodyMarkdown'), body);
  }
});

test('proof form retains authentication and success redirects and does not hide unexpected failures', async () => {
  const data = new FormData(); data.set('bodyMarkdown', 'A valid proof'); data.set('language', 'fr');
  const anonymous = load('lib/actions/proof-actions.ts', { '@/lib/auth': { requireVerifiedUser: async () => { throw redirectError; } } });
  await assert.rejects(anonymous.createProofFormAction(1, 'test', 'fr', { error: '' }, data), e => e === redirectError);
  let written;
  const db = { problem: { findUnique: async () => ({ slug: 'test', language: 'fr' }) }, problemProof: { create: async ({ data }) => { written = data; return { id: 1 }; } } };
  db.$transaction = async callback => callback(db);
  const action = load('lib/actions/proof-actions.ts', {
    '@/lib/db': { prisma: db }, '@/lib/markdown': { renderMarkdown: async text => text },
    '@/lib/internal-links': { syncInternalLinks: async () => {} },
    '@/lib/achievements': { checkProofAchievements: async () => {} },
    '@/lib/notifications': { notifyProblemAuthor: async () => {} },
    '@/lib/user-display': { displayNameForUser: () => 'Author' },
    '@/lib/translation-routing': { contentLanguageViewHref: () => '/problems/test' }
  });
  await assert.rejects(action.createProofFormAction(1, 'test', 'fr', { error: '' }, data), e => e === redirectError);
  assert.equal(written.bodyMarkdown, 'A valid proof');
  db.problem.findUnique = async () => { throw new Error('Unexpected database failure'); };
  await assert.rejects(action.createProofFormAction(1, 'test', 'fr', { error: '' }, data), /Unexpected database failure/);
});

test('review status guard and stale-form feedback agree; no invalid review is written', async () => {
  for (const status of ['STUB', 'MISSING', 'CONTROVERSIAL', 'USABLE', 'REVIEWED', 'EXCELLENT']) {
    assert.equal(feedback.conceptStatusAllowsReview(status), ['USABLE', 'REVIEWED', 'EXCELLENT'].includes(status));
    if (feedback.conceptStatusAllowsReview(status)) continue;
    const db = { concept: { findUnique: async () => ({ id: 7, translationGroupId: 'family', status, createdById: 2, needsReviewAfterEdit: true }) } };
    db.$transaction = async callback => callback(db);
    const { markConceptReviewedFormAction } = load('lib/actions/concept-actions.ts', { '@/lib/db': { prisma: db } });
    for (const locale of ['fr', 'en']) {
      const result = await markConceptReviewedFormAction(7, locale, { error: '' }, new FormData());
      assert.match(result.error, locale === 'fr' ? /d’abord être marqué comme utilisable/ : /first be marked usable/);
    }
  }
});

test('recent users page marks notifications read without revalidating during rendering', async () => {
  let marked = false;
  const { default: page } = load('app/users/recent/page.tsx', {
    '@/lib/db': { prisma: { user: { findMany: async () => [] } } },
    '@/lib/i18n/server': { getInterfaceLocale: async () => 'fr', getTranslations: async () => ({ users: { recentRegistrations: { count: () => '', joined: x => x } } }) },
    '@/lib/server-time-zone': { getRequestTimeZone: async () => 'Europe/Paris' },
    '@/lib/user-registration-summary': { RECENT_USER_REGISTRATION_DAYS: 7, USER_REGISTRATION_SUMMARY_HREF: '/users/recent' },
    '@/lib/notification-lifecycle': { markNotificationsReadForHref: async (_userId, _href, _type, options) => { assert.ok(!options?.revalidate); marked = true; } }
  });
  await page();
  assert.equal(marked, true);
});

test('alias namespace conflicts are recoverable validation errors and never replace existing aliases', async () => {
  for (const conflict of ['canonical', 'redirect', 'alias']) {
    let writes = 0;
    const db = {
      concept: { findUnique: async () => ({ slug: 'new-concept', translationGroupId: 'new-family' }), findFirst: async () => conflict === 'canonical' ? { title: 'Sphere' } : null },
      conceptRedirect: { findFirst: async () => conflict === 'redirect' ? { sourceTitle: 'Sphere' } : null },
      conceptAlias: {
        findFirst: async () => conflict === 'alias' ? { alias: 'sphere', concept: { title: 'Sphere' } } : null,
        deleteMany: async () => { writes++; }, createMany: async () => { writes++; }
      }
    };
    const { syncConceptAliases } = load('lib/concept-metadata.ts', { '@/lib/db': { prisma: db }, '@/lib/concept-aliases': aliases });
    await assert.rejects(syncConceptAliases(7, aliases.parseAliases('sphere'), db), error => {
      assert.ok(error instanceof feedback.ConceptAliasConflictError);
      assert.equal(error.conceptTitle, 'Sphere');
      return true;
    });
    assert.equal(writes, 0);
  }
});

test('concept creation and editing explain alias conflicts in both languages while preserving redirects and unexpected failures', async () => {
  for (const locale of ['fr', 'en']) {
    let failure = new feedback.ConceptAliasConflictError('Sphere');
    const db = { $transaction: async () => { throw failure; }, concept: { findUnique: async () => { throw failure; } } };
    const actions = load('lib/actions/concept-actions.ts', {
      '@/lib/db': { prisma: db }, '@/lib/auth': { requireVerifiedUser: async () => ({ id: 1, role: 'OWNER', conceptGuideAcknowledgedAt: new Date() }) },
      '@/lib/i18n/server': { getInterfaceLocale: async () => locale },
      '@/lib/creation-submission': { creationSubmissionKey: () => null },
      '@/lib/concept-kinds': { parseConceptKind: () => 'DEFINITION' },
      '@/lib/domains': { parseDomainCode: () => 'GEOMETRY', coarseDomainForCode: () => 'GEOMETRY' },
      '@/lib/concept-metadata': { ...aliases, parseReferences: () => [] },
      '@/lib/concept-citations': { submittedConceptCitations: () => null },
      '@/lib/translation-link-warning': { translationLinkOverrideRequested: () => false },
      '@/lib/translation-title-guard': titleGuard,
      '@/lib/internal-links': { TranslationWikiLinksPreservedError: class extends Error {} },
      '@/lib/slug': { ensureSlug: value => value }, '@/lib/markdown': { renderMarkdown: async value => value }
    });
    const data = new FormData(); data.set('title', 'A new concept'); data.set('aliases', 'Sphere'); data.set('language', 'fr'); data.set('bodyMarkdown', 'Keep my $x^2$ draft.');
    const missing = await actions.createConceptFormAction({ error: null }, data);
    assert.equal(missing.errorKind, 'domain');
    data.set('domains', 'geometry');
    const created = await actions.createConceptFormAction({ error: null }, data);
    assert.equal(created.errorKind, 'alias-conflict');
    const edited = await actions.updateConceptFormAction(7, locale, { error: '' }, data);
    for (const result of [created, edited]) {
      assert.match(result.error, /Sphere/);
      assert.match(result.error, locale === 'fr' ? /Retirez ou modifiez/ : /Remove or change/);
    }
    assert.equal(data.get('aliases'), 'Sphere'); assert.equal(data.get('bodyMarkdown'), 'Keep my $x^2$ draft.');
    for (const error of [redirectError, new Error('Database unavailable')]) {
      failure = error;
      await assert.rejects(actions.createConceptFormAction({ error: null }, data), e => e === error);
      await assert.rejects(actions.updateConceptFormAction(7, locale, { error: '' }, data), e => e === error);
    }
  }
});


test('comment creation, editing and deletion accept only the current problem or its own historical URLs', async () => {
  let deleted = false, authorId = 1;
  const writes = [], invalidations = [], redirects = [];
  const matches = where => where.OR.some(condition => condition.slug === 'current' || condition.slugRedirects?.some.sourceSlug === 'old');
  const problem = { slug: 'current', title: 'Current' };
  const comment = { id: 70, authorId: 1, proofId: 125, proof: { problem } };
  const actions = load('lib/actions/proof-actions.ts', {
    '@/lib/db': { prisma: {
      problemProof: { findFirst: async ({where}) => where.id === 125 && matches(where.problem) ? {authorId: 2, translatedById: null, problem} : null },
      proofComment: {
        findFirst: async ({where}) => where.id === 70 && !deleted && matches(where.proof.problem) ? {...comment, authorId} : null,
        create: async ({data}) => { writes.push(data); return {id: 71}; },
        update: async ({where, data}) => { assert.equal(where.id, 70); writes.push(data); }
      }
    } },
    '@/lib/markdown': {renderMarkdown: async text => text},
    '@/lib/discussion-follows': {notifyDiscussionFollowers: async input => {assert.ok(input.href.startsWith('/problems/current/'));}},
    '@/lib/discussion-replies': {resolveDiscussionReply: async (_target, value) => { assert.equal(value, null); return null; }},
    '@/lib/user-display': {displayNameForUser: () => 'Editor'},
    'next/cache': {revalidatePath: path => invalidations.push(path)},
    'next/navigation': {redirect: path => {redirects.push(path); throw redirectError;}}
  });
  const data = new FormData(); data.set('bodyMarkdown', 'Corrected'); data.set('language', 'fr');
  await assert.rejects(actions.createProofCommentAction(125, 'old', data), e => e === redirectError);
  await assert.rejects(actions.updateProofCommentAction(70, 'old', data), e => e === redirectError);
  await assert.rejects(actions.deleteProofCommentAction(70, 'old'), e => e === redirectError);
  assert.equal(writes.length, 3);
  assert.ok(redirects.every(path => path.startsWith('/problems/current/proofs/125/discussion')));
  assert.ok(invalidations.every(path => path.startsWith('/problems/current')));
  await actions.updateProofCommentAction(70, 'current', data);
  assert.equal(writes.length, 4);
  for (const action of [() => actions.createProofCommentAction(125, 'unrelated', data), () => actions.updateProofCommentAction(70, 'unrelated', data), () => actions.deleteProofCommentAction(70, 'unrelated')]) {
    await assert.rejects(action, /not found/);
  }
  authorId = 2;
  await assert.rejects(actions.updateProofCommentAction(70, 'old', data), /cannot edit/);
  await assert.rejects(actions.deleteProofCommentAction(70, 'old'), /cannot delete/);
  deleted = true;
  await assert.rejects(actions.updateProofCommentAction(70, 'old', data), /not found/);
  assert.equal(writes.length, 4);
});

test('invalid registration fields return existing form feedback and never create an account', async () => {
  let registrations = 0, verifications = 0;
  const redirects = [];
  const actions = load('lib/actions/auth-actions.ts', {
    '@/lib/auth': {registerUser: async () => {registrations++; return {id: 9};}},
    '@/lib/oauth-utils': {safeReturnTo: () => '/problems'},
    '@/lib/request-context': {currentClientAddress: async () => 'test'},
    '@/lib/email-verification': {createAndSendEmailVerification: async () => {verifications++; return {sent: true};}},
    'next/navigation': {redirect: path => {redirects.push(path); throw redirectError;}}
  });
  for (const [name, length] of [['displayName',81], ['email',321], ['password',513]]) {
    const data = new FormData(); data.set('displayName','Name');data.set('email','user@example.org');data.set('password','Valid password');data.set(name,'x'.repeat(length));
    await assert.rejects(actions.registerAction(data), e => e === redirectError);
    assert.equal(redirects.at(-1), '/login?registerError=invalid&returnTo=%2Fproblems');
  }
  assert.equal(registrations,0);assert.equal(verifications,0);
  const valid = new FormData();valid.set('displayName','Name');valid.set('email','user@example.org');valid.set('password','Valid password');
  await assert.rejects(actions.registerAction(valid), e => e === redirectError);
  assert.equal(registrations,1);assert.equal(verifications,1);assert.equal(redirects.at(-1),'/problems');
});
