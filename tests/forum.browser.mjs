import assert from 'node:assert/strict';
import { randomBytes, pbkdf2Sync } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import nextEnv from '@next/env';
import { PrismaClient } from '@prisma/client';
import { chromium, webkit } from '@playwright/test';

nextEnv.loadEnvConfig(process.cwd(), true);
const base = process.env.FORUM_TEST_BASE_URL ?? 'http://localhost:3000';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname) || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname)) throw Error('Localhost only');
const db = new PrismaClient();
const prefix = `forum-browser-${Date.now()}`;
const password = randomBytes(24).toString('hex');
const salt = randomBytes(16).toString('hex');
const passwordHash = `pbkdf2:210000:${salt}:${pbkdf2Sync(password, salt, 210000, 32, 'sha256').toString('hex')}`;
const users = [], topicIds = [];
mkdirSync('runtime/forum-preparation', { recursive: true });
try {
  for (const role of ['ADMIN', 'MODERATOR', 'USER']) users.push(await db.user.create({ data: { username: `${prefix}-${role.toLowerCase()}`, profileSlug: `${prefix}-${role.toLowerCase()}`, displayName: `Forum ${role}`, role, emailVerifiedAt: new Date(), passwordHash } }));
  for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    if (process.env.FORUM_TEST_ENGINE && process.env.FORUM_TEST_ENGINE !== name) continue;
    const browser = await engine.launch({ headless: true });
    const contexts = [];
    const errors = [];
    try {
      async function login(user) {
        const context = await browser.newContext({ viewport: { width: 1365, height: 900 }, ignoreHTTPSErrors: true }); contexts.push(context);
        await context.addCookies([{ name: 'math-woods-language', value: 'fr', url: base }]);
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`${base}/login?returnTo=%2Fforum`);
        const form = page.locator('form').filter({ has: page.locator('input[name="identifier"]') });
        await form.locator('[name="identifier"]').fill(user.username);
        await form.locator('[name="password"]').fill(password);
        await Promise.all([page.waitForURL(url => !url.pathname.startsWith('/login')), form.locator('button[type="submit"]').click()]);
        return page;
      }
      const guest = await browser.newPage({ ignoreHTTPSErrors: true });
      await guest.goto(`${base}/forum`);
      assert.ok(new URL(guest.url()).pathname === '/login');
      await guest.close();
      const ordinary = await login(users[2]);
      assert.equal(await ordinary.locator('.forum-shell').count(), 0);
      assert.equal(await ordinary.locator('header a[href="/forum"]').count(), 0);
      const admin = await login(users[0]);
      await admin.locator('.forum-heading a').filter({ hasText: 'Nouveau sujet' }).click();
      const title = `Question de topologie — ${name}`;
      await admin.locator('input[name="title"]').fill(title);
      await admin.locator('.cm-content').waitFor();
      await admin.locator('.cm-content').fill('Comment reconnaître un nœud trivial ?\n\nOn peut comparer les invariants $P(K)$ et étudier les diagrammes.');
      await admin.waitForTimeout(450);
      await admin.reload();
      await admin.locator('.cm-content').waitFor();
      assert.equal(await admin.locator('input[name="title"]').inputValue(), title);
      assert.match(await admin.locator('.cm-content').innerText(), /reconnaître/);
      await admin.getByRole('button', { name: 'Publier le sujet', exact: true }).click();
      await admin.waitForURL(/\/forum\/\d+/);
      const id = Number(new URL(admin.url()).pathname.split('/')[2]); topicIds.push(id);
      await admin.locator('#post-1 .katex').first().waitFor();
      await admin.goto(`${base}/forum/new`);
      await admin.locator('.cm-content').waitFor();
      assert.equal(await admin.locator('input[name="title"]').inputValue(), '', 'published topic title must not be restored');
      assert.equal((await admin.locator('[name="bodyMarkdown"]').inputValue()).trim(), '', 'published topic body must not be restored');
      await admin.goto(`${base}/forum/${id}`);
      const trusted = await login(users[1]);
      await trusted.goto(`${base}/forum/${id}`);
      assert.equal(await trusted.locator('.forum-moderation').count(), 0);
      await trusted.getByRole('button', { name: 'Ajouter une réponse', exact: true }).click();
      await trusted.locator('.cm-content').fill('On peut commencer par les mouvements de Reidemeister.');
      await trusted.locator('.forum-composer button[type="submit"]').click();
      await trusted.locator('#post-2').waitFor();
      await trusted.getByRole('button', { name: 'Ajouter une réponse', exact: true }).click();
      await trusted.locator('.cm-content').waitFor();
      assert.equal((await trusted.locator('[name="bodyMarkdown"]').inputValue()).trim(), '', 'successful reply resets the editor');
      await trusted.reload();
      await trusted.getByRole('button', { name: 'Ajouter une réponse', exact: true }).click();
      await trusted.locator('.cm-content').waitFor();
      assert.equal((await trusted.locator('[name="bodyMarkdown"]').inputValue()).trim(), '', 'published reply stays cleared after reload');
      await trusted.locator('.cm-content').fill('Un deuxième message avec un nouveau jeton.');
      await trusted.locator('.forum-composer button[type="submit"]').click();
      await trusted.locator('#post-3').waitFor();
      assert.match(await trusted.locator('#post-3').innerText(), /deuxième message/);

      // A server-side failure must retain the unsent draft, including the last keystroke.
      await trusted.getByRole('button', { name: 'Ajouter une réponse', exact: true }).click();
      await trusted.locator('.cm-content').fill('Ce texte doit survivre à un refus de publication.');
      await db.forumTopic.update({ where: { id }, data: { closedAt: new Date() } });
      await trusted.locator('.forum-composer button[type="submit"]').click();
      await trusted.locator('.forum-composer [role="alert"]').waitFor();
      assert.match(await trusted.locator('[name="bodyMarkdown"]').inputValue(), /survivre/);
      const draftKey = `mw-forum-draft:${users[1].id}:reply:${id}:0`;
      await trusted.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.draft?.bodyMarkdown?.includes('survivre'), draftKey);
      await db.forumTopic.update({ where: { id }, data: { closedAt: null } });
      await trusted.reload();
      await trusted.getByRole('button', { name: 'Ajouter une réponse', exact: true }).click();
      await trusted.locator('.cm-content').waitFor();
      assert.match(await trusted.locator('[name="bodyMarkdown"]').inputValue(), /survivre/);

      // Hold the real server action while another tab saves a newer draft.
      let release, reached;
      const held = new Promise(resolve => { reached = resolve; });
      await trusted.route(`**/forum/${id}*`, async route => {
        if (route.request().method() !== 'POST' || !route.request().headers()['next-action']) return route.continue();
        reached();
        await new Promise(resolve => { release = resolve; });
        await route.continue();
      });
      await trusted.locator('.forum-composer button[type="submit"]').click();
      await held;
      const otherTab = await trusted.context().newPage();
      await otherTab.goto(`${base}/robots.txt`);
      await otherTab.evaluate(key => localStorage.setItem(key, JSON.stringify({ draft: { title: '', category: 'MATH', language: 'fr', bodyMarkdown: 'Un brouillon plus récent dans un autre onglet.' } })), draftKey);
      release();
      await trusted.locator('#post-4').waitFor();
      await trusted.unroute(`**/forum/${id}*`);
      await otherTab.close();
      await trusted.getByRole('button', { name: 'Ajouter une réponse', exact: true }).click();
      await trusted.locator('.cm-content').waitFor();
      assert.match(await trusted.locator('[name="bodyMarkdown"]').inputValue(), /plus récent dans un autre onglet/, 'success must preserve a newer cross-tab draft');
      await trusted.getByRole('button', { name: 'Ne plus suivre', exact: true }).click();
      await trusted.getByRole('button', { name: 'Suivre', exact: true }).waitFor();
      assert.equal((await db.forumMembership.findUniqueOrThrow({ where: { topicId_userId: { topicId: id, userId: users[1].id } } })).following, false);
      await admin.reload();
      await admin.locator('#post-1 a').filter({ hasText: /^Modifier$/ }).click();
      await admin.locator('input[name="title"]').fill(`${title} — précisée`);
      await admin.locator('.cm-content').waitFor();
      await admin.locator('.forum-composer button[type="submit"]').click();
      await admin.waitForURL(/\/forum\/\d+\?page=/);
      assert.match(await admin.locator('.forum-heading h1').innerText(), /précisée/);
      await admin.locator('.forum-moderation summary').click();
      await admin.getByRole('button', { name: 'Fermer le sujet', exact: true }).click();
      await admin.getByRole('button', { name: 'Rouvrir le sujet', exact: true }).waitFor();
      await trusted.reload();
      assert.equal(await trusted.getByRole('button', { name: 'Ajouter une réponse', exact: true }).count(), 0);
      await admin.getByRole('button', { name: 'Rouvrir le sujet', exact: true }).click();
      await admin.getByRole('button', { name: 'Fermer le sujet', exact: true }).waitFor();
      await admin.setViewportSize({ width: 390, height: 844 });
      assert.equal(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'mobile topic must not overflow');
      if (name === 'chromium') await admin.screenshot({ path: 'runtime/forum-preparation/topic-mobile.png', fullPage: true });
      await admin.goto(`${base}/forum?category=&language=`);
      assert.equal(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'mobile list must not overflow');
      await admin.setViewportSize({ width: 1365, height: 900 });
      if (name === 'chromium') await admin.screenshot({ path: 'runtime/forum-preparation/forum-desktop.png', fullPage: true });
      assert.deepEqual(errors, []);
      console.log(`${name}: login access, draft recovery/cleanup, consecutive replies, failed saves, cross-tab preservation, mathematical rendering, create/reply/edit, opt-out, moderation and mobile passed`);
    } catch (error) {
      console.error('Browser diagnostics', name, errors);
      for (const [index, context] of contexts.entries()) for (const page of context.pages()) {
        console.error('Page', page.url(), (await page.locator('body').innerText()).slice(0, 1600));
        await page.screenshot({ path: `runtime/forum-preparation/failure-${name}-${index}.png`, fullPage: true });
      }
      throw error;
    } finally { for (const context of contexts) await context.close(); await browser.close(); }
  }
} finally {
  // Also remove a topic whose creation succeeded before a browser assertion failed.
  const createdTopics = await db.forumTopic.findMany({ where: { authorId: { in: users.map(u => u.id) } }, select: { id: true } });
  await db.notification.deleteMany({ where: { type: 'FORUM_TOPIC_CREATED', aggregationKey: { in: createdTopics.map(t => `forum:${t.id}`) } } });
  await db.forumTopic.deleteMany({ where: { authorId: { in: users.map(u => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
  await db.$disconnect();
}
