import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";
import { chromium, webkit, expect } from "@playwright/test";

nextEnv.loadEnvConfig(process.cwd(), true);
const base = process.env.MEMBERS_TEST_URL ?? "http://127.0.0.1:3000";
for (const url of [base, process.env.DATABASE_URL]) {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname), "Local tests only");
}
const db = new PrismaClient();
const prefix = "presence-" + randomBytes(5).toString("hex");
const ids = [];
const output = "runtime/online-members";
mkdirSync(output, { recursive: true });

async function session(user, overrides = {}) {
  const token = randomBytes(32).toString("hex");
  await db.session.create({ data: {
    userId: user.id,
    tokenHash: createHmac("sha256", process.env.AUTH_SECRET?.trim() || "development-only-change-me").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + 3600000),
    ...overrides
  } });
  return token;
}

async function member(suffix, overrides = {}, sessionData = {}) {
  const username = prefix + "-" + suffix;
  const user = await db.user.create({ data: {
    username, profileSlug: username, emailVerifiedAt: new Date(), ...overrides
  } });
  ids.push(user.id);
  return { ...user, token: await session(user, sessionData) };
}

async function menu(viewer, expanded = true) {
  const response = await fetch(base + "/api/friends/menu" + (expanded ? "?members=1" : ""), {
    headers: { cookie: "math_woods_session=" + viewer.token + "; math-woods-language=fr" }
  });
  assert.equal(response.status, 200);
  return response.json();
}

try {
  assert.equal((await fetch(base + "/api/friends/menu?members=1")).status, 401);
  const viewer = await member("viewer");
  const baseline = (await menu(viewer)).otherMembers.length;
  if (!baseline) assert.equal((await menu(viewer, false)).labels.onlineShort, "Amis");
  const friend = await member("friend", { hideOnlineFromNonFriends: true });
  const guest = await member("guest", { emailVerifiedAt: null });
  await session(guest);
  const blocked = await member("blocked");
  const hidden = await member("hidden", { hideOnlineFromNonFriends: true });
  const deleted = await member("deleted", { deletedAt: new Date() });
  const expired = await member("expired", {}, { expiresAt: new Date(Date.now() - 60000) });
  const idle = await member("idle", {}, { lastSeenAt: new Date(Date.now() - 660000) });
  const connect = (a, b, status = "ACCEPTED") => db.friendship.create({
    data: { requesterId: a.id, addresseeId: b.id, status }
  });
  await connect(friend, viewer);
  await connect(blocked, viewer, "BLOCKED");
  await connect(viewer, idle);
  const closed = await menu(viewer, false);
  assert.deepEqual(closed.otherMembers, []);
  assert.equal(closed.labels.onlineShort, (baseline + 2) + " membres en ligne");
  const open = await menu(viewer);
  assert.equal(open.labels.onlineShort, closed.labels.onlineShort);
  assert.deepEqual(open.otherMembers.filter(m => ids.includes(m.id)).map(m => m.id), [guest.id]);
  assert.ok(open.friends.find(f => f.id === friend.id).online);
  assert.ok(!open.friends.find(f => f.id === idle.id).online);
  assert.ok((await menu(guest)).otherMembers.every(m => !m.canInvite));
  assert.ok(!(await menu(guest)).otherMembers.some(m => [deleted, expired, hidden].some(u => u.id === m.id)));
  console.log("PASS visibility, sessions, blocked users and verification");

  for (const [engine, locale, width, height] of [[chromium, "fr", 1280, 900], [webkit, "en", 360, 740]]) {
    const browser = await engine.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width, height } });
      await context.addCookies([
        { name: "math_woods_session", value: viewer.token, url: base, httpOnly: true },
        { name: "math-woods-language", value: locale, url: base }
      ]);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      page.setDefaultTimeout(20000);
      await page.goto(base + "/friends", { timeout: 120000, waitUntil: "domcontentloaded" });
      const root = page.locator(".friends-menu");
      await expect(root.locator("summary")).toContainText(locale === "fr" ? "membres en ligne" : "members online");
      await root.locator("summary").click();
      const link = root.locator('a[href="/profile/' + guest.profileSlug + '"]');
      await expect(link).toBeVisible({ timeout: 30000 });
      const panel = root.locator(".friends-menu-popover");
      const box = await panel.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height);
      await panel.screenshot({ path: output + "/" + locale + ".png" });
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), "Popover content fits");
      const search = root.locator(".friends-menu-search input");
      await search.fill("guest");
      await expect(link).toBeVisible();
      await expect(root.locator("button.friends-menu-row")).toHaveCount(0);
      await search.fill("");
      await root.locator(".friends-menu-settings-button").first().click();
      const hide = root.locator(".friends-menu-settings input").last();
      await panel.screenshot({ path: output + "/" + locale + "-settings.png" });
      await hide.click();
      await expect(hide).toBeChecked();
      await expect.poll(async () => (await menu(guest)).otherMembers.some(m => m.id === viewer.id)).toBe(false);
      assert.ok((await menu(friend)).friends.find(f => f.id === viewer.id).online);
      await hide.click();
      await expect(hide).not.toBeChecked();
      await root.locator(".friends-menu-settings-button").first().click();
      const invite = link.locator("..").locator(".friends-menu-invite");
      if (locale === "fr") {
        const inviteBox = await invite.boundingBox();
        assert.ok(inviteBox.x + inviteBox.width <= box.x + box.width, "Invite button fits");
        await invite.click();
        await expect(root.locator("dialog[open]")).toBeVisible();
        await root.locator("dialog[open] button[type=submit]").click();
        await expect(invite).toHaveCount(0);
        const pending = (await menu(viewer)).otherMembers.find(m => m.id === guest.id);
        assert.equal(pending.canInvite, false);
      } else {
        await expect(invite).toHaveCount(0);
        await link.click();
        await expect(page).toHaveURL(base + "/profile/" + guest.profileSlug + "?viewLanguage=" + locale, { timeout: 60000 });
      }
      assert.deepEqual(errors, []);
      console.log("PASS " + engine.name() + " " + locale);
    } finally {
      await browser.close();
    }
  }

  await connect(viewer, await member("second"));
  assert.equal((await menu(viewer)).labels.onlineShort, (baseline + 3) + " membres en ligne");
  await connect(viewer, await member("third"));
  for (const expanded of [true, false]) assert.equal((await menu(viewer, expanded)).labels.onlineShort, "3 amis en ligne");
  console.log("PASS threshold");
} finally {
  await db.user.deleteMany({ where: { id: { in: ids }, username: { startsWith: prefix } } });
  await db.$disconnect();
}
