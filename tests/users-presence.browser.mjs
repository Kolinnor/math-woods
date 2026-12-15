import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";
import { chromium, webkit, expect } from "@playwright/test";

nextEnv.loadEnvConfig(process.cwd(), true);
const base = process.env.MEMBERS_TEST_URL ?? "http://127.0.0.1:3000";
for (const url of [base, process.env.DATABASE_URL]) {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname), "Local tests only");
}
const db = new PrismaClient();
const prefix = "dir-" + randomBytes(4).toString("hex");
const ids = [];
const minutesAgo = minutes => new Date(Date.now() - minutes * 60_000);

async function session(user, minutes = 0, expiresAt = minutesAgo(-120)) {
  const token = randomBytes(32).toString("hex");
  await db.session.create({ data: {
    userId: user.id, lastSeenAt: minutesAgo(minutes), expiresAt,
    tokenHash: createHmac("sha256", process.env.AUTH_SECRET?.trim() || "development-only-change-me").update(token).digest("hex")
  } });
  return token;
}

async function member(suffix, data = {}, minutes = 0) {
  const username = prefix + "-" + suffix;
  const user = await db.user.create({ data: { username, profileSlug: username, emailVerifiedAt: new Date(), ...data } });
  ids.push(user.id);
  return { ...user, token: await session(user, minutes) };
}

async function counts(page) {
  const summary = page.locator(".users-presence");
  await expect(summary).toBeVisible();
  return Promise.all([".users-online-filter", ".users-recent"].map(async selector =>
    Number.parseInt(await summary.locator(selector).innerText(), 10)));
}

try {
  const viewer = await member("viewer");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
    await page.context().addCookies([{ name: "math-woods-language", value: "fr", url: base }]);
    await page.goto(base + "/users", { timeout: 120000 });
    const [online, recent] = await counts(page);
    const hidden = await member("hidden", { hideOnlineFromNonFriends: true });
    const hiddenFriend = await member("friend", { hideOnlineFromNonFriends: true });
    const visible = await member("visible");
    await session(visible);
    const blocker = await member("blocker");
    const blocked = await member("blocked");
    for (const [from, to, status] of [[blocker, viewer, "BLOCKED"], [viewer, blocked, "BLOCKED"], [viewer, hiddenFriend, "ACCEPTED"]]) {
      await db.friendship.create({ data: { requesterId: from.id, addresseeId: to.id, status } });
    }
    await member("deleted", { deletedAt: new Date() });
    await member("idle", {}, 15);
    await member("old", {}, 1445);
    const signedOut = await member("gone", {}, 90);
    await session(signedOut, 60);
    await db.session.deleteMany({ where: { userId: signedOut.id } });
    const last = await db.recentSessionActivity.findUniqueOrThrow({ where: { userId: signedOut.id } });
    assert.ok(last.lastSeenAt > minutesAgo(61));
    await session(signedOut, 130);
    await db.session.deleteMany({ where: { userId: signedOut.id } });
    assert.deepEqual((await db.recentSessionActivity.findUniqueOrThrow({ where: { userId: signedOut.id } })).lastSeenAt, last.lastSeenAt);

    const filter = page.locator(".users-online-filter");
    const rows = page.locator(".users-profile-link");
    await page.goto(base + "/users?sort=problems&q=" + prefix);
    assert.deepEqual(await counts(page), [online + 3, recent + 5]);
    await expect(filter).toContainText("en ligne");
    await expect(page.locator(".users-time-long")).toBeVisible();
    await filter.click();
    await expect(filter).toHaveAttribute("aria-current", "true");
    await expect(rows).toHaveCount(4);
    const profileUrls = async () => (await rows.evaluateAll(links => links.map(link => link.getAttribute("href")))).sort();
    const urls = users => users.map(user => "/profile/" + user.profileSlug).sort();
    assert.deepEqual(await profileUrls(), urls([viewer, visible, blocker, blocked]));
    await page.context().addCookies([{ name: "math_woods_session", value: viewer.token, url: base, httpOnly: true }]);
    await page.reload();
    assert.deepEqual(await counts(page), [online + 1, recent + 3]);
    await expect(rows).toHaveCount(2);
    assert.deepEqual(await profileUrls(), urls([viewer, visible]));
    // Change the setting from the open directory. The private friends menu
    // and the public filter should both reflect it without another navigation.
    const menu = page.locator(".friends-menu");
    await menu.locator("summary").click();
    await menu.locator(".friends-menu-settings-button").first().click();
    const hide = menu.locator(".friends-menu-settings input").last();
    await hide.click();
    await expect(hide).toBeChecked();
    await expect(rows).toHaveCount(1, { timeout: 10000 });
    assert.deepEqual(await profileUrls(), urls([visible]));
    assert.deepEqual(await counts(page), [online, recent + 2]);
    await hide.click();
    await expect(hide).not.toBeChecked();
    await expect(rows).toHaveCount(2);
    await menu.locator("summary").click();
    await page.locator(".users-search-field input").fill(hidden.username);
    await expect(page.locator(".users-list .empty-state")).toBeVisible();
    assert.deepEqual(await counts(page), [online + 1, recent + 3]);
    await filter.click();
    await expect(rows).toHaveAttribute("href", "/profile/" + hidden.profileSlug);
    assert.equal(new URL(page.url()).searchParams.get("sort"), "problems");
    await db.user.update({ where: { id: visible.id }, data: { hideOnlineFromNonFriends: true } });
    await page.reload();
    assert.deepEqual(await counts(page), [online, recent + 2]);
    await db.recentSessionActivity.update({ where: { userId: signedOut.id }, data: { lastSeenAt: minutesAgo(1445) } });
    await page.reload();
    assert.deepEqual(await counts(page), [online, recent + 1]);
    console.log("PASS public totals, private profiles, both block directions, search, duplicate sessions, logout and rolling expiry");
  } finally { await browser.close(); }

  for (let n = 0; n < 26; n++) await member("sorted-" + String(n).padStart(2, "0"));
  const mobile = await webkit.launch();
  try {
    const page = await mobile.newPage({ viewport: { width: 390, height: 790 }, isMobile: true });
    await page.context().addCookies([{ name: "math-woods-language", value: "en", url: base }]);
    await page.goto(base + "/users?online=1&q=" + prefix + "-sorted", { timeout: 60000 });
    await expect(page.locator(".users-time-short")).toBeVisible();
    await expect(page.locator(".users-online-filter")).toContainText("online");
    await expect(page.locator(".users-row")).toHaveCount(25);
    await page.locator(".pagination a").last().click();
    await expect(page.locator(".users-row")).toHaveCount(1);
    await page.locator(".users-sort-form select").selectOption("solved");
    await expect(page.locator(".users-row")).toHaveCount(25);
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get("online"), "1");
    assert.equal(params.get("q"), prefix + "-sorted");
    assert.equal(params.get("sort"), "solved");
    assert.equal(params.get("page"), null);
    for (const width of [390, 375, 360, 320]) {
      await page.setViewportSize({ width, height: 760 });
      assert.ok(await page.locator(".users-presence").evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    console.log("PASS mobile summary, sorting, filtering and pagination");
  } finally { await mobile.close(); }
} finally {
  await db.user.deleteMany({ where: { id: { in: ids }, username: { startsWith: prefix } } });
  await db.$disconnect();
}
