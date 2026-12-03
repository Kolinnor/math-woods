import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canAccessForum, canModerateForum, canEditForumPost, forumFollowingAfterParticipation, forumPath, forumId, forumSearchText } from '../lib/forum-policy.ts';
import { restrictedForumNotificationTypes } from '../lib/notification-policy.ts';
import { localizeNotification } from '../lib/notification-copy.ts';
import { NotificationType } from '@prisma/client';

test('forum beta access and moderation are separate permissions', () => {
  assert.equal(canAccessForum(null), false);
  for (const role of ['USER', 'unknown']) assert.equal(canAccessForum({ role }), false);
  for (const role of ['MODERATOR', 'ADMIN', 'OWNER']) assert.equal(canAccessForum({ role }), true);
  assert.equal(canModerateForum({ role: 'MODERATOR' }), false);
  assert.equal(canEditForumPost({ id: 1, role: 'MODERATOR' }, { authorId: 2 }), false);
  assert.equal(canEditForumPost({ id: 1, role: 'MODERATOR' }, { authorId: 1 }), true);
  assert.equal(canEditForumPost({ id: 1, role: 'USER' }, { authorId: 1 }), false);
  assert.equal(canEditForumPost({ id: 1, role: 'ADMIN' }, { authorId: 2 }), true);
});
test('participating preserves opt-outs, and notification visibility follows current access', () => {
  for (const initial of [undefined, null, true]) assert.equal(forumFollowingAfterParticipation(initial), true);
  assert.equal(forumFollowingAfterParticipation(false), false);
  assert.deepEqual(restrictedForumNotificationTypes({ role: 'USER' }), [NotificationType.FORUM_REPLIED, NotificationType.FORUM_TOPIC_CREATED]);
  assert.deepEqual(restrictedForumNotificationTypes({ role: 'ADMIN' }), []);
  assert.deepEqual(localizeNotification({ type: NotificationType.FORUM_TOPIC_CREATED, title: 'New forum topic', body: 'Un sujet' }, 'fr'), { title: 'Nouveau sujet sur le forum', body: 'Un sujet' });
  assert.deepEqual(localizeNotification({ type: NotificationType.FORUM_TOPIC_CREATED, title: 'New forum topic', body: 'A topic' }, 'en'), { title: 'New forum topic', body: 'A topic' });
  assert.equal(localizeNotification({ type: NotificationType.FORUM_REPLIED, title: '3', body: 'Un sujet' }, 'fr').title, '3 nouvelles réponses sur le forum');
});
test('stable message links and search handle title changes, accents and ligatures', () => {
  assert.equal(forumPath(42, 26), '/forum/42?page=2#post-26');
  assert.equal(forumSearchText('THÉORIE des nœuds'), forumSearchText('theorie des noeuds'));
  for (const input of ['', '-1', '1.1', 'NaN', 'Infinity', '9999999999999']) assert.equal(forumId(input), null);
});
test('every forum page checks access, and navigation places the forum between library and users', () => {
  for (const path of ['layout.tsx', 'page.tsx', 'new/page.tsx', '[topicId]/page.tsx', '[topicId]/posts/[postId]/edit/page.tsx', '[topicId]/posts/[postId]/history/page.tsx', 'reports/page.tsx']) {
    assert.match(readFileSync(`app/forum/${path}`, 'utf8'), /await requireForumUser\(\)/);
  }
  const layout = readFileSync('app/layout.tsx', 'utf8');
  assert.equal([...layout.matchAll(/t.nav.library[\s\S]{0,200}canAccessForum\(user\)[\s\S]{0,150}t.nav.users/g)].length, 2);
});
