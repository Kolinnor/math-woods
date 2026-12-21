import assert from 'node:assert/strict';
import { randomBytes, pbkdf2Sync } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import nextEnv from '@next/env';
import { PrismaClient } from '@prisma/client';
import { chromium, webkit, expect } from '@playwright/test';

nextEnv.loadEnvConfig(process.cwd(), true);
const base = process.env.PROBLEM_LIST_TEST_BASE_URL ?? 'http://127.0.0.1:3000';
if (![base, process.env.DATABASE_URL].every(url => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))) {
  throw Error('Local server and database required');
}
const db = new PrismaClient();
const prefix = `in-progress-${Date.now()}`;
const password = randomBytes(24).toString('hex');
const salt = randomBytes(16).toString('hex');
const passwordHash = `pbkdf2:210000:${salt}:${pbkdf2Sync(password, salt, 210000, 32, 'sha256').toString('hex')}`;
const users = [];
const now = Date.now();
const output = 'runtime/problem-in-progress';
mkdirSync(output, { recursive: true });

async function openPage(page, url, options) {
  // Finish Next.js prefetches before forcibly replacing the document: WebKit
  // otherwise reports their cancellation as a page error during rapid test navigation.
  // Keep the pageerror assertion below strict for all actual application errors.
  await page.waitForLoadState('networkidle');
  return page.goto(url, options);
}

try {
  for (const name of ['author', 'chromium', 'webkit', 'empty']) {
    users.push(await db.user.create({ data: {
      username: `${prefix}-${name}`, profileSlug: `${prefix}-${name}`, displayName: `Liste ${name}`,
      role: 'USER', passwordHash, emailVerifiedAt: new Date(), createdAt: new Date(now - 86400000)
    } }));
  }
  const author = users[0];
  const createProblem = (suffix, data = {}) => db.problem.create({ data: {
    slug: `${prefix}-${suffix}`, title: `Liste ${suffix}`, language: 'fr',
    bodyMarkdown: 'Un énoncé de test.', bodyHtml: '<p>Un énoncé de test.</p>',
    authorId: author.id, status: 'PUBLISHED', listed: true, qualityStatus: 'REVIEWED',
    ...data
  } });
  const entries = [];
  for (let index = 0; index < 20; index++) entries.push(await createProblem(`activité ${index}`, {
    slug: `${prefix}-activity-${index}`, isExercise: index === 0,
    qualityStatus: index === 1 ? 'UNREVIEWED' : 'REVIEWED',
    createdAt: new Date(now - (25 - index) * 86400000),
    reviewedAt: index === 1 ? null : new Date(now - (index === 3 ? 0 : 1) * 86400000),
    ...(index === 1 ? { domain: 'TOPOLOGY', domains: { create: { domain: 'TOPOLOGY', mscCode: 'TOPOLOGY', spoiler: true } } } : {})
  }));
  const translation = await createProblem('translation', {
    language: 'en', translationGroupId: entries[2].translationGroupId, translatedFromProblemId: entries[2].id
  });
  const solved = await createProblem('solved');
  const solvedTranslation = await createProblem('solved-translation', {
    language: 'en', translationGroupId: solved.translationGroupId, translatedFromProblemId: solved.id
  });
  const hidden = await createProblem('unlisted', { listed: false });
  const draft = await createProblem('draft', { status: 'DRAFT' });
  await createProblem('not-started');
  const otherUserOnly = await createProblem('other-user');
  const announcement = await db.announcement.create({ data: {
    title: prefix, bodyMarkdown: 'Test local', bodyHtml: '<p>Test local</p>', createdById: author.id
  } });
  const makeAttempt = (userId, problemId, status = 'STARTED', updatedAt = new Date(now)) => ({
    userId, problemId, status, updatedAt, discussionUnlockAt: new Date(now)
  });
  await db.problemAttempt.create({ data: makeAttempt(author.id, otherUserOnly.id) });
  for (const [index, engine] of [chromium, webkit].entries()) {
    if (process.env.PROBLEM_LIST_TEST_ENGINE && process.env.PROBLEM_LIST_TEST_ENGINE !== engine.name()) continue;
    const reader = users[index + 1];
    await db.problemAttempt.createMany({ data: [
      ...entries.map((problem, i) => makeAttempt(reader.id, problem.id,
        i === 1 ? 'BLOCKED' : i === 2 ? 'REVIEW_LATER' : 'STARTED', new Date(now - i * 60000))),
      makeAttempt(reader.id, translation.id, 'STARTED', new Date(now - 90000)),
      makeAttempt(reader.id, solved.id), makeAttempt(reader.id, solvedTranslation.id, 'SOLVED'),
      makeAttempt(reader.id, hidden.id), makeAttempt(reader.id, draft.id)
    ] });
    const browser = await engine.launch({ headless: true });
    const contexts = [];
    const errors = [];
    try {
      async function signIn(user, returnTo = '/') {
        const context = await browser.newContext({ viewport: { width: 1365, height: 900 }, ignoreHTTPSErrors: true });
        contexts.push(context);
        await context.addCookies([
          { name: 'math-woods-language', value: 'fr', url: base },
          { name: `math-woods-problem-types-${user.id}`, value: 'problem', url: base }
        ]);
        const page = await context.newPage();
        page.setDefaultTimeout(30000);
        page.on('pageerror', error => errors.push(error.message));
        await openPage(page, `${base}/login?returnTo=${encodeURIComponent(returnTo)}`, { timeout: 120000 });
        const form = page.locator('form').filter({ has: page.locator('input[name="identifier"]') });
        await form.locator('input[name="identifier"]').fill(user.username);
        await form.locator('input[name="password"]').fill(password);
        await Promise.all([
          page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 120000 }),
          form.locator('button[type="submit"]').click()
        ]);
        return page;
      }
      const page = await signIn(reader);
      const personalButton = page.locator('.home-in-progress-button');
      await expect(personalButton).toHaveText('Ma liste de problèmes en cours');
      await expect(page.locator('.home-announcements-button')).toBeVisible();
      await expect(page.locator('.home-announcement-badge')).toBeVisible();
      for (const width of [320, 390, 768, 1024, 1365]) {
        await page.setViewportSize({ width, height: 900 });
        const layout = await personalButton.evaluate(button => {
          const withButton = document.documentElement.scrollWidth;
          button.style.display = 'none';
          const withoutButton = document.documentElement.scrollWidth;
          button.style.removeProperty('display');
          return { withButton, withoutButton };
        });
        // The existing navigation header can overflow at tablet widths; the new shortcut must not add overflow.
        assert.ok(layout.withButton <= Math.max(width, layout.withoutButton) + 1, `shortcut fits ${width}px`);
        const bounds = await personalButton.boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
        const heroBounds = await page.locator('.home-hero-member').boundingBox();
        const announcementsBounds = await page.locator('.home-announcements-button').boundingBox();
        assert.ok(announcementsBounds.y + announcementsBounds.height <= heroBounds.y + heroBounds.height + 1, 'announcements stay inside the hero');
        if (width === 320 || width === 390 || width === 1365) await page.screenshot({ path: `${output}/${engine.name()}-home-${width}.png` });
      }
      await personalButton.click();
      await expect(page.locator('.problems-hero h1')).toHaveText('Ma liste de problèmes en cours');
      const rows = page.locator('.problem-ledger-row');
      await expect(rows).toHaveCount(14);
      await expect(page.locator('.result-summary')).toHaveText('20 problèmes et exercices affichés');
      await expect(page.locator('input[name="contentType"][value="exercise"]')).toBeChecked();
      await expect(page.locator('.problems-recommendations')).toHaveCount(0);
      await expect(page.locator('.problems-ledger-sort select')).toHaveValue('recentActivity');
      await expect(rows.first()).toContainText(entries[0].title);
      await expect(rows.nth(1)).toContainText(entries[1].title);
      await expect(rows.nth(1)).not.toContainText('Topologie');
      await expect(rows.nth(2)).toContainText(entries[2].title);
      assert.equal((await page.context().cookies()).find(cookie => cookie.name === `math-woods-problem-types-${reader.id}`).value, 'problem');
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'the personal list fits mobile');
      await page.screenshot({ path: `${output}/${engine.name()}-list-mobile.png`, fullPage: true });
      await page.setViewportSize({ width: 1365, height: 900 });
      await page.locator('.pagination a[href*="page=2"]').first().click();
      await expect(rows).toHaveCount(6);
      await expect(rows.first()).toContainText(entries[14].title);
      await page.locator('.problems-ledger-sort select').selectOption('newest');
      await expect(rows.first()).toContainText(entries[2].title); // the newest translation is part of this family
      await page.locator('.pagination a[href*="page=2"]').first().click();
      await expect(rows).toHaveCount(6);
      assert.equal(new URL(page.url()).searchParams.get('sort'), 'newest');
      await expect(page.locator('.problems-ledger-sort select')).toHaveValue('newest');
      await openPage(page, `${base}/problems?progress=inProgress&contentType=exercise`);
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText(entries[0].title);
      await openPage(page, `${base}/problems?author=${encodeURIComponent(author.username)}`);
      await expect(page.locator('.problems-ledger-sort select')).toHaveValue('reviewed');
      await expect(rows.first()).toContainText(entries[3].title);
      await expect(page.locator('input[name="contentType"][value="exercise"]')).not.toBeChecked();
      await expect(rows.locator(`a[href="/problems/${entries[1].slug}"], a[href^="/problems/${entries[1].slug}?"]`)).toHaveCount(0); // normal quality default stays intact
      await openPage(page, `${base}/problems?progress=inProgress`);
      await expect(rows).toHaveCount(14);
      const solveResponse = page.waitForResponse(response => response.url().includes(`/api/problems/${entries[0].id}/browser-state`) && response.request().method() === 'PATCH');
      await rows.first().locator('button.problem-ledger-check').click();
      assert.equal((await solveResponse).status(), 200);
      await expect(rows.first().locator('button.problem-ledger-check')).toHaveAttribute('aria-pressed', 'true');
      await expect(rows.first().locator('button.problem-ledger-check')).toBeEnabled();
      await page.waitForLoadState('networkidle');
      await page.reload();
      await expect(page.locator('.result-summary')).toHaveText('19 problèmes et exercices affichés');
      await expect(rows.first()).toContainText(entries[1].title);
      await db.user.update({ where: { id: reader.id }, data: { lastSeenAnnouncementAt: new Date() } });
      await openPage(page, base);
      await expect(personalButton).toBeVisible();
      await expect(page.locator('.home-announcements-button')).toBeVisible();
      await expect(page.locator('.home-announcement-badge')).toHaveCount(0);
      const empty = await signIn(users[3], '/problems?progress=inProgress');
      await expect(empty.locator('.problem-ledger-row')).toHaveCount(0);
      await expect(empty.locator('.empty-state')).toContainText("Vous n'avez pas encore");
      const guest = await browser.newPage({ ignoreHTTPSErrors: true });
      await guest.goto(`${base}/problems?progress=inProgress`);
      await expect(guest.locator('.problems-ledger-sort select')).toHaveValue('reviewed');
      await expect(guest.locator('select[name="progress"]')).toHaveCount(0);
      await expect(guest.locator('.problems-hero h1')).not.toHaveText('Ma liste de problèmes en cours');
      await guest.close();
      assert.deepEqual(errors, []);
      console.log(`PASS ${engine.name()}: home with/without news, responsive layout, exercises, activity ordering, translations, pagination, privacy, quality, spoilers and solve action`);
    } catch (error) {
      console.error(engine.name(), errors);
      for (const [i, context] of contexts.entries()) for (const page of context.pages()) {
        console.error(page.url(), (await page.locator('body').innerText()).slice(0, 1200));
        await page.screenshot({ path: `${output}/failure-${engine.name()}-${i}.png` });
      }
      throw error;
    } finally {
      for (const context of contexts) await context.close();
      await browser.close();
    }
  }
} finally {
  if (users.length) {
    await db.problem.deleteMany({ where: { authorId: users[0].id } });
    await db.announcement.deleteMany({ where: { createdById: users[0].id } });
    await db.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
  }
  await db.$disconnect();
}
