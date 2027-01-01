// Run against an empty, disposable local database and a local Next server.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";

const base = process.env.APP_URL;
for (const url of [base, process.env.DATABASE_URL]) {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname), "Local tests only");
}
assert.ok(process.env.AUTH_SECRET);
const db = new PrismaClient();
const prefix = "activity-" + randomUUID().slice(-8);
const sessions = new Map();
const expect = baseExpect.configure({ timeout: 20000 });
const now = new Date();
const dateKey = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const yesterday = new Date(Date.parse(dateKey + "T12:00:00Z") - 86400000);
const ago = days => new Date(Date.parse(dateKey + "T12:00:00Z") - days * 86400000).toISOString().slice(0, 10);
const traffic = [150, 120, 119, 43, 42, 41, 39, 38, 37, 36, 8, 7, 6, 5, 4, 3, 2, 1]
  .map(n => ({ day: ago(n), pageLoads: 150 + n }));
let seeded = false;
const ids = [];
const problems = [];
async function member(role) {
  const token = randomUUID();
  const username = prefix + role;
  const user = await db.user.create({ data: {
    username, profileSlug: username, emailVerifiedAt: now, role,
    sessions: { create: {
      expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex")
    } }
  } });
  ids.push(user.id);
  sessions.set(role, token);
  return user.id;
}
async function visit(browser, role, lang, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.context().addCookies([
    { name: "math-woods-language", value: lang, url: base },
    { name: "math_woods_session", value: sessions.get(role), url: base }
  ]);
  await page.goto(base + "/moderation/performance", { timeout: 90000 });
  return page;
}

try {
  assert.equal(await db.user.count(), 0, "Use an empty local DB");
  assert.equal(await db.dailyPageTraffic.count(), 0, "Use an empty local traffic archive");
  await db.dailyPageTraffic.createMany({ data: traffic });
  seeded = true;
  const owner = await member("OWNER");
  const memberA = await member("ADMIN");
  const memberB = await member("USER");
  const createProblem = async (slug, data = {}) => {
    const p = await db.problem.create({ data: {
      title: slug, bodyMarkdown: "Test", bodyHtml: "<p>Test</p>", language: "fr",
      slug: prefix + slug, authorId: owner, ...data
    } });
    problems.push(p.id);
    return p;
  };
  const problem = await createProblem("-fr");
  const copy = await createProblem("-en", { language: "en", translationGroupId: problem.translationGroupId });
  await createProblem("-draft", { status: "DRAFT" });
  await createProblem("-unlisted", { listed: false });
  for (const problemId of [problem.id, copy.id]) {
    await db.problemFavorite.createMany({ data: [
      { problemId, userId: owner },
      { problemId, userId: memberA, createdAt: problemId === copy.id ? now : yesterday },
      { problemId, userId: memberB }
    ] });
    await db.problemAttempt.createMany({ data: [
      { problemId, userId: memberA, status: "SOLVED", solvedAt: yesterday, discussionUnlockAt: yesterday },
      { problemId, userId: memberB, status: "SOLVED", solvedAt: now, discussionUnlockAt: now },
      { problemId, userId: owner, status: "STARTED", discussionUnlockAt: now }
    ] });
  }

  for (const [engine, lang, width] of [[chromium, "fr", 1440], [webkit, "en", 375]]) {
    const browser = await engine.launch();
    try {
      const page = await visit(browser, "OWNER", lang, width);
      const table = page.locator("table");
      await expect(table).toBeVisible();
      const check = async (key, a, b, sum) => {
        const cells = table.locator('tr[data-metric="' + key + '"] td');
        await expect(cells).toHaveCount(8);
        const counts = await cells.allTextContents();
        assert.deepEqual([counts[0],counts[1],counts[7]], [a,b,sum].map(String), key);
      };
      await check("accounts", 3, 0, 3);
      await check("problems", 1, 0, 1);
      await check("solves", 1, 1, 2);
      await check("distinctProblems", 1, 1, 1);
      await check("solvers", 1, 1, 2);
      await check("likes", 1, 1, 2);
      await check("problemLikes", 1, 1, 2);
      await expect(page.getByRole("heading", { name: lang === "fr" ? "Activité du site" : "Site activity" })).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (process.env.ACTIVITY_SCREENSHOTS) await page.screenshot({path: "../activity-" + lang + ".png", fullPage:true});
      await page.locator('a[href$="?week=1"]').click();
      await page.waitForURL(/week=1/);
      await expect(table.locator('tr[data-metric="solves"] td').last()).toHaveText("0");
      await page.locator('a[href$="?period=all"]').click();
      const bars = page.locator("ol[data-dense]");
      await expect(bars.locator("li")).toHaveCount(151);
      await expect(table.locator('tr[data-metric="solves"] td').last()).toHaveText("2");
      await expect(table.locator('tr[data-metric="views"] td').nth(1)).toHaveText("151");
      await expect(table.locator('tr[data-metric="views"] td').last()).toHaveText("—");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (process.env.ACTIVITY_SCREENSHOTS) await page.screenshot({path: "../history-all-" + lang + ".png", fullPage:true});
      // Zoom by dragging backwards, also across missing days.
      const box = await bars.boundingBox();
      const x = n => box.x + box.width * (150.5 - n) / 151;
      await page.mouse.move(x(36), box.y + 20);
      await page.mouse.down();
      await page.mouse.move(x(42), box.y + 20, { steps: 4 });
      await page.mouse.up();
      await expect(page.locator('input[name="from"]')).toHaveValue(ago(42));
      await expect(page.locator('input[name="to"]')).toHaveValue(ago(36));
      await expect(bars.locator("li")).toHaveCount(7);
      await expect(table.locator('tr[data-metric="views"] td').nth(4)).toHaveText("—");
      await expect(table.locator('tr[data-metric="views"] td').first()).toHaveText("186");
      await page.locator('input[name="from"]').fill(ago(120));
      await page.locator('input[name="to"]').fill(ago(119));
      await page.locator('form:has(input[name="from"]) button').click();
      await expect(bars.locator("li")).toHaveCount(2);
      await expect(table.locator('tr[data-metric="views"] td').last()).toHaveText("539");
      await page.locator('a[href$="?period=all"]').click();
      await page.locator('a[href$="offset=7"]').click();
      await expect(table.locator('tr[data-metric="views"] td').first()).toHaveText("157");
      await expect(table.locator('tr[data-metric="solves"] td').last()).toHaveText("2");
      await page.goto(base + "/moderation/performance?from=0000-02-31&to=2099-12-01");
      await expect(bars.locator("li")).toHaveCount(7);
      if (engine === chromium) {
        await page.goto(base + "/moderation", { timeout: 90000 });
        await expect(page.getByText("Bilan quotidien")).toBeVisible();
        if (process.env.ACTIVITY_SCREENSHOTS) await page.screenshot({path: "../activity-summary.png"});
        const form = page.locator("#site-announcements");
        await expect(form.locator("form")).toBeHidden();
        await form.locator("summary").click();
        await expect(form.getByRole("button", { name: "Envoyer l’annonce" })).toBeVisible();
        const admin = await visit(browser, "ADMIN", "fr", width);
        await expect(admin).not.toHaveURL(/\/moderation\/performance/);
        await admin.goto(base + "/moderation");
        await expect(admin.getByText("Bilan quotidien")).toHaveCount(0);
        const user = await visit(browser, "USER", "fr", width);
        await expect(user).not.toHaveURL(/\/moderation\/performance/);
      }
      await page.waitForLoadState("networkidle");
    } finally { await browser.close(); }
    console.log("OK", lang, width);
  }
} finally {
  await db.problem.deleteMany({ where: { id: { in: problems } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  if (seeded) await db.dailyPageTraffic.deleteMany({ where: { day: { in: traffic.map(r => r.day) } } });
  await db.$disconnect();
}
