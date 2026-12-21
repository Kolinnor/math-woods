// Run against a temporary migrated local database and a server using the same AUTH_SECRET.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { chromium, expect } from "@playwright/test";
import { conceptsToClassifyPage } from "../lib/concept-classification.ts";

const baseURL = process.env.MW_TEST_URL;
for (const url of [baseURL, process.env.DATABASE_URL]) {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(url).hostname));
}
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/test/);
const db = new PrismaClient();
const prefix = "classify-" + randomUUID().slice(-10);
const list = "/contributing/tasks/classify";
const browser = await chromium.launch();
const member = async (role, language) => {
  const token = randomUUID();
  const username = prefix + role;
  const user = await db.user.create({ data: {
    username, profileSlug: username, role, emailVerifiedAt: new Date(), conceptGuideAcknowledgedAt: new Date(),
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
  } });
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 900 } });
  await page.context().addCookies([
    { name: "math_woods_session", value: token, url: baseURL },
    { name: "math-woods-language", value: language, url: baseURL }
  ]);
  return { page, user };
};
try {
  assert.equal(await db.concept.count(), 0, "needs an empty disposable test database");
  const { page: reader, user: author } = await member("USER", "en");
  const { page, user } = await member("MODERATOR", "fr");
  const concept = (slug, title, extra = {}) => ({
    slug: prefix + slug, title, language: "fr", createdById: author.id, bodyMarkdown: title, bodyHtml: "<p>" + title + "</p>", ...extra
  });
  const pair = { translationGroupId: prefix, status: "REVIEWED", domainCodes: ["other"] };
  await db.concept.createMany({ data: [
    ...Array.from({ length: 20 }, (_, i) => concept("-item-" + i, "Concept " + i)),
    concept("-fr", "Produit scalaire", pair),
    concept("-en", "Inner product", { ...pair, language: "en" }),
    concept("-missing", "Hidden", { status: "MISSING" }),
    concept("-enigma", "Puzzle", { domainCode: "enigma" }),
    concept("-mixed", "Mixed", { domainCodes: ["other", "algebra"] }),
    concept("-known", "Known", { domainCode: "logic", translationGroupId: prefix + "-known" }),
    concept("-known-en", "Sibling", { translationGroupId: prefix + "-known", language: "en" })
  ] });
  const family = () => db.concept.findMany({ where: { translationGroupId: prefix }, orderBy: { language: "asc" } });
  const ids = (await family()).map(c => c.id);
  await db.internalLink.createMany({ data: ids.map((sourceId, index) => ({
    sourceId, sourceType: "CONCEPT", targetSlug: prefix + (index ? "-en" : "-fr"), exists: true
  })) });
  const last = await conceptsToClassifyPage(db, "fr", 99);
  assert.deepEqual([last.count, last.page, last.items.length], [21, 2, 1]);
  await reader.goto(list);
  await expect(reader.locator(".classify-summary").first()).toContainText("Inner product");
  await expect(reader.locator(".classify-toggle")).toHaveCount(0);
  await page.goto("/contributing/tasks");
  await expect(page.locator(".classify-link")).toContainText("Concepts à classer · 21");
  await page.locator(".classify-link").click();
  const first = page.locator(".classify-list li").first();
  await expect(first).toContainText("Produit scalaire");
  await expect(first).toContainText("2 liens entrants");
  await first.locator(".classify-toggle").click();
  await expect(first.locator(".domain-picker-tile").getByText("Autre", { exact: true })).toHaveCount(0);
  await first.getByRole("button", { name: "Enregistrer" }).click();
  await expect(first.getByRole("alert")).toHaveText("Choisissez au moins un domaine.");
  await expect(first.getByRole("alert")).toBeFocused();
  await expect(page.locator(".floating-friends-menu")).toBeHidden();
  await first.getByRole("button", { name: "Annuler" }).click();
  await expect(first.locator("form")).toHaveCount(0);
  await first.locator(".classify-toggle").click();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(first.locator(".domain-picker-grid")).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await first.locator(".domain-picker-tile").filter({ hasText: "Algèbre linéaire" }).click();
  await first.locator(".domain-picker-tile").filter({ hasText: "Géométrie" }).first().click();
  await expect(first.locator("input[name=domains]")).toHaveCount(2);
  // Simulate a concurrent edit after this user opened the picker.
  await db.concept.update({ where: { slug: prefix + "-fr" }, data: { updatedAt: new Date() } });
  await first.getByRole("button", { name: "Enregistrer" }).click();
  await expect(first.getByRole("alert")).toBeVisible();
  assert.ok((await family()).every(item => item.domainCode === "other"));
  const notices = await db.notification.count();
  await first.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Produit scalaire", { exact: true })).toHaveCount(0);
  await expect(page.locator(".classify-list > li")).toHaveCount(20);
  assert.equal(await db.notification.count(), notices);
  for (const item of await family()) {
    assert.equal(item.status, "REVIEWED");
    assert.equal(item.bodyMarkdown, item.title);
    assert.deepEqual(item.domainCodes, ["linear-algebra", "geometry"]);
    const revisions = await db.pageRevision.findMany({ where: { pageId: item.id, pageType: "CONCEPT" } });
    assert.equal(revisions.length, 1);
    assert.equal(revisions[0].editedById, user.id);
    assert.deepEqual(revisions[0].conceptSnapshot.domainCodes, item.domainCodes);
  }
  await page.goto("/contributing/tasks");
  await expect(page.locator(".classify-link")).toContainText("Concepts à classer · 20");
  // An intentional Other is still publishable, including by a regular member.
  await reader.goto("/concepts/new");
  const title = prefix + "-explicit";
  await reader.locator(".live-markdown-title-field .cm-content").fill(title);
  const fields = reader.locator(".domain-picker input[name=domains]");
  await expect(fields).toHaveCount(0);
  await reader.locator(".domain-picker-tile").filter({ hasText: "Other" }).click();
  await expect(fields).toHaveValue("other");
  await reader.locator(".content-editor-actions button[type=submit]").last().click();
  await reader.waitForURL(url => url.pathname === "/concepts/" + title, { timeout: 12000 });
  const created = await db.concept.findUniqueOrThrow({ where: { slug: title } });
  assert.deepEqual(created.domainCodes, ["other"]);
  assert.equal((await conceptsToClassifyPage(db, "en", 1)).count, 21);
  console.log("Classification checks passed.");
} finally {
  await browser.close();
  const ids = (await db.concept.findMany({ where: { slug: { startsWith: prefix } }, select: { id: true } })).map(c => c.id);
  await db.internalLink.deleteMany({ where: { sourceId: { in: ids }, sourceType: "CONCEPT" } });
  await db.pageRevision.deleteMany({ where: { pageId: { in: ids }, pageType: "CONCEPT" } });
  await db.concept.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { username: { startsWith: prefix } } });
  await db.$disconnect();
}
