import { test } from "node:test";
import assert from "node:assert/strict";
import { NotificationType } from "@prisma/client";
import { articleEventTypes } from "../lib/article-notification-copy.ts";
import { ARTICLE_NOTIFICATION_TYPES, restrictedArticleNotificationTypes } from "../lib/notification-policy.ts";
import { notificationPreferenceDefault } from "../lib/notification-preference-defaults.ts";
import { localizeNotification } from "../lib/notification-copy.ts";

const title = 'Les "nœuds" et $S^1$';
function copy(event, locale, extra = {}) {
  return localizeNotification({
    type: articleEventTypes[event], title: event, body: title, actor: { username: "Camille" }, ...extra
  }, locale);
}

test("Exploration notices are independent of legacy playlists and limited to trusted readers", () => {
  const values = [...new Set(Object.values(articleEventTypes))];
  assert.deepEqual(values.sort(), [...ARTICLE_NOTIFICATION_TYPES].sort());
  assert.equal(values.includes(NotificationType.EXPLORATION_PUBLISHED), false);
  assert.deepEqual(restrictedArticleNotificationTypes(null), ARTICLE_NOTIFICATION_TYPES);
  for (const role of ["OWNER", "ADMIN", "MODERATOR", "USER"]) {
    const allowed = role !== "USER";
    assert.deepEqual(restrictedArticleNotificationTypes({ id: 1, role }), allowed ? [] : ARTICLE_NOTIFICATION_TYPES);
    if (allowed) assert.equal(notificationPreferenceDefault(NotificationType.ARTICLE_PUBLISHED, role), true);
  }
});

test("Public notices preserve titles and fall back gracefully when an actor disappears", () => {
  for (const event of Object.keys(articleEventTypes)) {
    const fr = copy(event, "fr"), en = copy(event, "en");
    assert.notEqual(fr.title, en.title);
    assert.ok(fr.body.includes("Camille"));
    assert.ok(en.body.includes("Camille"));
    if (["invitation", "draft", "hidden"].includes(event)) {
      assert.ok(!fr.body.includes(title) && !en.body.includes(title));
    } else {
      assert.ok(fr.body.includes("« " + title + " »"));
      assert.ok(en.body.includes("“" + title + "”"));
    }
  }
  assert.equal(copy("invitation", "fr").body, "Camille vous invite à collaborer à une exploration.");
  assert.equal(copy("edit", "fr").body, "Camille a modifié votre exploration « " + title + " ».");
  assert.equal(copy("review", "fr").body, "Camille a relu votre exploration « " + title + " ».");
  assert.equal(copy("correction", "fr").body, "Camille a proposé une correction pour « " + title + " ».");
  assert.equal(copy("like", "fr", { reactionActorIds: [4, 6] }).body, "2 personnes ont aimé « " + title + " ».");
  assert.equal(copy("comment", "en", { actor: null }).body, "Someone commented on the exploration “" + title + "”.");
});
