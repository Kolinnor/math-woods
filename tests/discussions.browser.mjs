// Run against a local build with DATABASE_URL and AUTH_SECRET shared by the test and app.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chromium, webkit, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), true);
const base = process.env.DISCUSSION_TEST_URL ?? "http://127.0.0.1:3000";
for (const url of [base, process.env.DATABASE_URL]) {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname), "Local tests only");
}
const db = new PrismaClient();
const tag = "thread-" + randomUUID().slice(0, 8);
const ids = [];
const text = bodyMarkdown => ({ bodyMarkdown, bodyHtml: `<p>${bodyMarkdown}</p>` });
const members = async (suffix, verified = true) => {
  const username = tag + suffix;
  const { id } = await db.user.create({ data: {
    username, profileSlug: username, emailVerifiedAt: verified ? new Date() : null
  } });
  ids.push(id);
  const token = randomUUID();
  await db.session.create({ data: {
    userId: id, expiresAt: new Date(Date.now() + 3600000),
    tokenHash: createHmac("sha256", process.env.AUTH_SECRET?.trim() || "development-only-change-me").update(token).digest("hex")
  } });
  return { id, token };
};

let problem, concept;
try {
  const a = await members("-author"), reader = await members("-reader"), unverified = await members("-new", false);
  problem = await db.problem.create({ data: {
    slug: tag, title: tag, authorId: a.id, language: "fr", ...text("Compare the terms."),
    thread: { create: {} }
  }, include: { thread: true } });
  concept = await db.concept.create({ data: { slug: tag, title: tag, language: "fr", ...text("An example.") } });
  const proof = await db.problemProof.create({ data: {
    problemId: problem.id, authorId: a.id, language: "fr", ...text("This is the solution. ".repeat(70))
  } });
  const routes = [
    [`/problems/${tag}/discussion`, "post", "POST", db.discussionPost, { threadId: problem.thread.id }],
    [`/concepts/${tag}/talk`, "post", "CONCEPT_TALK_POST", db.conceptTalkPost, { conceptId: concept.id }],
    [`/problems/${tag}/proofs/${proof.id}/discussion`, "comment", "PROOF_COMMENT", db.proofComment, { proofId: proof.id }]
  ];
  for (const [, , type, model, target] of routes) {
    for (let i = 0; i < 8; i++) await model.create({ data: {
      ...target, authorId: i === 1 ? reader.id : a.id, ...text(`A short message ${i}.`),
      ...(type === "POST" && i === 4 ? { type: "HINT" } : {})
    } });
  }
  for (const engine of [chromium, webkit]) {
    const mobile = engine === webkit, browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 },
        isMobile: mobile, hasTouch: mobile, ignoreHTTPSErrors: true });
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      const signIn = token => page.context().addCookies([
        { name: "math_woods_session", value: token, url: base, httpOnly: true },
        { name: "math-woods-language", value: mobile ? "fr" : "en", url: base }
      ]);
      await signIn(unverified.token);
      await page.goto(base + routes[0][0]);
      await expect(page.locator('.discussion-sign-in a[href*="verify"]')).toBeVisible();
      await expect(page.locator(".discussion-useful-button,.discussion-composer")).toHaveCount(0);
      await signIn(reader.token);
      for (const [pathname, prefix, type, model, where] of routes) {
        const rows = page.locator(".discussion-post");
        const composer = page.locator(".discussion-composer");
        const submit = composer.locator("button[type=submit]");
        await page.goto(base + pathname);
        await expect(composer.locator(".cm-content")).toBeVisible({ timeout: 18000 });
        await expect(submit).toBeDisabled();
        await expect(rows.locator(".cm-editor")).toHaveCount(0);
        const initial = await rows.count();
        const row = rows.nth(4);
        const id = Number((await row.getAttribute("id")).split("-").pop());
        assert.ok(await row.evaluate(el => el.offsetHeight < 140));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (type === "PROOF_COMMENT") {
          // The author name inside the summary is a separate profile link.
          await page.locator(".discussion-solution-header strong").click();
          await expect(page.locator(".discussion-solution-body")).toBeHidden();
          await page.locator(".discussion-jump").click();
        }
        if (type === "POST") {
          await expect(row).not.toContainText("A short message 4.");
          await row.locator(".hint-guard > button").click();
          await row.locator(".hint-confirmation button").first().click();
          await expect(row.locator(".hint-revealed")).toContainText("A short message 4.");
        }
        await composer.locator(".cm-content").fill("Independent draft");
        await expect(composer.locator('[name="bodyMarkdown"]')).toHaveValue("Independent draft");
        await page.evaluate(() => document.fonts.ready);
        await row.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
        const vote = row.locator(".discussion-useful-button");
        await expect(vote).toBeInViewport();
        // Measure at pointer-down, after the editor has scrolled its own cursor into view.
        await vote.evaluate(el => el.addEventListener("pointerdown", () => { window.beforeVote = scrollY; }, { once: true }));
        await vote.click();
        const scroll = await page.evaluate(() => window.beforeVote);
        assert.ok(scroll > 0);
        await expect(vote).toHaveAttribute("aria-pressed", "true");
        await expect(vote).toBeEnabled();
        assert.equal(await db.vote.count({ where: { userId: reader.id, targetType: type, targetId: id } }), 1);
        const afterVote = await page.evaluate(() => scrollY);
        assert.ok(Math.abs(afterVote - scroll) < 3, `Vote moved ${type} from ${scroll} to ${afterVote}`);
        await vote.click();
        await expect(vote).toBeEnabled();
        await expect(vote).toHaveAttribute("aria-pressed", "false");
        if (type === "POST") await expect(row.locator(".hint-revealed")).toBeVisible();
        if (type === "PROOF_COMMENT") await expect(page.locator(".discussion-solution-body")).toBeHidden();
        await row.locator(".discussion-text-action").click();
        const reply = row.locator(".discussion-reply-form");
        await expect(reply.locator(".cm-content")).toBeFocused();
        if (type === "POST") await expect(reply.locator(".discussion-reply-quote")).not.toContainText("A short message 4.");
        await reply.locator(".cm-content").fill("A reply");
        await reply.locator("button[type=submit]").click();
        await expect(row.locator(".discussion-feedback a")).toBeVisible({ timeout: 12000 });
        await expect(rows).toHaveCount(initial + 1);
        await expect(rows.last().locator(".discussion-reply-quote")).toHaveAttribute("href", `#${prefix}-${id}`);
        await expect(composer.locator(".cm-content")).toHaveText("Independent draft");
        const body = "Independent draft";
        await expect(composer.locator('[name="bodyMarkdown"]')).toHaveValue(body);
        // Simulate losing a response after the server already inserted the post.
        if (!mobile) {
          let saved = false;
          await page.route(base + pathname, async route => {
            if (route.request().method() !== "POST") return route.continue();
            const result = await route.fetch();
            saved = result.ok();
            await route.abort("failed");
          }, { times: 1 });
          await submit.click();
          await expect(composer.locator(".discussion-error")).toBeVisible({ timeout: 12000 });
          assert.ok(saved);
          await expect(composer.locator(".cm-content")).toHaveText(body);
          await expect(submit).toBeEnabled();
          assert.equal(await model.count({ where: { ...where, bodyMarkdown: body, deletedAt: null } }), 1);
        }
        await submit.dblclick({ delay: 50 });
        await expect(rows).toHaveCount(initial + 2, { timeout: 12000 });
        await expect(rows.last()).toBeInViewport();
        await expect(submit).toBeDisabled();
        assert.equal(await model.count({ where: { ...where, bodyMarkdown: body, deletedAt: null } }), 1);
        await page.reload();
        await expect(composer.locator(".cm-content")).toHaveText("");
        await rows.last().locator(".discussion-more summary").click();
        await rows.last().locator(".discussion-popover button").nth(1).click();
        const edit = rows.last().locator(".discussion-inline-form");
        await expect(edit.locator(".cm-content")).toBeFocused();
        await page.keyboard.press("Control+a");
        await page.keyboard.insertText(body + " edited");
        await expect(edit.locator('[name="bodyMarkdown"]')).toHaveValue(body + " edited");
        await edit.locator("button[type=submit]").click();
        await expect(rows.last().locator(".discussion-post-body")).toContainText(body + " edited");
        await rows.last().locator(".discussion-more summary").click();
        page.once("dialog", dialog => dialog.accept());
        await rows.last().locator(".discussion-delete-action").click();
        await expect(rows).toHaveCount(initial + 1);
        await row.locator(".discussion-more summary").click();
        await row.locator(".discussion-popover button").last().click();
        await row.locator(".discussion-report textarea").fill("Off topic");
        await row.locator(".discussion-report [type=submit]").click();
        await expect(row.locator(".discussion-feedback")).toBeVisible();
        await expect(row.locator(".discussion-report")).toHaveCount(0);
        const report = { reporterId: reader.id, targetType: type, targetId: id, status: "OPEN" };
        assert.equal(await db.report.count({ where: report }), 1);
        console.log(engine.name(), type, "OK");
      }
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  }
} finally {
  if (problem) await db.problem.delete({ where: { id: problem.id } });
  if (concept) await db.concept.delete({ where: { id: concept.id } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
