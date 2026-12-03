import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import nextEnv from '@next/env';
import { PrismaClient } from '@prisma/client';
import * as policy from '../lib/forum-policy.ts';
import { forumCopy } from '../lib/forum-copy.ts';
const require = createRequire(import.meta.url);

test('forum actions against local PostgreSQL: permissions, replies, notifications, moderation and search', { skip: process.env.MW_FORUM_INTEGRATION !== '1' }, async () => {
  nextEnv.loadEnvConfig(process.cwd(), true);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname)) throw new Error('Local database required');
  const db = new PrismaClient();
  const prefix = `forum-test-${Date.now()}`;
  const users = [];
  const topicIds = [];
  let actorId;
  const accessDenied = new Error('No forum access');
  const modules = {
    '@prisma/client': require('@prisma/client'),
    'next/cache': { revalidatePath() {} }, 'next/navigation': { notFound() { throw accessDenied; } },
    '@/lib/db': { prisma: db }, '@/lib/auth': { requireUser: () => db.user.findUniqueOrThrow({ where: { id: actorId } }) },
    '@/lib/i18n/server': { getInterfaceLocale: async () => 'fr' },
    '@/lib/rate-limit': { assertRateLimit: async () => {}, isRateLimitError: () => false },
    '@/lib/markdown': { renderMarkdown: async text => `<p>${text.replaceAll('<', '&lt;')}</p>` },
    '@/lib/forum-policy': policy, './forum-policy': policy, '@/lib/forum-copy': { forumCopy }
  };
  function load(file) {
    const output = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const exports = {};
    new Function('require', 'exports', output)(name => {
      if (!(name in modules)) throw Error(`Missing mock: ${name}`);
      return modules[name];
    }, exports);
    return exports;
  }
  modules['@/lib/transaction-lock'] = load('lib/transaction-lock.ts');
  const forum = modules['@/lib/forum'] = load('lib/forum.ts');
  const actions = load('lib/actions/forum-actions.ts');
  const data = (overrides = {}) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ title: 'Théorie des nœuds', bodyMarkdown: 'Un message', category: 'MATH', language: 'fr', submissionKey: randomUUID(), ...overrides })) form.set(key, String(value));
    return form;
  };
  const idle = { error: '' };
  const search = (query = '', overrides = {}) => forum.findForumTopics(actorId, { query, category: '', language: '', view: 'recent', page: 1, hidden: false, ...overrides });
  try {
    for (const role of ['MODERATOR', 'MODERATOR', 'ADMIN', 'USER', 'OWNER', 'MODERATOR', 'MODERATOR']) users.push(await db.user.create({ data: { username: `${prefix}-${users.length}`, profileSlug: `${prefix}-${users.length}`, role, emailVerifiedAt: new Date() } }));
    await db.notificationPreference.create({ data: { userId: users[5].id, type: 'FORUM_TOPIC_CREATED', enabled: false } });
    await db.user.update({ where: { id: users[6].id }, data: { deletedAt: new Date() } });
    actorId = users[3].id;
    await assert.rejects(actions.createForumTopicAction(idle, data()), error => error === accessDenied);
    actorId = users[0].id;
    const createData = data();
    const created = await actions.createForumTopicAction(idle, createData);
    assert.equal(created.error, '');
    const id = Number(created.href.split('/').at(-1)); topicIds.push(id);
    assert.equal((await actions.createForumTopicAction(idle, createData)).href, created.href);
    const topicNotices = () => db.notification.findMany({ where: { type: 'FORUM_TOPIC_CREATED', aggregationKey: `forum:${id}`, userId: { in: users.map(u => u.id) } }, orderBy: { userId: 'asc' } });
    const notices = await topicNotices();
    assert.deepEqual(notices.map(n => n.userId), [users[1].id, users[2].id, users[4].id], 'only eligible trusted users, admins and owners, excluding author, opted-out and deleted users');
    assert.ok(notices.every(n => n.href === `/forum/${id}` && n.body === 'Théorie des nœuds' && n.actorId === users[0].id));
    assert.equal(await db.forumMembership.count({ where: { topicId: id } }), 1, 'new-topic notification does not subscribe recipients to replies');
    const first = await db.forumPost.findUniqueOrThrow({ where: { topicId_number: { topicId: id, number: 1 } } });
    assert.ok((await search('noeuds')).topics.some(t => t.id === id));
    // Following before reading must count replies, not the opening message.
    actorId = users[2].id;
    await actions.markForumReadAction(id, 1);
    assert.ok((await topicNotices()).find(n => n.userId === actorId).readAt, 'reading the opening message marks the new-topic notification read');
    await actions.followForumAction(id, idle, data({ following: true }));
    actorId = users[1].id;
    const replyData = data({ bodyMarkdown: 'Motsecretinitial', parentId: first.id });
    const reply = await actions.replyForumAction(id, idle, replyData);
    assert.equal(reply.error, '');
    assert.equal((await actions.replyForumAction(id, idle, replyData)).href, reply.href);
    await Promise.all([actions.replyForumAction(id, idle, data()), actions.replyForumAction(id, idle, data())]);
    assert.equal((await db.forumTopic.findUniqueOrThrow({ where: { id } })).replyCount, 3);
    assert.deepEqual((await topicNotices()).map(n => [n.id, n.createdAt]), notices.map(n => [n.id, n.createdAt]), 'replies never create or resurface a new-topic notification');
    assert.ok((await topicNotices()).find(n => n.userId === users[2].id).readAt);
    const key = { userId: users[0].id, type: 'FORUM_REPLIED', aggregationKey: `forum:${id}` };
    assert.equal((await db.notification.findUniqueOrThrow({ where: { userId_type_aggregationKey: key } })).title, '3');
    assert.equal((await db.notification.findUniqueOrThrow({ where: { userId_type_aggregationKey: { ...key, userId: users[2].id } } })).title, '3');
    actorId = users[0].id;
    await actions.markForumReadAction(id, 2);
    await actions.markForumReadAction(id, 1);
    assert.equal((await db.forumMembership.findUniqueOrThrow({ where: { topicId_userId: { topicId: id, userId: actorId } } })).lastReadNumber, 2);
    assert.equal((await db.notification.findUniqueOrThrow({ where: { userId_type_aggregationKey: key } })).title, '2');
    await actions.followForumAction(id, idle, data({ following: false }));
    await actions.replyForumAction(id, idle, data());
    assert.equal((await db.forumMembership.findUniqueOrThrow({ where: { topicId_userId: { topicId: id, userId: actorId } } })).following, false);
    actorId = users[1].id;
    await actions.replyForumAction(id, idle, data());
    assert.ok((await db.notification.findUniqueOrThrow({ where: { userId_type_aggregationKey: key } })).readAt);
    assert.ok((await actions.editForumPostAction(id, first.id, idle, data({ version: 1 }))).error);
    assert.ok((await actions.moderateForumAction(id, idle, data({ operation: 'close' }))).error);
    actorId = users[0].id;
    assert.equal((await actions.editForumPostAction(id, first.id, idle, data({ version: 1, title: 'Titre renommé' }))).error, '');
    assert.ok((await actions.editForumPostAction(id, first.id, idle, data({ version: 1 }))).error);
    assert.ok((await topicNotices()).every(n => n.body === 'Titre renommé'), 'new-topic notifications follow title edits');
    const other = await actions.createForumTopicAction(idle, data());
    const otherId = Number(other.href.split('/').at(-1)); topicIds.push(otherId);
    assert.equal(await db.notification.count({ where: { type: 'FORUM_TOPIC_CREATED', aggregationKey: `forum:${otherId}`, userId: users[1].id } }), 1, 'each topic has its own notification');
    assert.ok((await actions.replyForumAction(otherId, idle, data({ parentId: first.id }))).error);
    const second = await db.forumPost.findUniqueOrThrow({ where: { topicId_number: { topicId: id, number: 2 } } });
    assert.equal((await actions.reportForumAction(id, second.id, idle, data({ reason: 'Un signalement de test' }))).error, '');
    actorId = users[2].id;
    assert.equal((await actions.moderateForumAction(id, idle, data({ operation: 'hide-post', postId: second.id }))).error, '');
    assert.equal((await search('motsecretinitial')).topics.some(t => t.id === id), false);
    assert.equal((await actions.moderateForumAction(id, idle, data({ operation: 'close' }))).error, '');
    actorId = users[1].id;
    assert.ok((await actions.replyForumAction(id, idle, data())).error);
    actorId = users[2].id;
    await actions.moderateForumAction(id, idle, data({ operation: 'hide-topic' }));
    assert.equal((await search()).topics.some(t => t.id === id), false);
    assert.equal(await db.notification.count({ where: { type: 'FORUM_REPLIED', aggregationKey: `forum:${id}` } }), 0);
    assert.equal((await topicNotices()).length, 0, 'hidden topic notifications are removed');
    assert.equal((await actions.moderateForumAction(id, idle, data({ operation: 'restore-topic' }))).error, '');
    assert.equal((await topicNotices()).length, 0, 'restoring a topic does not broadcast it again');
    actorId = users[0].id;
    assert.ok((await actions.replyForumAction(id, idle, data())).error);
    await db.user.update({ where: { id: actorId }, data: { role: 'USER' } });
    await assert.rejects(actions.followForumAction(otherId, idle, data()), error => error === accessDenied);
    assert.ok(await db.forumRevision.count({ where: { postId: first.id } }) > 0);
  } finally {
    await db.notification.deleteMany({ where: { type: 'FORUM_TOPIC_CREATED', aggregationKey: { in: topicIds.map(id => `forum:${id}`) } } });
    await db.forumTopic.deleteMany({ where: { id: { in: topicIds } } });
    await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    await db.$disconnect();
  }
});
