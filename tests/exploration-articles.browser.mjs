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

try {
  const { page: author, user } = await account("author", "OWNER");
  const collaborator = await account("writer", "ADMIN");
  const invitee = await account("reader", "ADMIN");
  const { page: mod } = await account("review", "ADMIN");
  const { page: guest } = await account("mobile", "ADMIN", 375);
  const member = await account("member");
  const moderator = await account("moderator", "MODERATOR");
  const visitor = await account(null);
  const title = "Initiation à la théorie des nœuds";
  const concept = await db.concept.create({ data: {
    slug: prefix, title: "Entrelacs " + prefix, bodyMarkdown: "Définition", bodyHtml: "<p>Définition</p>",
    language: "fr", createdById: user.id
  } });
  const problem = await db.problem.create({ data: {
    slug: prefix, title: "Une projection de $\\mathbb{R}^2$", language: "fr", bodyMarkdown: "Test", bodyHtml: "Test",
    authorId: user.id, status: "PUBLISHED", difficulty: 15, listed: true
  } });
  const translation = await db.problem.create({ data: {
    slug: prefix + "-en", title: "A projection", language: "en", bodyMarkdown: "Test", bodyHtml: "Test",
    authorId: user.id, status: "PUBLISHED", difficulty: 15, listed: true, translationGroupId: problem.translationGroupId,
    translatedFromProblemId: problem.id
  } });
  await db.problemAttempt.create({ data: {
    userId: user.id, problemId: translation.id, status: "SOLVED", solvedAt: new Date(), discussionUnlockAt: new Date()
  } });
  await editor(author, "/explorations/new");
  await author.locator('input[name=title]').fill(title);
  await author.locator('textarea[name=summary]').fill("Peut-on défaire un nœud sans couper la corde ?");
  await author.locator(".cm-content").first().click();
  await author.keyboard.insertText("## Le diagramme\n\nConsidérons $x^2$.\n\n[Exercice](/problems/" + prefix + ")\n\n## Les mouvements\n\nPour aller plus loin.");
  await author.locator("button.domain-picker-tile").filter({ hasText: /^Topologie$/ }).click();
  await author.getByText("Collaborateurs", { exact: true }).click();
  await author.locator("input[name=editors]").fill(moderator.user.profileSlug);
  await author.locator("button[value=draft]").click();
  await expect(author.locator(".essay-actions [role=alert]")).toContainText("administrateurs");
  await author.locator("input[name=editors]").fill([collaborator.user.profileSlug, invitee.user.profileSlug].join(", "));
  await author.getByText("Concepts principaux", { exact: true }).click();
  await author.locator(".additional-concept-links-editor input[type=search]").fill(prefix);
  await author.locator(".additional-concept-links-results button").first().click();
  await author.locator(".essay-form > details > summary").filter({ hasText: "Références" }).click();
  await author.locator(".problem-citation-card textarea").first().fill("Un ouvrage sur les nœuds");
  await submit(author, "draft");
  await author.waitForURL(/\/edit\?/, { timeout: 70000 });
  const draft = await db.explorationArticle.findFirstOrThrow({ where: { authorId: user.id } });
  const path = "/explorations/" + draft.slug;
  assert.equal(draft.publishedAt, null);
  assert.ok(draft.draft.bodyMarkdown.includes("diagramme"));
  assert.equal(draft.draft.citations.length, 1);
  assert.equal(draft.draft.topics.length, 1);
  for (const route of [path, path + "/history", path + "/edit", path + "/preview", "/explorations"]) {
    const res = await mod.goto(route);
    assert.ok(!(await res.text()).includes(title), "draft leaked to moderator on " + route);
  }
  await editor(collaborator.page, path + "/edit");
  await expect(collaborator.page.locator("[value=publish]")).toHaveCount(0);
  await collaborator.page.locator("textarea[name=summary]").fill("Peut-on toujours défaire un nœud sans couper la corde ?");
  await submit(collaborator.page, "preview");
  await expect(collaborator.page.locator(".essay-paper")).toContainText("toujours");
  await author.locator("button[value=publish]").click();
  await expect(author.locator(".essay-actions [role=alert]")).toContainText("changé");
  console.log("Private drafts, collaboration, preview and stale write protection OK");
  await editor(author, path + "/edit");
  await submit(author, "publish");
  await expect(author.locator(".essay-paper")).toContainText("toujours");
  await expect(author.locator(".essay-problem")).toContainText("Résolu");
  const published = await db.explorationArticle.findUniqueOrThrow({ where: { id: draft.id } });
  assert.equal(await db.explorationArticle.count({ where: { id: draft.id, contributors: { some: { id: invitee.user.id } } } }), 0);
  assert.equal(await db.explorationArticle.count({ where: { id: draft.id, contributors: { some: { id: collaborator.user.id } } } }), 1);
  assert.deepEqual(published.problemGroups, [problem.translationGroupId]);
  assert.deepEqual(published.conceptGroups, [concept.translationGroupId]);
  for (const { page } of [visitor, member, moderator]) {
    for (const route of ["/explorations", "/explorations/new", path, path + "/history", path + "/preview", path + "/edit",
      "/profile/" + user.profileSlug, "/search?q=Initiation", "/concepts/" + prefix]) {
      const response = await page.goto(route);
      const html = await response.text();
      assert.ok(!html.includes(title) && !html.includes("toujours défaire"), "content disclosed on " + route);
      await expect(page.locator('a[href^="/explorations"], .essay-shell')).toHaveCount(0);
    }
  }
  const sitemap = await visitor.page.request.get("/sitemap.xml");
  assert.equal(sitemap.status(), 200);
  assert.ok(!(await sitemap.text()).includes("/explorations"));
  console.log("Admin-only navigation, pages, search, profiles, backlinks and sitemap OK");
  await guest.goto(path);
  await expect(guest.locator(".essay-problem")).toContainText("projection");
  await expect(guest.locator(".essay-problem")).not.toContainText("Résolu");
  await expect(guest.locator(".essay-paper .katex").first()).toBeVisible();
  await expect(guest.locator(".essay-paper .problem-citations-reading")).toContainText("ouvrage");
  await expect(guest.locator(".essay-toc-mobile summary")).toBeVisible();
  await guest.locator(".essay-toc-mobile summary").click();
  await guest.locator(".essay-toc-mobile a").last().click();
  await expect(guest.locator("#section-les-mouvements")).toHaveCount(1);
  await fits(guest);
  await guest.screenshot({ path: "runtime/xa-mobile.png", fullPage: true });
  await author.evaluate(() => window.scrollTo(0, 0));
  await author.screenshot({ path: "runtime/xa-read.png" });
  await guest.goto("/explorations");
  await expect(guest.locator(".essay-list")).toContainText(title);
  await fits(guest);
  await guest.screenshot({ path: "runtime/xa-catalogue.png" });
  console.log("Publication, math, references, problem cards, mobile layout OK");
  await mod.goto(path);
  await mod.getByRole("button", { name: "Marquer comme relue" }).click();
  await expect(mod.locator(".essay-reviewed")).toBeVisible();
  for (const name of ["J’aime", "Favoris"]) {
    const button = mod.getByRole("button", { name: new RegExp(name) });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
  await mod.locator("textarea[name=comment]").fill("Préciser le sens de $x$.");
  await mod.locator("input[name=correction]").check();
  await mod.locator(".essay-discussion button[type=submit]").click();
  await expect(mod.locator(".essay-discussion article")).toContainText("Correction proposée");
  await mod.goto("/explorations?scope=saved");
  await expect(mod.locator(".essay-list")).toContainText(title);
  await editor(author, path + "/edit");
  await author.locator("[name=title]").fill("Confidentiel " + prefix);
  await submit(author, "draft");
  await expect(author.locator(".essay-actions [role=status]")).toContainText("enregistré");
  for (const route of [path, path + "/history", "/explorations", "/profile/" + user.profileSlug, "/search?q=Initiation"]) {
    const res = await guest.goto(route);
    assert.ok(!(await res.text()).includes("Confidentiel"), "pending edits leaked on " + route);
    await expect(guest.locator("body")).toContainText(title);
  }
  await guest.goto("/concepts/" + prefix);
  await expect(guest.locator('a[href*="' + path + '"]').first()).toBeVisible();
  await guest.goto("/problems/" + prefix);
  await expect(guest.locator('a[href*="' + path + '"]')).toHaveCount(0);
  console.log("Review, likes, bookmarks, corrections, public links and spoiler protection OK");
  await author.locator("[name=title]").fill(title + " II");
  await submit(author, "publish");
  await expect(author.locator(".essay-reader h1")).toContainText(title + " II");
  await expect(author.locator(".essay-reviewed")).toHaveCount(0);
  await guest.goto(path + "/history?version=1");
  await expect(guest.locator(".essay-reader h1")).toHaveText(title);
  await editor(collaborator.page, "/explorations/new?translate=" + draft.slug);
  await collaborator.page.locator("input[name=title]").fill("An introduction to knots");
  await submit(collaborator.page, "publish");
  await expect(collaborator.page.locator(".essay-reader h1")).toHaveText("An introduction to knots");
  await guest.goto("/explorations");
  await expect(guest.locator(".essay-row")).toHaveCount(1);
  await expect(guest.locator(".essay-list")).toContainText(title);
  await author.setViewportSize({ width: 375, height: 800 });
  await editor(author, path + "/edit");
  await fits(author);
  console.log("Republishing, review reset, history, translations and narrow editor OK");
  await author.locator("input[name=title]").fill("Temporary changes");
  await submit(author, "draft");
  await author.locator(".essay-discard summary").click();
  await author.locator(".essay-discard button").click();
  await expect(author.locator(".essay-list")).toContainText(title + " II");
  const afterDiscard = await db.explorationArticle.findUniqueOrThrow({ where: { id: draft.id } });
  assert.equal(afterDiscard.draft, null);
  assert.equal(afterDiscard.revision, 2);
  await mod.goto(path);
  await mod.locator(".essay-toolbar details summary").click();
  await mod.getByRole("button", { name: "Masquer l’exploration" }).click();
  await expect(mod.locator(".essay-list")).toBeVisible();
  for (const route of [path, path + "/history", "/profile/" + user.profileSlug, "/search?q=Initiation"]) {
    const res = await guest.goto(route);
    assert.ok(!(await res.text()).includes(title + " II"), "hidden article on " + route);
  }
  await mod.goto("/explorations?scope=hidden");
  await mod.getByRole("button", { name: "Rétablir" }).click();
  await expect(mod.locator(".essay-list")).not.toContainText(title + " II");
  await guest.context().addCookies([{ name: "math-woods-language", value: "en", url: baseURL }]);
  await guest.goto("/explorations");
  await expect(guest.locator(".essay-list")).toContainText("An introduction to knots");
  await expect(guest.locator(".essay-row")).toHaveCount(1);
  await fits(guest);
  console.log("Discard, moderation, restore and English navigation OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  const where = { authorId: { in: ids } };
  await db.explorationArticle.deleteMany({ where: { ...where, originalId: { not: null } } });
  await db.explorationArticle.deleteMany({ where });
  await db.problem.deleteMany({ where: { slug: prefix + "-en" } });
  await db.problem.deleteMany({ where: { slug: prefix } });
  await db.concept.deleteMany({ where: { slug: prefix } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
