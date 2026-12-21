import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { PrismaClient } from "@prisma/client";
import { localizeNotification } from "../lib/notification-copy.ts";
import * as policy from "../lib/notification-policy.ts";
import * as permissions from "../lib/permissions.ts";
import * as revisions from "../lib/problem-revisions.ts";
import * as conceptRevisions from "../lib/concept-revisions.ts";
import * as feedback from "../lib/form-feedback.ts";
import * as routing from "../lib/translation-routing.ts";
import * as limits from "../lib/content-limits.ts";
import * as locks from "../lib/transaction-lock.ts";

const title = 'Une "projection" de $\\mathbb{R}^2$';
test("review notifications preserve the exact title and use the reader's language", () => {
  const notice = {
    type: "PROBLEM_REVIEWED", title: "Your problem has been reviewed", body: title,
    actor: { username: "alice", displayName: "Alice" }
  };
  assert.deepEqual(localizeNotification(notice, "fr"), {
    title: "Votre problème a été relu", body: `Alice a relu « ${title} ».`
  });
  assert.deepEqual(localizeNotification(notice, "en"), {
    title: "Your problem has been reviewed", body: `Alice reviewed “${title}”.`
  });
  assert.equal(localizeNotification({ ...notice, actor: null }, "fr").body, `Un membre a relu « ${title} ».`);
  const concept = { ...notice, type: "CONCEPT_REVIEWED", title: "Your concept has been reviewed" };
  assert.deepEqual(localizeNotification(concept, "fr"), {
    title: "Votre concept a été relu", body: `Alice a relu votre concept « ${title} ».`
  });
  assert.deepEqual(localizeNotification(concept, "en"), {
    title: concept.title, body: `Alice reviewed your concept “${title}”.`
  });
});

test("review and notification commit together, once per review, respecting author and preferences",
  { skip: process.env.MW_PROBLEM_REVIEW_INTEGRATION !== "1" }, async () => {
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL).hostname));
    const db = new PrismaClient();
    const prefix = "review-" + randomUUID().slice(-10);
    const users = [];
    let problem, concept, actor;
    const modules = {
      "@prisma/client": createRequire(import.meta.url)("@prisma/client"),
      "next/cache": { revalidatePath() {} },
      "@/lib/db": { prisma: db },
      "@/lib/auth": { requireVerifiedUser: async () => actor },
      "@/lib/rate-limit": { assertRateLimit: async () => {} },
      "@/lib/notification-policy": policy,
      "@/lib/permissions": permissions,
      "@/lib/problem-revisions": revisions,
      "@/lib/concept-revisions": conceptRevisions,
      "@/lib/form-feedback": feedback,
      "@/lib/translation-routing": routing,
      "@/lib/content-limits": limits,
      "@/lib/content-participants": { contentParticipantIds: async () => [] },
      "@/lib/transaction-lock": locks
    };
    function load(file) {
      const code = ts.transpileModule(readFileSync(file, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
      }).outputText;
      const exports = {};
      new Function("require", "exports", code)(name => modules[name] ?? {}, exports);
      return exports;
    }
    modules["@/lib/notifications"] = load("lib/notifications.ts");
    modules["@/lib/daily-concept-reviews"] = load("lib/daily-concept-reviews.ts");
    const { markProblemReviewedAction, downgradeProblemQualityStatusAction } = load("lib/actions/problem-actions.ts");
    const { markConceptReviewedAction } = load("lib/actions/concept-actions.ts");
    try {
      for (const role of ["MODERATOR", "MODERATOR", "USER"]) {
        const username = prefix + "-" + users.length;
        users.push(await db.user.create({ data: { username, profileSlug: username, role } }));
      }
      const [author, reviewer, member] = users;
      problem = await db.problem.create({ data: {
        authorId: author.id, slug: prefix, title, bodyMarkdown: "Test", bodyHtml: "Test",
        status: "PUBLISHED", qualityStatus: "UNREVIEWED"
      } });
      const where = { id: problem.id };
      const review = () => markProblemReviewedAction(problem.id, "old-slug");
      const notices = () => db.notification.findMany({
        where: { type: "PROBLEM_REVIEWED", userId: { in: users.map(u => u.id) } }, orderBy: { id: "asc" }
      });
      for (actor of [author, member]) await assert.rejects(review(), /cannot review/);
      assert.equal((await notices()).length, 0);
      actor = reviewer;
      await Promise.all([review(), review()]);
      const rows = await notices();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].userId, author.id);
      assert.equal(rows[0].actorId, reviewer.id);
      assert.equal(rows[0].body, title);
      assert.equal(rows[0].href, "/problems/" + prefix + "?viewLanguage=en");
      const { reviewedAt } = await db.problem.findUniqueOrThrow({ where });
      assert.ok(reviewedAt instanceof Date);
      assert.equal(await db.pageRevision.count({ where: {
        pageType: "PROBLEM", pageId: problem.id, editSummary: "Problem reviewed"
      } }), 1);

      await db.problem.update({ where, data: { authorId: member.id, needsReviewAfterEdit: true } });
      await review();
      assert.deepEqual((await notices()).map(n => n.userId), [author.id, member.id]);
      assert.deepEqual((await db.problem.findUniqueOrThrow({ where })).reviewedAt, reviewedAt);
      await db.notificationPreference.create({ data: {
        userId: member.id, type: "PROBLEM_REVIEWED", enabled: false
      } });
      const form = new FormData();
      form.set("status", "NEEDS_WORK");
      form.set("reason", "Missing hypothesis");
      await downgradeProblemQualityStatusAction(problem.id, problem.slug, form);
      assert.equal((await db.problem.findUniqueOrThrow({ where })).reviewedAt, null);
      await review();
      assert.equal((await notices()).length, 2);
      const restored = await db.problem.findUniqueOrThrow({ where });
      assert.equal(restored.qualityStatus, "REVIEWED");
      assert.ok(restored.reviewedAt > reviewedAt);

      concept = await db.concept.create({ data: {
        createdById: author.id, language: "fr", slug: prefix, title,
        bodyMarkdown: "Test", bodyHtml: "Test", status: "USABLE"
      } });
      const conceptWhere = { id: concept.id };
      const reviewConcept = () => markConceptReviewedAction(concept.id);
      const conceptNotices = () => db.notification.findMany({
        where: { type: "CONCEPT_REVIEWED", userId: { in: users.map(u => u.id) } }, orderBy: { id: "asc" }
      });
      for (actor of [author, member]) await assert.rejects(reviewConcept(), /cannot review/);
      actor = reviewer;
      await Promise.all([reviewConcept(), reviewConcept()]);
      const conceptRows = await conceptNotices();
      assert.equal(conceptRows.length, 1);
      assert.equal(conceptRows[0].userId, author.id);
      assert.equal(conceptRows[0].actorId, reviewer.id);
      assert.equal(conceptRows[0].body, title);
      assert.equal(conceptRows[0].href, "/concepts/" + prefix + "?viewLanguage=fr");
      assert.equal(await db.pageRevision.count({ where: {
        pageType: "CONCEPT", pageId: concept.id, editSummary: "Concept reviewed"
      } }), 1);
      // Disabling problem reviews does not mute concept reviews.
      await db.concept.update({ where: conceptWhere, data: {
        status: "EXCELLENT", needsReviewAfterEdit: true, createdById: member.id
      } });
      await reviewConcept();
      assert.deepEqual((await conceptNotices()).map(n => n.userId), [author.id, member.id]);
      assert.equal((await db.concept.findUniqueOrThrow({ where: conceptWhere })).status, "EXCELLENT");
      await db.notificationPreference.create({ data: {
        userId: member.id, type: "CONCEPT_REVIEWED", enabled: false
      } });
      for (const createdById of [member.id, null]) {
        await db.concept.update({ where: conceptWhere, data: { createdById, needsReviewAfterEdit: true } });
        await reviewConcept();
        assert.equal((await db.concept.findUniqueOrThrow({ where: conceptWhere })).needsReviewAfterEdit, false);
        assert.equal((await conceptNotices()).length, 2);
      }
    } finally {
      if (concept) {
        await db.pageRevision.deleteMany({ where: { pageType: "CONCEPT", pageId: concept.id } });
        await db.concept.delete({ where: { id: concept.id } });
      }
      if (problem) {
        await db.pageRevision.deleteMany({ where: { pageType: "PROBLEM", pageId: problem.id } });
        await db.problem.delete({ where: { id: problem.id } });
      }
      await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
      await db.$disconnect();
    }
  });
