import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import nextEnv from '@next/env';
import { PrismaClient } from '@prisma/client';
import { acquireTransactionLock } from '../lib/transaction-lock.ts';
import { dailyProblemDateKey } from '../lib/daily-problem-schedule.ts';
import { problemLikeNotificationCopy } from '../lib/problem-like-notification-copy.ts';
import { localizeNotification } from '../lib/notification-copy.ts';
const require = createRequire(import.meta.url);

test('like notifications use readable French/English copy, including math and quotes', () => {
  const notification = { type: 'PROBLEM_LIKED', title: '2', body: 'A', actor: null };
  assert.equal(localizeNotification(notification, 'fr').body, '2 personnes ont aimé « A ».');
  assert.equal(localizeNotification(notification, 'en').body, '2 people liked “A”.');
  assert.deepEqual(problemLikeNotificationCopy(1, 'Une équation $x^2$', 'Alice', 'fr'), {
    title: 'Votre problème a reçu un J’aime', body: 'Alice a aimé « Une équation $x^2$ ».'
  });
  assert.equal(problemLikeNotificationCopy(3, '“A”', null, 'en').body, '3 people liked ““A””.');
  assert.equal(problemLikeNotificationCopy(2, 'A', null, 'fr').body, '2 personnes ont aimé « A ».');
});

test('likes: transactional delivery, translations, opt-out, concurrency and toggle deduplication', { skip: process.env.MW_PROBLEM_LIKES_INTEGRATION !== '1' }, async () => {
  nextEnv.loadEnvConfig(process.cwd(), true);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname)) throw Error('Local database required');
  const dependencies = { '@prisma/client': require('@prisma/client'), './transaction-lock': { acquireTransactionLock }, './daily-problem-schedule': { dailyProblemDateKey } };
  const compiled = ts.transpileModule(readFileSync('lib/problem-favorite-notifications.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => { if (!(name in dependencies)) throw Error(name); return dependencies[name]; }, exports);
  const toggle = exports.toggleProblemFavoriteWithNotification;
  const db = new PrismaClient(), users = [], problems = [], prefix = `like-notification-${Date.now()}`;
  const today = new Date('2026-12-02T11:00:00Z'), tomorrow = new Date('2026-12-03T11:00:00Z');
  try {
    for (let i = 0; i < 7; i++) users.push(await db.user.create({ data: { username: `${prefix}-${i}`, profileSlug: `${prefix}-${i}`, displayName: `Like test ${i}`, role: 'USER' } }));
    const author = users[0];
    const create = async (suffix, extra = {}) => {
      const problem = await db.problem.create({ data: { slug: `${prefix}-${suffix}`, title: suffix, authorId: author.id, language: 'fr', status: 'PUBLISHED', listed: true, bodyMarkdown: 'Test', bodyHtml: '<p>Test</p>', ...extra } });
      problems.push(problem.id); return problem;
    };
    const fr = await create('fr');
    const en = await create('en', { language: 'en', translationGroupId: fr.translationGroupId, translatedFromProblemId: fr.id });
    const notices = () => db.notification.findMany({ where: { userId: author.id, type: 'PROBLEM_LIKED' }, orderBy: { createdAt: 'asc' } });
    await toggle(db, author.id, fr.id, today);
    assert.equal(await db.problemFavorite.count({ where: { problemId: fr.id } }), 0);
    await toggle(db, users[1].id, fr.id, today);
    let rows = await notices();
    assert.equal(rows.length, 1); assert.equal(rows[0].title, '1'); assert.equal(rows[0].href, `/problems/${fr.slug}`);
    assert.equal(await db.problemFavorite.count({ where: { userId: users[1].id } }), 2);
    await db.notification.update({ where: { id: rows[0].id }, data: { readAt: today, dismissedFromMenuAt: today } });
    await toggle(db, users[1].id, fr.id, today);
    await toggle(db, users[1].id, en.id, today);
    rows = await notices(); assert.ok(rows[0].readAt); assert.ok(rows[0].dismissedFromMenuAt); assert.equal(rows[0].title, '1');
    await toggle(db, users[2].id, en.id, today);
    rows = await notices(); assert.equal(rows.length, 1); assert.equal(rows[0].title, '2'); assert.equal(rows[0].readAt, null);
    await db.notificationPreference.create({ data: { userId: author.id, type: 'PROBLEM_LIKED', enabled: false } });
    await toggle(db, users[3].id, fr.id, today);
    assert.equal((await notices())[0].title, '2');
    assert.equal(await db.problemFavorite.count({ where: { userId: users[3].id } }), 2);
    await db.notificationPreference.update({ where: { userId_type: { userId: author.id, type: 'PROBLEM_LIKED' } }, data: { enabled: true } });
    await Promise.all([toggle(db, users[4].id, fr.id, today), toggle(db, users[5].id, en.id, today)]);
    rows = await notices(); assert.equal(rows.length, 1); assert.equal(rows[0].title, '4'); assert.equal(new Set(rows[0].reactionActorIds).size, 4);
    const failingDb = { $transaction: fn => db.$transaction(tx => fn(new Proxy(tx, { get(target, key) {
      if (key === 'notification') return new Proxy(target.notification, { get(delegate, operation) { if (operation === 'upsert') return async () => { throw Error('Delivery failed'); }; return Reflect.get(delegate, operation); } });
      return Reflect.get(target, key);
    } }))) };
    await assert.rejects(toggle(failingDb, users[6].id, fr.id, today), /Delivery failed/);
    assert.equal(await db.problemFavorite.count({ where: { userId: users[6].id } }), 0);
    await toggle(db, users[1].id, fr.id, tomorrow);
    await toggle(db, users[1].id, fr.id, tomorrow);
    rows = await notices(); assert.equal(rows.length, 2); assert.equal(rows[1].title, '1');
    const hidden = await create('hidden', { listed: false });
    await toggle(db, users[6].id, hidden.id, today);
    assert.equal((await notices()).length, 2);
  } finally {
    await db.problem.deleteMany({ where: { id: { in: problems } } });
    await db.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await db.$disconnect();
  }
});
