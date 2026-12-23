// Guided exercises. Run against a disposable migrated PostgreSQL instance and a local Next server.
import { PrismaClient } from "@prisma/client";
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
  const { page: other } = await account("other");
  const problem = await db.problem.create({ data: {
    slug: prefix, title: prefix, authorId: user.id, language: "fr", bodyHtml: "<p>Exercice</p>",
    bodyMarkdown: "Exercice", hasGuidedExercise: true, qualityStatus: "REVIEWED",
    guidedExercises: { create: [0, 1].map(position => ({
      authorId: user.id, position, questions: { create: {
        promptMarkdown: "Question", promptHtml: "<p>Question</p>",
        hintMarkdown: "Aide", hintHtml: "<p>Aide</p>", answerMarkdown: "42", answerHtml: "<p>42</p>"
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
  await other.goto(url + problem.guidedExercises[1].id);
  await expect(other.locator(".guided-exercises-propose")).toBeVisible();
  await expect(other.locator("#guided-exercises").getByText("Modifier", { exact: true })).toHaveCount(0);
  const tabs = [author, await author.context().newPage()];
  await Promise.all(tabs.map(async (page, index) => {
    await page.goto(url + problem.guidedExercises[index].id);
    await page.locator("#guided-exercises").getByText("Modifier", { exact: true }).click();
    await expect(page.locator(".guided-exercise-delete")).toBeVisible();
    page.on("dialog", dialog => dialog.accept());
  }));
  await Promise.all(tabs.map(async page => {
    const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().includes(prefix));
    await page.locator(".guided-exercise-delete").click();
    assert.ok((await response).status() < 400);
  }));
  assert.equal(await db.guidedExercise.count({ where: { problemId: problem.id } }), 1);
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
