// Run against an isolated, migrated database and a matching local app.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";

const baseURL = process.env.MW_TEST_URL;
const connection = new URL(process.env.DATABASE_URL);
for (const url of [new URL(baseURL), connection]) assert.equal(url.hostname, "127.0.0.1");
assert.match(connection.pathname, /_test$/);
assert.ok(process.env.AUTH_SECRET);
const db = new PrismaClient();
assert.equal(await db.user.count(), 0, "Use a fresh disposable database");
const engine = process.env.MW_TEST_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch();
const expect = baseExpect.configure({ timeout: 15000 });
const type = "ANNOUNCEMENT_COMMENTED";
const ids = [];
const announcements = [];
const errors = [];

async function member(username, role = "USER", language = "fr", verified = true) {
  const token = randomUUID();
  const { id } = await db.user.create({ data: {
    username, profileSlug: username, role, emailVerifiedAt: verified ? new Date() : null,
    sessions: { create: {
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 3600000)
    } }
  } });
  ids.push(id);
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await context.addCookies([
    { name: "math_woods_session", value: token, url: baseURL },
    { name: "math-woods-language", value: language, url: baseURL }
  ]);
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message.slice(0, 180)));
  return { id, page };
}

async function announce(author, title) {
  const announcement = await db.announcement.create({ data: {
    createdById: author.id, title, bodyMarkdown: "Bonjour", bodyHtml: "<p>Bonjour</p>"
  } });
  announcements.push(announcement.id);
  return announcement;
}

async function reply(actor, announcement, text, recipients) {
  const { page } = actor;
  if (page.url() !== "about:blank") await page.waitForLoadState("networkidle");
  await page.goto("/announcements");
  const discussion = page.locator("article.panel").filter({ hasText: announcement.title }).locator(".announcement-discussion");
  await discussion.locator("summary").click();
  await discussion.locator(".cm-content").fill(text);
  await discussion.locator(".discussion-composer button[type=submit]").click();
  const where = { announcementId: announcement.id, authorId: actor.id, bodyMarkdown: text };
  await expect.poll(() => db.announcementComment.count({ where })).toBe(1);
  const { id } = await db.announcementComment.findFirstOrThrow({ where });
  const href = "/announcements#comment-" + id;
  const alerts = await db.notification.findMany({ where: { type, href }, orderBy: { userId: "asc" } });
  assert.deepEqual(alerts.map(n => n.userId), recipients.map(u => u.id).sort((a, b) => a - b));
  assert.ok(alerts.every(n => n.actorId === actor.id && n.body.includes(announcement.title)));
  await expect(page.locator("#comment-" + id)).toBeVisible();
  return id;
}

try {
  const owner = await member("ancient-tree", "OWNER");
  const admin = await member("sequoia", "ADMIN", "en");
  const other = await member("cedar", "ADMIN");
  const reader = await member("reader");
  const unverified = await member("unverified", "USER", "fr", false);
  const first = await announce(owner, "Nouveautés");
  const second = await announce(other, "Prochain concours");
  await unverified.page.goto("/announcements");
  await expect(unverified.page).toHaveURL(/settings\?verify=required/);

  const id = await reply(reader, first, "Merci pour cette annonce", [owner, admin]);
  const row = "#comment-" + id;
  const vote = ".discussion-useful-button";
  for (const [member, title] of [[owner, "Nouveau commentaire sur une annonce"], [admin, "New comment on an announcement"]]) {
    const { page } = member;
    await page.goto("/notifications");
    const link = page.locator("main .notification-item").filter({ hasText: first.title });
    await expect(link).toContainText(title);
    await page.waitForLoadState("networkidle");
    await link.click();
    await expect(page).toHaveURL(url => url.hash === row);
    await expect(page.locator(row)).toBeInViewport();
  }

  await owner.page.setViewportSize({ width: 320, height: 760 });
  const like = owner.page.locator(row).locator(vote);
  await expect(like).toHaveAttribute("aria-pressed", "false");
  await like.click();
  await expect(like).toBeEnabled();
  await expect(like).toHaveText("1");
  await expect(like).toHaveAttribute("aria-pressed", "true");
  assert.ok(await owner.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await owner.page.waitForLoadState("networkidle");
  await owner.page.reload();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(like).toBeVisible();
  const secondLike = admin.page.locator(row).locator(vote);
  await secondLike.click();
  await expect(secondLike).toBeEnabled();
  await expect(secondLike).toHaveText("2");
  await like.click();
  await expect(like).toBeEnabled();
  await expect(like).toHaveText("1");
  await expect(like).toHaveAttribute("aria-pressed", "false");
  assert.equal(await db.announcementLike.count(), 0);
  assert.equal(await db.announcementCommentLike.count({ where: { userId: admin.id, commentId: id } }), 1);

  await reply(owner, first, "De rien", [admin]);
  await reply(reader, second, "Bonne idée", [owner, admin, other]);
  await db.notificationPreference.create({ data: { userId: admin.id, type, enabled: false } });
  await reply(reader, first, "À bientôt", [owner]);
  await db.announcementComment.delete({ where: { id } });
  assert.equal(await db.announcementCommentLike.count({ where: { commentId: id } }), 0);
  assert.deepEqual(errors, []);
  console.log(engine.name(), "Announcement alerts, deep links, preferences, likes and cascade OK");
} finally {
  await browser.close();
  await db.announcement.deleteMany({ where: { id: { in: announcements } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
