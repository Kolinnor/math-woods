// Dedicated disposable PostgreSQL instance only. No account or reference is reused.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { ELEMENTS_SLUG, euclidHref } from "../lib/euclid-embed.ts";

const baseURL = process.env.APP_URL;
assert.ok(["http://127.0.0.1:3210", "http://127.0.0.1:3211"].includes(baseURL));
const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "55436");
assert.ok(process.env.AUTH_SECRET);
const db = new PrismaClient();
const prefix = "elements-" + randomUUID().slice(-9), token = randomUUID();
const browser = await chromium.launch();
const expect = baseExpect.configure({ timeout: 25000 });
let author, work;
const errors = [];
const path = "/explorations/" + prefix;
const reference = "/library/references/" + ELEMENTS_SLUG;
async function reader(engine, width, language) {
  const page = await engine.newPage({ baseURL, viewport: { width, height: 840 }, isMobile: width < 500 });
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultNavigationTimeout(120000);
  page.setDefaultTimeout(25000);
  await page.context().addCookies([{ name: "math_woods_session", value: token, url: baseURL },
    { name: "math-woods-language", value: language, url: baseURL }]);
  return page;
}
try {
  author = await db.user.create({ data: {
    role: "MODERATOR", username: prefix, profileSlug: "goldfinch", emailVerifiedAt: new Date(),
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
  } });
  work = await db.libraryReference.create({ data: {
    slug: ELEMENTS_SLUG, canonicalTitle: "Éléments", referenceType: "BOOK", status: "PUBLISHED",
    authors: "Euclide", dedupeKey: prefix, translations: { create: { language: "fr", displayTitle: "Éléments" } }
  } });
  const authorId = author.id, referenceId = work.id;
  for (const book of ["I","II"]) await db.problem.create({ data: {
    slug: prefix + "-" + book.toLowerCase(), title: "Proposition du livre " + book, authorId, language: "fr",
    bodyMarkdown: "Énoncé", bodyHtml: "<p>Énoncé</p>", status: "PUBLISHED", listed: true,
    libraryReferences: { create: { referenceId, role: "SOURCE", locator: "Livre " + book + " - Proposition 1" } }
  } });
  const citations = [{ referenceId, role: "SOURCE", text: "Éléments", citationKey: "book", locator: "Livre I" }];
  const bodyMarkdown = "Voir les [48 propositions](#section--fold-les-propositions).\n\n## Introduction\n\n"
    + "Lire ce passage.\n\n".repeat(26)
    + ":::fold Les propositions\nPremière proposition\n:::\n\n:::fold Les propositions\nAutre passage\n:::\n\n"
    + "[Carte](" + euclidHref() + ")\n\n[Arbre](" + euclidHref(2) + ")\n\n## Conclusion";
  const fields = { title: "Parcourir les Éléments", summary: "Lire Euclide", bodyMarkdown,
    prerequisites: "", domainCodes: ["algebra"], citations };
  const entry = await db.explorationArticle.create({ data: {
    ...fields, slug: prefix, creationKey: prefix, authorId, revision: 1, language: "fr", publishedAt: new Date(),
    revisions: { create: { version: 1, snapshot: { ...fields, topics: [] } } }
  } });
  for (const [suffix, data] of Object.entries({
    draft: { publishedAt: null }, hidden: { hiddenAt: new Date() },
    text: { citations: [{ ...citations[0], referenceId: null }] },
    pending: { citations: [], draft: { ...fields, citations } },
    en: { language: "en", translationGroupId: entry.translationGroupId, title: "Reading the Elements" }
  })) await db.explorationArticle.create({ data: {
    slug: prefix + "-" + suffix, creationKey: suffix, authorId, language: "fr", title: suffix, citations, publishedAt: new Date(), ...data
  } });
  const guest = await browser.newPage({ baseURL });
  const publicMap = await guest.request.get("/api/library/euclid");
  assert.equal(publicMap.status(), 200);
  assert.equal((await publicMap.json()).length, 2);
  await guest.goto(reference);
  await expect(guest.locator(".reference-explorations")).toHaveCount(0);
  await guest.waitForLoadState("networkidle");
  await guest.locator("#carte-propositions summary").click();
  await expect(guest.locator("#carte-propositions svg[role=group]")).toBeVisible();
  const page = await reader(browser, 1240, "fr");
  await page.goto(reference);
  const links = page.locator(".reference-explorations a");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveText(fields.title);
  await links.click();
  const paper = page.locator(".essay-paper");
  const fold = paper.locator("#section--fold-les-propositions");
  await expect(fold).toHaveJSProperty("open", false);
  await expect(paper.locator(".essay-toc")).not.toContainText("Les propositions");
  await paper.getByRole("link", { name: "48 propositions" }).click();
  await expect(fold).toHaveJSProperty("open", true);
  await expect(paper.locator("#section--fold-les-propositions-2")).toHaveJSProperty("open", false);
  await expect(fold.locator("summary")).toBeInViewport();
  await page.getByRole("button", { name: "Retour au passage" }).click();
  await expect(paper.getByRole("link", { name: "48 propositions" })).toBeInViewport();
  console.log("PASS published catalogue matches, private edits excluded, folds and return");
  const map = paper.locator("#carte-propositions");
  await map.locator("summary").click();
  await expect(map.locator("svg[role=group]")).toBeVisible();
  const tree = paper.locator("#carte-propositions-2");
  await tree.locator("summary").click();
  await expect(tree.getByLabel("Livre", { exact: true })).toHaveValue("2");
  await expect(tree.getByText("Proposition du livre II")).toBeVisible();
  await tree.getByRole("button", { name: "Carte", exact: true }).click();
  await expect(tree.locator("svg[role=group]")).toBeVisible();
  await page.goto(path + "/edit");
  const editor = page.locator(".essay-composer .cm-content:visible");
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.locator(".essay-map-insert > button").click();
  const dialog = page.locator(".essay-map-insert dialog");
  await dialog.getByRole("combobox").selectOption("1");
  await dialog.getByRole("button", { name: "Insérer" }).click();
  await expect.poll(() => page.locator(".essay-form").evaluate(form => new FormData(form).get("bodyMarkdown")))
    .toContain(euclidHref(1));
  await page.locator(".essay-actions [value=preview]").click();
  await expect(page).toHaveURL(url => url.pathname.endsWith("/preview"), { timeout: 65000 });
  const draft = (await db.explorationArticle.findUniqueOrThrow({ where: { id: entry.id } })).draft;
  assert.ok(draft.bodyMarkdown.includes(euclidHref(1)), "Map saved to the draft");
  assert.match(draft.bodyMarkdown, /:::fold Les propositions\r?\nPremière proposition\r?\n:::/);
  await expect(paper.locator('details[id^="carte-propositions"]')).toHaveCount(3);
  await expect(paper.locator('details[id^="carte-propositions"] > summary').filter({ hasText: /Livre I$/ })).toHaveCount(1);
  console.log("PASS interactive map and tree, multiple instances, editor insertion and preview");
  const mobile = await webkit.launch();
  try {
    const phone = await reader(mobile, 360, "en");
    await phone.goto(reference + "?lang=en", { waitUntil: "networkidle" });
    await expect(phone.locator(".reference-explorations a")).toHaveText("Reading the Elements");
    await phone.goto(path + "?viewLanguage=fr#section--fold-les-propositions");
    await expect(phone.locator("#section--fold-les-propositions")).toHaveJSProperty("open", true);
    await phone.waitForLoadState("networkidle");
    await phone.locator("#carte-propositions-2 summary").click();
    await expect(phone.locator("#carte-propositions-2 select").first()).toHaveValue("2");
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await phone.waitForLoadState("networkidle");
    await phone.goto(euclidHref(2), { waitUntil: "networkidle" });
    await expect(phone.locator("#carte-propositions select").first()).toHaveValue("2");
    console.log("PASS mobile, direct links, library tree and preferred translation");
  } finally { await mobile.close(); }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  if (author) {
    await db.explorationArticle.deleteMany({ where: { authorId: author.id } });
    await db.problem.deleteMany({ where: { authorId: author.id } });
    if (work) await db.libraryReference.delete({ where: { id: work.id } });
    await db.user.delete({ where: { id: author.id } });
  }
  await db.$disconnect();
}
