// Run against a disposable migrated PostgreSQL instance and a local Next server.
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
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 }, hasTouch: width < 600 });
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

async function editor(page, path) {
  await page.goto(path);
  await page.locator(".cm-editor").first().waitFor();
}

async function submit(page, action) {
  await page.locator('.essay-actions [value="' + action + '"]').click();
  await expect(page.locator(".essay-actions button:disabled")).toHaveCount(0, { timeout: 60000 });
  const error = page.locator(".essay-actions [role=alert]");
  if (await error.count()) throw Error(await error.innerText());
}

async function toggle(page, name, pressed) {
  const button = page.getByRole("button", { name });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

try {
  const owner = await account("author", "OWNER");
  const writer = await account("writer", "MODERATOR");
  const reviewer = await account("review", "ADMIN");
  const mobile = await account("mobile", "MODERATOR", 375);
  const member = await account("member");
  await db.user.update({ where: { id: owner.user.id }, data: { displayName: "Ancient Tree" } });
  await db.user.update({ where: { id: writer.user.id }, data: { displayName: "Élodie du Bois" } });
  const author = owner.page;
  const reader = reviewer.page;
  const settings = "/settings?tab=notifications";
  const choices = 'input[name=enabledTypes][value^="ARTICLE_"]';
  await member.page.goto(settings);
  await expect(member.page.locator(choices)).toHaveCount(0);
  await mobile.page.goto(settings);
  await expect(mobile.page.locator(choices)).toHaveCount(5);
  const option = mobile.page.locator('input[value="ARTICLE_PUBLISHED"]');
  await expect(option).toBeChecked();
  await option.uncheck();
  await mobile.page.locator("form").filter({ has: option }).locator("button[type=submit]").click();
  await mobile.page.waitForURL(/updated=notifications/);
  await expect(option).not.toBeChecked();
  await fits(mobile.page);
  console.log("Trusted user preferences and mobile opt-out OK");

  await editor(mobile.page, "/explorations/new");
  await mobile.page.getByText("Collaborateurs", { exact: true }).tap();
  const mobileSearch = mobile.page.locator("input[name=editorSearch]");
  await mobileSearch.fill("ancient tree");
  await fits(mobile.page);
  await mobile.page.getByRole("option", { name: /Ancient Tree/ }).tap();
  await expect(mobile.page.locator(".essay-selected")).toContainText("Ancient Tree");
  await expect(mobile.page.locator("input[name=editors]")).toHaveValue(owner.user.profileSlug);
  await fits(mobile.page);
  await mobile.page.locator(".essay-selected button").tap();
  await expect(mobile.page.locator("input[name=editors]")).toHaveValue("");
  console.log("Multi-word owner name, mobile selection and removal OK");

  const secret = "Brouillon privé " + prefix;
  const title = "Le trèfle " + prefix;
  await editor(author, "/explorations/new");
  await author.locator('input[name=title]').fill(secret);
  await author.locator('textarea[name=summary]').fill("Peut-on défaire un nœud sans couper la corde ?");
  await author.locator(".cm-content").first().click();
  await author.keyboard.insertText("## Le diagramme\n\nConsidérons une boucle de ficelle dans l’espace.");
  await author.locator("button.domain-picker-tile").filter({ hasText: /^Topologie$/ }).click();
  await author.getByText("Collaborateurs", { exact: true }).click();
  const search = author.locator("input[name=editorSearch]");
  const results = author.locator(".essay-suggestions [role=option]");
  for (const excluded of [owner, member]) {
    await search.fill("@" + excluded.user.profileSlug);
    await expect(results).toHaveCount(0);
  }
  await search.fill("elodie du");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("Élodie du Bois");
  await author.locator("button[value=draft]").click();
  await expect(author.locator(".essay-actions [role=alert]")).toContainText("Choisissez une personne");
  await search.focus();
  await search.press("Enter");
  await expect(author.locator(".essay-selected button")).toHaveCount(1);
  await search.fill(writer.user.profileSlug);
  await expect(results).toHaveCount(0);
  await search.fill("@" + reviewer.user.profileSlug);
  await results.click();
  await expect(author.locator(".essay-selected button")).toHaveCount(2);
  await submit(author, "draft");
  await author.waitForURL(/\/edit\?/);
  const article = await db.explorationArticle.findFirstOrThrow({ where: { authorId: owner.user.id } });
  const path = "/explorations/" + article.slug;
  const where = { aggregationKey: { startsWith: "article:" + article.id + ":" } };
  const notices = () => db.notification.findMany({ where });
  const notice = (account, event) => db.notification.findFirst({
    where: { ...where, userId: account.user.id, title: event }
  });
  assert.equal((await notices()).length, 2);
  assert.ok(!JSON.stringify(await notices()).includes(secret));
  const invitation = await notice(writer, "invitation");
  await writer.page.goto("/notifications");
  await expect(writer.page.locator(".notification-page-list")).toContainText("vous invite à collaborer");
  await writer.page.locator('.notification-page-list a[href="/notifications/open/' + invitation.id + '"]').click();
  await expect(writer.page.locator(".cm-editor").first()).toBeVisible();
  assert.ok((await notice(writer, "invitation")).readAt);
  await submit(writer.page, "preview");
  await expect(writer.page.locator(".essay-paper")).toBeVisible();
  assert.equal(await notice(owner, "draft"), null);
  for (const suffix of [" I", " II"]) {
    await editor(writer.page, path + "/edit");
    await writer.page.locator("textarea[name=summary]").fill("Une question de topologie" + suffix);
    await submit(writer.page, "preview");
    await expect(writer.page.locator(".essay-paper")).toContainText("Le diagramme");
    await expect(writer.page.locator(".essay-reader")).not.toContainText("Une question de topologie");
    const saved = await db.explorationArticle.findUniqueOrThrow({ where: { id: article.id }, select: { draft: true } });
    assert.equal(saved.draft.summary, "Une question de topologie" + suffix);
  }
  assert.equal((await notices()).length, 3);
  assert.equal((await notice(owner, "draft")).body, "");
  console.log("Private invitations, silent preview and grouped draft edits OK");

  await editor(author, path + "/edit");
  await expect(author.locator(".essay-selected button")).toHaveCount(2);
  await author.locator(".essay-selected button").filter({ hasText: reviewer.user.profileSlug }).click();
  await expect(author.locator("input[name=editors]")).toHaveValue(writer.user.profileSlug);
  await author.locator("input[name=title]").fill(title);
  await submit(author, "publish");
  await expect(author.locator(".essay-reader h1")).toHaveText(title);
  assert.equal(await notice(owner, "draft"), null);
  assert.equal(await notice(reviewer, "invitation"), null);
  const announcement = await notice(reviewer, "publication");
  assert.equal(announcement.body, title);
  const audience = (await notices()).filter(n => n.title === "publication" && ids.includes(n.userId));
  assert.deepEqual(audience.map(n => n.userId).sort(), [writer.user.id, reviewer.user.id].sort());
  await db.user.update({ where: { id: reviewer.user.id }, data: { role: "USER" } });
  for (const route of ["/notifications", "/notifications/open/" + announcement.id]) {
    const response = await reader.goto(route);
    assert.ok(!(await response.text()).includes(title));
    assert.equal(new URL(reader.url()).pathname, "/notifications");
  }
  assert.equal((await notice(reviewer, "publication")).readAt, null);
  await db.user.update({ where: { id: reviewer.user.id }, data: { role: "ADMIN" } });
  const opened = [];
  reader.on("request", req => {
    if (req.url().includes("/notifications/open/")) opened.push([req.url(), req.headers()["next-router-prefetch"]]);
  });
  await reader.goto("/notifications");
  await expect(reader.locator(".notification-page-list")).toContainText("a publié « " + title + " »");
  await reader.locator(".notification-menu summary").click();
  await expect(reader.locator(".notification-popover .notification-item").first()).toContainText(title);
  await reader.waitForLoadState("networkidle");
  assert.deepEqual(opened, []);
  assert.equal((await notice(reviewer, "publication")).readAt, null);
  console.log("Initial audience, invitation revocation and role downgrade OK");

  await reader.goto(path);
  await expect(reader.locator(".essay-toc")).toHaveCount(0);
  await expect(reader.locator(".essay-rail .problem-rail-actions")).toBeVisible();
  await reader.getByRole("button", { name: "Non relu", exact: true }).click();
  await reader.getByRole("button", { name: "Marquer cette exploration comme relue" }).click();
  await expect(reader.locator(".forest-page-title-strip .concept-status-reviewed")).toBeVisible();
  assert.equal((await notice(owner, "review")).actorId, reviewer.user.id);
  const count = (await notices()).length;
  await toggle(reader, /À voir plus tard/, true);
  assert.equal((await notices()).length, count);
  await toggle(reader, /J’aime/, true);
  await mobile.page.goto(path);
  await mobile.page.getByRole("button", { name: "Actions de l’exploration" }).tap();
  await toggle(mobile.page, /J’aime/, true);
  assert.deepEqual((await notice(owner, "like")).reactionActorIds, [reviewer.user.id, mobile.user.id]);
  await toggle(mobile.page, /J’aime/, false);
  assert.equal((await notice(owner, "like")).actorId, reviewer.user.id);
  await toggle(reader, /J’aime/, false);
  assert.equal(await notice(owner, "like"), null);
  console.log("Review, private favorites and grouped reversible likes OK");

  for (const [event, message] of [["comment", "Merci !"], ["correction", "Préciser le sens de x."]]) {
    await reader.locator("textarea[name=comment]").fill(message);
    await reader.locator("input[name=correction]").setChecked(event === "correction");
    await reader.locator(".essay-discussion button[type=submit]").click();
    await expect(reader.locator(".essay-discussion article").first()).toContainText(message);
    assert.ok(await notice(owner, event));
    assert.ok(await notice(writer, event));
    assert.equal(await notice(reviewer, event), null);
  }
  const correction = await notice(writer, "correction");
  // Ensure the link still reaches the comment when it has left the first page.
  await db.explorationComment.createMany({ data: Array.from({ length: 31 }, () => ({
    articleId: article.id, authorId: reviewer.user.id, revision: 1, bodyHtml: "<p>Suite.</p>"
  })) });
  await writer.page.goto("/notifications");
  await writer.page.locator(".notification-menu summary").click();
  await writer.page.locator('.notification-popover a[href="/notifications/open/' + correction.id + '"]').click();
  await writer.page.waitForURL(/#comment-\d+$/);
  const anchor = new URL(writer.page.url()).hash;
  assert.match(anchor, /^#comment-\d+$/);
  await expect(writer.page.locator(anchor)).toContainText("Préciser le sens de x.");
  assert.ok((await notice(writer, "correction")).readAt);
  await reader.locator(anchor + " button").click();
  await expect(reader.locator(anchor)).toHaveCount(0);
  assert.equal(await notice(owner, "correction"), null);
  assert.equal(await notice(writer, "correction"), null);
  assert.ok(await notice(writer, "comment"));
  console.log("Distinct comments, correction links and deletion OK");

  await editor(writer.page, path + "/edit");
  await writer.page.locator("textarea[name=summary]").fill("Une question de topologie III");
  await submit(writer.page, "preview");
  await expect(writer.page.locator(".essay-paper")).toContainText("Le diagramme");
  await expect(writer.page.locator(".essay-reader")).not.toContainText("topologie III");
  assert.ok(await notice(owner, "draft"));
  await editor(author, path + "/edit");
  await expect(author.locator("textarea[name=summary]")).toHaveValue("Une question de topologie III");
  await author.locator("input[name=title]").fill(title + " II");
  await submit(author, "publish");
  await expect(author.locator(".essay-reader h1")).toHaveText(title + " II");
  assert.equal((await notice(writer, "contribution")).body, title + " II");
  assert.deepEqual(await notice(reviewer, "publication"), announcement);
  await editor(writer.page, "/explorations/new?translate=" + article.slug);
  await writer.page.locator("input[name=title]").fill("The trefoil");
  await submit(writer.page, "publish");
  await expect(writer.page.locator(".essay-reader h1")).toHaveText("The trefoil");
  const translated = await db.notification.findMany({ where: {
    userId: { in: ids }, type: { in: ["ARTICLE_PUBLISHED", "ARTICLE_COLLABORATION"] }, body: "The trefoil"
  } });
  assert.deepEqual(translated.map(n => [n.title, n.userId]), [["translation", owner.user.id]]);
  console.log("Targeted republication and translation OK");

  await reader.goto(path);
  await author.goto(path);
  const change = author.locator(".concept-status-controls");
  await change.locator("summary").click();
  await change.locator("textarea").fill("Revoir le dernier exemple.");
  author.once("dialog", dialog => dialog.accept());
  await change.locator("button[type=submit]").click();
  await expect(author.locator(".content-status-trigger")).toHaveText("Non relu");
  assert.equal(await notice(owner, "review"), null);
  assert.equal((await notice(reviewer, "reopened")).href, path + "/history?version=2");
  assert.equal((await notice(writer, "reopened")).actorId, owner.user.id);
  assert.equal(await notice(owner, "reopened"), null);
  await mobile.page.goto(path);
  await mobile.page.getByRole("button", { name: "Non relu", exact: true }).tap();
  await mobile.page.locator(".content-status-panel button[type=submit]").tap();
  await expect(mobile.page.locator(".concept-status-reviewed")).toBeVisible();
  assert.equal(await notice(reviewer, "reopened"), null);
  assert.equal((await notice(owner, "review")).actorId, mobile.user.id);
  // A decision from a tab opened before the new review must not undo it.
  const stale = reader.locator(".concept-status-controls");
  await stale.locator("summary").click();
  await stale.locator("textarea").fill("Raison ancienne");
  reader.once("dialog", dialog => dialog.accept());
  await stale.locator("button[type=submit]").click();
  await expect(stale.locator("[role=alert]")).toContainText("Actualisez la page");
  assert.equal(await db.explorationArticleReviewEvent.count({ where: { articleId: article.id } }), 3);
  assert.equal((await notice(owner, "review")).actorId, mobile.user.id);
  console.log("Review notifications, mobile re-review and stale decisions OK");
  await reader.locator(".essay-moderation summary").click();
  await reader.getByRole("button", { name: "Masquer l’exploration" }).click();
  await expect(reader.locator(".essay-list")).toBeVisible();
  assert.equal((await notices()).length, 1);
  assert.equal((await notice(owner, "hidden")).body, "");
  await reader.goto("/explorations?scope=hidden");
  await reader.getByRole("button", { name: "Rétablir" }).click();
  await expect(reader.locator(".essay-list")).not.toContainText(title);
  assert.equal((await notices()).length, 1);
  assert.equal((await notice(owner, "restored")).body, title + " II");
  console.log("Moderation cleanup and restoration OK");

  await editor(author, "/explorations/new");
  await author.locator('input[name=title]').fill(secret);
  await author.getByText("Collaborateurs", { exact: true }).click();
  await search.fill(mobile.user.profileSlug);
  await results.click();
  await submit(author, "draft");
  await author.waitForURL(/\/edit\?/);
  const pending = { userId: mobile.user.id, title: "invitation" };
  assert.equal(await db.notification.count({ where: pending }), 1);
  await author.locator(".essay-discard summary").click();
  await author.locator(".essay-discard button").click();
  await author.waitForURL(/scope=mine/);
  assert.equal(await db.notification.count({ where: pending }), 0);
  console.log("Discarded draft cleanup OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  const where = { authorId: { in: ids } };
  await db.explorationArticle.deleteMany({ where: { ...where, originalId: { not: null } } });
  await db.explorationArticle.deleteMany({ where });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
