// Guided exercises. Run against a disposable migrated PostgreSQL instance and a local Next server.
import { PrismaClient } from "@prisma/client";
import katex from "katex";
import { randomUUID, createHmac } from "node:crypto";
import { chromium, expect as baseExpect } from "@playwright/test";
import assert from "node:assert/strict";

const baseURL = process.env.APP_URL;
assert.ok(["http://127.0.0.1:3210", "http://127.0.0.1:3211"].includes(baseURL));
const connection = new URL(process.env.DATABASE_URL);
assert.equal(connection.hostname, "127.0.0.1");
assert.equal(connection.port, "55436");
assert.ok(process.env.AUTH_SECRET);
const db = new PrismaClient();
const browser = await chromium.launch();
const expect = baseExpect.configure({ timeout: 25000 });
const prefix = "woods-" + randomUUID().slice(-9);
const ids = [];
const errors = [];
const formula = katex.renderToString(String.raw`P_n(X)=\sum_{k=0}^{n}(-1)^{n+k}D_{n+1,k+1}X^k = \prod_{i=1}^{n}(X-x_i)`, { displayMode: true });

async function account(name, role = "USER", width = 1280) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await context.addCookies([{ name: "math-woods-language", value: "fr", url: baseURL }]);
  let user;
  if (name) {
    const token = randomUUID();
    user = await db.user.create({ data: {
      role, username: prefix + name, profileSlug: prefix + name, emailVerifiedAt: new Date(),
      sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
        tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
    } });
    ids.push(user.id);
    await context.addCookies([{ name: "math_woods_session", value: token, url: baseURL }]);
  }
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  page.setDefaultNavigationTimeout(100000);
  page.on("pageerror", error => errors.push(error.message.slice(0, 170)));
  return { page, user };
}

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow < 2, page.url() + " overflows by " + overflow);
}

try {
  const { page: author, user } = await account("author", "USER", 390);
  const { page: guest } = await account(null, "USER", 375);
  const { page: other, user: solver } = await account("other");
  const problem = await db.problem.create({ data: {
    slug: prefix, title: prefix, authorId: user.id, language: "fr", bodyHtml: "<p>Exercice</p>",
    bodyMarkdown: "Exercice", hasGuidedExercise: true, qualityStatus: "REVIEWED",
    guidedExercises: { create: [0, 1].map(position => ({
      authorId: user.id, position, questions: { create: {
        promptMarkdown: "Question", promptHtml: "<p>Question</p>",
        hintMarkdown: "Aide", hintHtml: "<p>Aide</p>", answerMarkdown: "42", answerHtml: position ? "<p>42</p>" + formula : "<p>42</p>"
      } }
    })) }
  }, include: { guidedExercises: { orderBy: { position: "asc" } } } });
  const url = "/problems/" + prefix + "?guided=";
  await guest.goto(url + problem.guidedExercises[0].id);
  await expect(guest.locator(".guided-exercises-tab")).toHaveCount(2);
  await expect(guest.locator(".guided-exercises-propose")).toHaveCount(0);
  await expect(guest.locator(".guided-reveal")).toHaveCount(0);
  await guest.locator(".guided-chip.hint").click();
  await expect(guest.locator(".guided-reveal.hint")).toHaveText("Aide");
  await guest.locator(".guided-chip.answer").click();
  await expect(guest.locator(".guided-reveal.answer")).toHaveText("42");
  await fits(guest);
  // A missing stylesheet leaves the controls clickable but collapses the
  // heading, author and counts into a single line and exposes the guard field.
  const box = guest.locator("#guided-exercises");
  await expect(box.locator(".guided-step")).toHaveCSS("display", "grid");
  await expect(box.locator(".guided-step-number")).toHaveCSS("border-radius", "50%");
  await box.locator('[role="tab"]').last().click();
  await expect(box.locator(".guided-reveal")).toHaveCount(0);
  await box.locator(".guided-exercise-tools button").first().click();
  await box.locator(".guided-chip.hint").click();
  const math = box.locator(".katex-display");
  await expect(math).toBeVisible();
  for (const width of [320, 375, 1280]) {
    await guest.setViewportSize({ width, height: 900 });
    await fits(guest);
    assert.ok(await box.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "exercise must fit " + width);
    assert.ok(await box.locator("summary").evaluate(el => {
      const title = el.querySelector("strong").getBoundingClientRect();
      const count = el.querySelector(".guided-exercises-count").getBoundingClientRect();
      return title.right <= count.left || title.bottom <= count.top;
    }), "title and count must not collide");
    if (width < 400) {
      assert.ok(await math.evaluate(el => {
        el.scrollLeft = el.scrollWidth;
        return el.scrollLeft > 0 && ["auto", "scroll"].includes(getComputedStyle(el).overflowX);
      }), "the formula alone scrolls horizontally");
    }
  }
  await box.locator(".guided-exercise-tools button").first().click();
  await expect(box.locator(".guided-reveal.answer")).toHaveCount(0);
  await expect(box.locator(".guided-reveal.hint")).toBeVisible();
  await guest.setViewportSize({ width: 375, height: 900 });
  const { page: trusted } = await account("trusted", "MODERATOR", 320);
  await trusted.goto(url + problem.guidedExercises[0].id);
  await trusted.locator(".guided-exercise-author.editable").first().click();
  const picker = trusted.locator(".guided-author-popover");
  await expect(picker).toBeVisible();
  assert.ok(await picker.evaluate(el => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth + 1));
  await fits(trusted);
  await db.problemAttempt.create({ data: {
    userId: solver.id, problemId: problem.id, status: "SOLVED", solvedAt: new Date(), discussionUnlockAt: new Date()
  } });
  await other.goto(url + problem.guidedExercises[1].id);
  await expect(other.locator(".guided-exercises-propose")).toBeVisible();
  await expect(other.locator("#guided-exercises").getByText("Modifier", { exact: true })).toHaveCount(0);
  // A full proof is independent of the answers to the intermediate questions.
  await other.locator("#problem-solutions .add-proof > summary").click();
  const proof = "Une autre démonstration complète.";
  await other.locator("#write-solution .cm-content").first().click();
  await other.keyboard.insertText(proof);
  await other.locator('#write-solution button[type="submit"]').click();
  await expect(other.locator("#problem-solutions .proof-card")).toContainText(proof);
  await expect(other.locator("#solution-hint, #problem-hints")).toHaveCount(0);
  await guest.reload();
  await expect(guest.locator("#write-solution")).toHaveCount(0);
  const gate = guest.locator("#problem-solutions .proof-reveal-gate");
  await expect(gate).toBeVisible();
  await expect(gate.locator(".proof-card")).toBeHidden();
  await box.locator(".guided-exercise-tools button").first().click();
  await expect(box.locator(".guided-reveal.answer")).toBeVisible();
  await expect(gate.locator(".proof-card")).toBeHidden();
  await gate.locator("summary").click();
  await expect(gate.locator(".proof-card")).toContainText(proof);
  await expect(gate.locator(".proof-card")).toBeVisible();
  await fits(guest);

  const tabs = [author, await author.context().newPage()];
  await Promise.all(tabs.map(async (page, index) => {
    await page.goto(url + problem.guidedExercises[index].id);
    await page.locator("#guided-exercises").getByText("Modifier", { exact: true }).click();
    await expect(page.locator(".guided-exercise-delete")).toBeVisible();
    await expect(page.locator(".guided-fields-guard")).toHaveCSS("opacity", "0");
    await page.locator(".guided-fields-question .cm-content").first().waitFor();
    await fits(page);
    assert.ok(await page.locator(".guided-fields").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    page.on("dialog", dialog => dialog.accept());
  }));
  await Promise.all(tabs.map(async page => {
    const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().includes(prefix));
    await page.locator(".guided-exercise-delete").click();
    assert.ok((await response).status() < 400);
  }));
  assert.equal(await db.guidedExercise.count({ where: { problemId: problem.id } }), 1);
  await db.problem.update({ where: { id: problem.id }, data: { verificationMode: "AUTHOR_REVIEW" } });
  await guest.reload();
  await expect(guest.locator("#problem-solutions .quality-banner")).toHaveCount(1);
  await expect(guest.locator("#guided-exercises, .proof-reveal-gate, .proof-card")).toHaveCount(0);
  await other.reload();
  await expect(other.locator("#guided-exercises")).toBeVisible();
  await expect(other.locator(".proof-reveal-gate")).toBeVisible();
  await expect(other.locator("#solution-hint, #problem-hints")).toHaveCount(0);
  console.log("Guided exercises: proof publication, separate reveal and verification OK");
  await db.problemDomain.createMany({ data: ["other", "history-of-mathematics"].map((mscCode, position) => ({
    problemId: problem.id, domain: "OTHER", mscCode, position
  })) });
  for (const code of ["other", "history-of-mathematics"]) {
    await guest.goto("/problems?domainView=all&domain=" + code);
    const tiles = guest.locator("a.problem-domain-tile");
    await expect(tiles.last()).toContainText("Autre");
    const active = guest.locator("a.problem-domain-tile.active");
    await expect(active).toHaveCount(1);
    assert.equal(new URL(await active.getAttribute("href"), baseURL).searchParams.has("domain"), false);
    await expect(guest.locator('a[href*="/problems/' + prefix + '"]').first()).toBeVisible();
    await fits(guest);
  }
  console.log("Other and secondary history domain filters OK");
  assert.deepEqual(errors, []);
  console.log("Guided exercises: hints, answers, mobile, permissions and concurrent deletion OK");
} finally {
  await browser.close();
  await db.problem.deleteMany({ where: { slug: prefix } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
