import assert from 'node:assert/strict';
import { randomBytes, pbkdf2Sync } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import nextEnv from '@next/env';
import { PrismaClient } from '@prisma/client';
import { chromium, webkit, expect } from '@playwright/test';

// For WebKit, run an optimized local server over HTTPS (secure session cookies).
nextEnv.loadEnvConfig(process.cwd(), true);
const base = process.env.PROBLEM_LIST_TEST_BASE_URL ?? 'http://127.0.0.1:3000';
if (![base, process.env.DATABASE_URL].every(url => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))) throw Error('Localhost only');
const db = new PrismaClient(), prefix = `shortcuts-${Date.now()}`, users = [];
const password = randomBytes(24).toString('hex'), salt = randomBytes(16).toString('hex');
const passwordHash = `pbkdf2:210000:${salt}:${pbkdf2Sync(password, salt, 210000, 32, 'sha256').toString('hex')}`;
const now = Date.now(), output = 'runtime/pr32';
mkdirSync(output, { recursive: true });
try {
  for (const name of ['author', 'chromium', 'webkit', 'empty']) users.push(await db.user.create({ data: {
    username: `${prefix}-${name}`, profileSlug: `${prefix}-${name}`, displayName: `Onglets ${name}`,
    role: 'USER', passwordHash, emailVerifiedAt: new Date(), mathLevel: 'UNDERGRAD'
  } }));
  const author = users[0];
  const createProblem = (suffix, data = {}) => db.problem.create({ data: {
    slug: `${prefix}-${suffix}`, title: `Onglet ${suffix}`, language: 'fr', authorId: author.id,
    bodyMarkdown: 'Un calcul : $x^2 + y^2$.', bodyHtml: '<p>Ancien HTML</p>',
    status: 'PUBLISHED', listed: true, qualityStatus: 'REVIEWED', difficulty: 38, ...data
  } });
  const entries = [];
  for (let i = 0; i < 65; i++) entries.push(await createProblem(String(i).padStart(2, '0'), {
    createdAt: new Date(now - (80 - i) * 86400000), isExercise: i === 1,
    ...(i === 0 ? { domain: 'TOPOLOGY', domains: { create: { domain: 'TOPOLOGY', mscCode: 'TOPOLOGY', spoiler: true } } } : {}),
    ...(i === 4 ? { verificationMode: 'AUTHOR_REVIEW' } : {}),
    ...(i === 5 ? { isConjecture: true } : {})
  }));
  const translation = await createProblem('translation', { language: 'en', translationGroupId: entries[0].translationGroupId, translatedFromProblemId: entries[0].id });
  const solved = await createProblem('solved');
  const solvedTranslation = await createProblem('solved-unlisted', { language: 'en', listed: false, translationGroupId: solved.translationGroupId, translatedFromProblemId: solved.id });
  const hidden = await createProblem('hidden', { listed: false });
  const draft = await createProblem('draft', { status: 'DRAFT' });
  await createProblem('not-started');
  const attempt = (userId, problemId, status = 'STARTED', updatedAt = new Date(now)) => ({ userId, problemId, status, updatedAt, discussionUnlockAt: new Date(now) });

  for (const [index, engine] of [chromium, webkit].entries()) {
    if (process.env.PROBLEM_LIST_TEST_ENGINE && process.env.PROBLEM_LIST_TEST_ENGINE !== engine.name()) continue;
    const reader = users[index + 1];
    const own = await createProblem(`own-${index}`, { authorId: reader.id });
    await db.problemAttempt.createMany({ data: [
      ...entries.map((problem, i) => attempt(reader.id, problem.id, i === 2 ? 'BLOCKED' : i === 3 ? 'REVIEW_LATER' : 'STARTED', new Date(now - i * 60000))),
      attempt(reader.id, translation.id), attempt(reader.id, solved.id), attempt(reader.id, solvedTranslation.id, 'SOLVED'),
      attempt(reader.id, hidden.id), attempt(reader.id, draft.id), attempt(reader.id, own.id, 'STARTED', new Date(now - 70 * 60000))
    ] });
    const browser = await engine.launch({ headless: true }), contexts = [], errors = [];
    try {
      async function login(user, returnTo) {
        const context = await browser.newContext({ viewport: { width: 1365, height: 900 }, ignoreHTTPSErrors: true }); contexts.push(context);
        await context.addCookies([{ name: 'math-woods-language', value: 'fr', url: base }]);
        const page = await context.newPage(); page.setDefaultTimeout(30000);
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`${base}/login?returnTo=${encodeURIComponent(returnTo)}`, { timeout: 120000 });
        const form = page.locator('form').filter({ has: page.locator('input[name="identifier"]') });
        await form.locator('[name="identifier"]').fill(user.username);
        await form.locator('[name="password"]').fill(password);
        await Promise.all([page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 120000 }), form.locator('button[type="submit"]').click()]);
        return page;
      }
      const catalogue = `/problems?author=${author.username}&contentType=problem&contentType=exercise&sort=oldest`;
      const page = await login(reader, catalogue);
      const inProgressRequests = [];
      page.on('request', request => { if (request.url().includes('/api/problems/in-progress') && !request.url().includes('countOnly')) inProgressRequests.push(request.url()); });
      const tab = page.getByRole('tab', { name: /^Problèmes en cours/ });
      await expect(tab).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Recommandés pour vous' })).toHaveAttribute('aria-selected', 'true');
      await page.waitForTimeout(350);
      assert.equal(inProgressRequests.length, 0, 'the hidden reader must not fetch statements');
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('66');

      const response = await page.request.get(`${base}/api/problems/in-progress?limit=50`);
      assert.equal(response.status(), 200);
      assert.match(response.headers()['cache-control'], /no-store/);
      const data = await response.json();
      assert.equal(data.total, 66); assert.equal(data.items.length, 50); assert.equal(data.items[0].domain, '');
      assert.match(data.items[0].bodyHtml, /katex/);
      assert.equal((await page.request.get(`${base}/api/problems/in-progress?offset=-1`)).status(), 400);
      await tab.click();
      const panel = page.locator('#problems-shortcut-in-progress'), readerBox = panel.locator('.in-progress-reader');
      const buttons = panel.locator('[data-in-progress-item]');
      await expect(buttons).toHaveCount(10);
      await expect(panel.locator('.recommendation-reader-panel .katex')).toBeVisible();
      await expect(panel.locator('header p')).not.toContainText('Topologie');
      const choose = async i => { await buttons.filter({ hasText: entries[i].title }).click(); await expect(panel.locator('h3')).toHaveText(entries[i].title); };
      const row = page.locator('.problem-ledger-row').filter({ has: page.locator(`a[href="/problems/${entries[0].slug}"], a[href^="/problems/${entries[0].slug}?"]`) });
      const like = panel.locator('button.in-progress-action.is-like'), rowLike = row.locator('button.problem-favorite-count');
      const initialFavoriteCount = Number(await rowLike.innerText());
      await like.click();
      await expect(like).toHaveAttribute('aria-pressed', 'true');
      await expect(rowLike).toHaveAttribute('aria-pressed', 'true');
      await expect(rowLike).toHaveText(String(initialFavoriteCount + 1));
      await rowLike.click();
      await expect(like).toHaveAttribute('aria-pressed', 'false');
      await expect(rowLike).toHaveText(String(initialFavoriteCount));

      let releaseMutation;
      const mutationUrl = `**/api/problems/${entries[0].id}/browser-state`;
      await page.route(mutationUrl, async route => { await new Promise(resolve => { releaseMutation = resolve; }); await route.continue(); });
      await like.click();
      await expect.poll(() => Boolean(releaseMutation)).toBe(true);
      await expect(rowLike).toBeDisabled();
      releaseMutation();
      await expect(rowLike).toHaveText(String(initialFavoriteCount + 1));
      await expect(rowLike).toBeEnabled();
      await page.unroute(mutationUrl);
      await page.route(mutationUrl, route => route.fulfill({ status: 503, body: 'Test failure' }), { times: 1 });
      await like.click();
      await expect(panel.getByRole('alert')).toBeVisible();
      await expect(like).toHaveAttribute('aria-pressed', 'true');
      await expect(rowLike).toHaveText(String(initialFavoriteCount + 1));
      await page.unroute(mutationUrl);

      const solve = panel.locator('button.in-progress-action.is-solve');
      await solve.click();
      await expect(row.locator('button.problem-ledger-check')).toHaveAttribute('aria-pressed', 'true');
      await expect(buttons.filter({ hasText: entries[0].title })).toHaveClass(/is-solved/);
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('65');
      await row.locator('button.problem-ledger-check').click();
      await expect(solve).toHaveAttribute('aria-pressed', 'false');
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('66');
      await expect(readerBox).toHaveAttribute('aria-busy', 'false');
      const remove = panel.locator('button.in-progress-action.is-remove');
      await remove.click();
      await expect(row.locator('button.problem-ledger-attempt')).toHaveCount(0);
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('65');
      await expect(remove).toHaveAttribute('aria-pressed', 'true');
      await remove.click();
      await expect(row.locator('button.problem-ledger-attempt')).toHaveCount(1);
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('66');
      await expect(readerBox).toHaveAttribute('aria-busy', 'false');
      await choose(2);
      await remove.click();
      await expect(remove).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => db.problemAttempt.count({ where: { userId: reader.id, problemId: entries[2].id } })).toBe(0);
      await remove.click();
      await expect(remove).toHaveAttribute('aria-pressed', 'false');
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('66');
      await expect(readerBox).toHaveAttribute('aria-busy', 'false');
      await choose(4);
      await expect(panel.locator('a.in-progress-action.is-solve')).toHaveAttribute('href', /#problem-verification/);
      assert.equal((await page.request.patch(`${base}/api/problems/${entries[4].id}/browser-state`, { data: { operation: 'solve' } })).status(), 409);
      await choose(5);
      await expect(panel.locator('.in-progress-action.is-solve')).toHaveCount(0);
      assert.equal((await page.request.patch(`${base}/api/problems/${entries[5].id}/browser-state`, { data: { operation: 'solve' } })).status(), 409);

      for (let n = 0; n < 10 && await buttons.count() < 66; n++) {
        const previous = await buttons.count();
        await panel.locator('.in-progress-reader-list').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await expect.poll(() => buttons.count()).toBeGreaterThan(previous);
      }
      await expect(buttons).toHaveCount(66);
      await buttons.filter({ hasText: own.title }).click();
      await expect(panel.locator('.in-progress-action.is-like')).toHaveCount(0);
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      await expect(readerBox).toHaveAttribute('aria-busy', 'false');
      await expect(buttons).toHaveCount(66);
      assert.equal(new Set(await buttons.locator('strong').allTextContents()).size, 66, 'refresh preserves all loaded families without duplicates');
      await choose(0);
      for (const width of [320, 390, 768, 1365]) {
        await page.setViewportSize({ width, height: 900 });
        const bounds = await page.locator('.problems-shortcuts').boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, `tabs fit ${width}px`);
        const open = await panel.locator('footer a').boundingBox(), actions = await panel.locator('.in-progress-reader-actions').boundingBox();
        assert.ok(open.x + open.width <= actions.x + 1 || open.y + open.height <= actions.y || actions.y + actions.height <= open.y, 'open button and actions do not overlap');
        if (width === 390 || width === 1365) await page.locator('.problems-shortcuts').screenshot({ path: `${output}/${engine.name()}-${width}.png` });
      }
      await tab.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByRole('tab', { name: 'Recommandés pour vous' })).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('ArrowRight');
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(panel.getByRole('link', { name: 'Voir toute ma liste' })).toHaveAttribute('href', /progress=inProgress/);

      // A slow old page must not overwrite a solve or make pagination skip a problem.
      await page.reload();
      await tab.click();
      await expect(buttons).toHaveCount(10);
      await choose(0);
      let releaseStale, finishStale;
      const staleFinished = new Promise(resolve => { finishStale = resolve; });
      const nextPageUrl = '**/api/problems/in-progress?offset=10';
      await page.route(nextPageUrl, async route => {
        try {
          const oldPage = await (await route.fetch()).json();
          await new Promise(resolve => { releaseStale = resolve; });
          await route.fulfill({ json: oldPage }).catch(() => {});
        } finally { finishStale(); }
      });
      await panel.locator('.in-progress-reader-list').evaluate(element => { element.scrollTop = element.scrollHeight; });
      await expect.poll(() => Boolean(releaseStale)).toBe(true);
      await solve.click();
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('65');
      await expect(buttons).toHaveCount(11);
      releaseStale();
      await staleFinished;
      await page.unroute(nextPageUrl);
      await expect(tab.locator('.problems-shortcut-count')).toHaveText('65');
      for (let n = 0; n < 10 && await buttons.count() < 66; n++) {
        const previous = await buttons.count();
        await panel.locator('.in-progress-reader-list').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await expect.poll(() => buttons.count()).toBeGreaterThan(previous);
      }
      assert.deepEqual(new Set(await buttons.locator('strong').allTextContents()), new Set([...entries.map(problem => problem.title), own.title]));
      await expect(buttons.filter({ hasText: entries[0].title })).toHaveClass(/is-solved/);

      const empty = await login(users[3], '/problems');
      await empty.route('**/api/problems/in-progress?offset=*', route => route.fulfill({ status: 500, body: 'Test load failure' }), { times: 1 });
      await empty.getByRole('tab', { name: /^Problèmes en cours/ }).click();
      await expect(empty.getByRole('button', { name: 'Réessayer' })).toBeVisible();
      await empty.unroute('**/api/problems/in-progress?offset=*');
      await empty.getByRole('button', { name: 'Réessayer' }).click();
      await expect(empty.locator('.in-progress-reader-empty')).toContainText("Vous n'avez pas encore");
      assert.equal((await empty.request.get(`${base}/api/problems/in-progress?userId=${reader.id}`)).status(), 200);
      assert.equal((await (await empty.request.get(`${base}/api/problems/in-progress?userId=${reader.id}`)).json()).total, 0);
      const guest = await browser.newContext({ ignoreHTTPSErrors: true });
      assert.equal((await guest.request.get(`${base}/api/problems/in-progress`)).status(), 401);
      await guest.close();
      assert.deepEqual(errors, []);
      console.log(`PASS ${engine.name()}: lazy tabs, math, spoiler domains, bidirectional likes/solves/removal, shared pending state, rollback, verification, 66-item pagination, stale-response race, reload, privacy, keyboard and mobile`);
    } catch (error) {
      console.error(engine.name(), errors);
      for (const [i, context] of contexts.entries()) for (const page of context.pages()) {
        console.error(page.url(), (await page.locator('body').innerText()).slice(0, 1400));
        await page.screenshot({ path: `${output}/failure-${engine.name()}-${i}.png` });
      }
      throw error;
    } finally { for (const context of contexts) await context.close(); await browser.close(); }
  }
} finally {
  if (users.length) {
    await db.problem.deleteMany({ where: { authorId: { in: users.map(user => user.id) } } });
    await db.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
  }
  await db.$disconnect();
}
