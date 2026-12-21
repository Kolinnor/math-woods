import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { contributionPreviewHtml } from "../lib/contribution-preview.ts";
import { CONTRIBUTION_TASK_KEYS, contributionTaskCopyKey } from "../lib/contribution-tasks.ts";
import { contributionTaskCounts, contributionTaskPage, randomContributionItem } from "../lib/contribution-task-items.ts";
import { dailyContentProgress, muteDailyContentTask, sendDailyContentTask } from "../lib/daily-content-task.ts";
import { localizeNotification } from "../lib/notification-copy.ts";
import { en } from "../lib/i18n/dictionaries/en.ts";
import { fr } from "../lib/i18n/dictionaries/fr.ts";

test("the 13 queues have localized titles, including in notifications", () => {
  assert.equal(CONTRIBUTION_TASK_KEYS.length, 13);
  for (const task of CONTRIBUTION_TASK_KEYS) {
    for (const [locale, dictionary] of [["fr", fr], ["en", en]]) {
      const copy = dictionary.contributionTasks;
      const notice = localizeNotification({ type: "DAILY_CONTENT_TASK", title: task, body: "" }, locale);
      assert.equal(notice.title, copy.daily);
      assert.equal(notice.body, copy.tasks[contributionTaskCopyKey(task)].title);
      for (const count of [1, 13]) {
        const updated = localizeNotification({ type: "DAILY_CONTENT_TASK", title: task, body: String(count) }, locale);
        assert.equal(updated.body, notice.body + " · " + copy.remaining(count));
      }
    }
  }
});

test("previews preserve complete blocks, including nested math and lists", () => {
  const start = '<ul><li><p>A</p><p>B</p></li></ul><p><span class="katex">x</span></p>';
  const six = start + "<p>Next</p>".repeat(4);
  assert.equal(contributionPreviewHtml(six + "<p>Seventh</p>"), six);
  assert.equal(contributionPreviewHtml("<p>A</p><p>" + "x".repeat(30000) + "</p>"), "<p>A</p>");
});

test("media and graph placeholders are removed without hiding the next paragraph or inline math", () => {
  const figures = '<figure><img src="/photo.jpg"><figcaption>Caption</figcaption></figure>'
    + '<p><a href="/photo"><img src="/photo2.jpg"></a></p><iframe src="/video"></iframe>'
    + '<div data-jsxgraph="graph"><span>Loading</span></div><div class="jxgbox">Board</div>';
  const content = '<p>Avant <img src="/inline.jpg">après <span class="katex"><svg></svg>x</span></p>';
  assert.equal(contributionPreviewHtml(figures + content), '<p>Avant après <span class="katex"><svg></svg>x</span></p>');
  assert.equal(contributionPreviewHtml(figures), "");
  assert.equal(contributionPreviewHtml("Text only"), "Text only");
});

// Requires a freshly migrated disposable PostgreSQL database. The job acts on all users.
test("queue membership, daily progress, normal dismissal, opt-out and concurrent retries", {
  skip: process.env.MW_TASKS_EMPTY_DB_TEST !== "1"
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /^\/test/);
  const db = new PrismaClient();
  const day = new Date("2026-03-28T07:00:00Z");
  const tomorrow = new Date("2026-03-29T06:00:00Z");
  const data = (slug, extra = {}) => ({ slug, title: slug, bodyMarkdown: "## Exemple\n\nTexte", bodyHtml: "<p>Exemple</p>", language: "fr", ...extra });
  try {
    assert.equal(await db.user.count(), 0);
    assert.equal(await db.concept.count(), 0);
    assert.equal(await db.dailyContentTask.count(), 0);
    assert.equal(await sendDailyContentTask(db, day), 0);
    const users = [];
    for (const role of ["MODERATOR", "ADMIN", "OWNER", "USER", "MODERATOR", "MODERATOR"]) {
      const username = "member-" + users.length;
      users.push(await db.user.create({ data: { username, profileSlug: username, role } }));
    }
    const [trusted, admin, owner, member, muted, deleted] = users;
    await db.user.update({ where: { id: deleted.id }, data: { deletedAt: day } });
    await muteDailyContentTask(db, muted.id);
    const authorId = member.id;
    await db.concept.createMany({ data: [
      ...Array.from({ length: 14 }, (_, i) => data("concept-" + i, { createdById: authorId })),
      data("missing", { status: "MISSING" }),
      data("with-translation", { status: "REVIEWED", translationGroupId: "paired", bodyMarkdown: "## Counterexamples" }),
      data("translation", { language: "en", status: "REVIEWED", translationGroupId: "paired", bodyMarkdown: "# Details\n### Examples" })
    ] });
    await db.problem.createMany({ data: [
      data("problem", { authorId }), data("exercise", { authorId, isExercise: true }),
      data("hidden", { authorId, listed: false }), data("draft", { authorId, status: "DRAFT" })
    ] });
    const counts = await contributionTaskCounts(db);
    assert.equal(counts.get("unreviewed-problems").remaining, 2);
    assert.equal(counts.get("concepts-without-examples").remaining, 1);
    assert.equal(counts.get("concepts-missing-en").remaining, 14);
    for (const task of CONTRIBUTION_TASK_KEYS) {
      const first = await contributionTaskPage(db, task, -3);
      assert.equal(first.page, 1);
      assert.equal(first.count, counts.get(task).remaining);
      const last = await contributionTaskPage(db, task, 9999);
      assert.equal(last.page, last.totalPages);
      const all = first.totalPages === 1 ? first.items : [...first.items, ...last.items];
      assert.equal(new Set(all.map(item => item.id)).size, first.count);
      assert.ok(first.items.length <= 12);
      const random = await randomContributionItem(db, task, first.items[0]?.slug);
      if (all.length) assert.ok(all.some(item => item.href === random.href));
      else assert.equal(random, undefined);
      if (all.length > 1) assert.notEqual(random.slug, all[0].slug);
      if (task === "exercises-without-concepts") assert.equal(random.href, "/problems/exercise");
      if (task === "concepts-missing-en") assert.match(random.href, /\/translate\?language=en&task=concepts-missing-en$/);
    }
    const result = await Promise.all([sendDailyContentTask(db, day), sendDailyContentTask(db, day)]);
    assert.equal(result[0] + result[1], 3);
    const notices = () => db.notification.findMany({ where: { type: "DAILY_CONTENT_TASK", readAt: null }, orderBy: { userId: "asc" } });
    assert.deepEqual((await notices()).map(n => n.userId), [trusted.id, admin.id, owner.id]);
    assert.match(localizeNotification((await notices())[0], "fr").body, /14 éléments restants$/);
    assert.deepEqual(await dailyContentProgress(db, day), { task: "stub-concepts", total: 14, done: 0 });
    await db.concept.update({ where: { slug: "concept-1" }, data: { status: "REVIEWED" } });
    await db.concept.create({ data: data("added-later") });
    assert.equal((await dailyContentProgress(db, day)).done, 1);
    await db.notification.deleteMany({ where: { userId: admin.id } });
    await muteDailyContentTask(db, trusted.id);
    assert.equal(await sendDailyContentTask(db, day), 0);
    assert.deepEqual((await notices()).map(n => n.userId), [owner.id]);
    assert.equal(await sendDailyContentTask(db, tomorrow), 2);
    assert.deepEqual((await notices()).map(n => n.userId), [admin.id, owner.id]);
    assert.equal((await dailyContentProgress(db, tomorrow)).task, "concepts-without-examples");
    assert.match(localizeNotification((await notices())[0], "en").body, /1 remaining item$/);
  } finally {
    await db.$disconnect();
  }
});
