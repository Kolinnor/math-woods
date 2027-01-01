// Run against a disposable migrated local PostgreSQL database and a local Next server.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";

const baseURL = process.env.APP_URL;
for (const url of [baseURL, process.env.DATABASE_URL]) {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname), "Local tests only");
}
assert.ok(process.env.AUTH_SECRET);
const db = new PrismaClient();
const prefix = "tracks-" + randomUUID().slice(-9);
const token = randomUUID();
const browser = await chromium.launch();
const expect = baseExpect.configure({ timeout: 25000 });
const body = bodyMarkdown => ({ bodyMarkdown, bodyHtml: "<p>" + bodyMarkdown + "</p>" });
const pageErrors = [];
async function newPage(engine, width, language, loggedIn = false) {
  const page = await engine.newPage({ baseURL, viewport: { width, height: 900 }, isMobile: width < 500 });
  page.on("pageerror", error => pageErrors.push(error.message));
  page.setDefaultTimeout(25000);
  page.setDefaultNavigationTimeout(120000);
  await page.context().addCookies([
    { name: "math-woods-language", value: language, url: baseURL },
    ...(loggedIn ? [{ name: "math_woods_session", value: token, url: baseURL }] : [])
  ]);
  return page;
}

try {
  const author = await db.user.create({ data: {
    username: prefix, profileSlug: prefix, emailVerifiedAt: new Date(),
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
  } });
  const authorId = author.id;
  const problem = await db.problem.create({ data: {
    slug: prefix, title: "Test de trois pistes", language: "fr", authorId, ...body("Énoncé"),
    qualityStatus: "REVIEWED", thread: { create: {} }
  } });
  const problemId = problem.id;
  const path = "/problems/" + prefix;
  const proofs = [];
  for (const n of [1, 2, 3]) proofs.push(await db.problemProof.create({ data: {
    problemId, authorId, language: "fr", ...body("Secret " + n)
  } }));
  const [first, second, third] = proofs;
  const hints = [];
  for (const [position, label, link] of [
    [0, "Fenêtre", { solutionGroupId: first.translationGroupId }],
    [1, "Consécutifs", { proofId: second.id }],
    [2, "Écarts", { proofId: third.id }],
    [3, "Glisser", { solutionGroupId: first.translationGroupId }]
  ]) hints.push(await db.problemHint.create({ data: { problemId, position, authorId, ...body(label), ...link } }));

  const guest = await newPage(browser, 1366, "fr");
  await guest.goto(path);
  const section = guest.locator("#problem-hints");
  const rows = section.locator(".problem-hints");
  await expect(rows).toHaveCount(3);
  await expect(section.locator(".problem-hint-revealed, select, #add-problem-hint")).toHaveCount(0);
  await expect(section).not.toContainText(prefix);
  await expect(rows.first()).toContainText("2 indications");
  await expect(guest.locator(".guest-content-view-gate")).toHaveCount(0);
  await section.screenshot({ path: "runtime/hint-tracks-fr.png" });
  await guest.setViewportSize({ width: 320, height: 800 });
  await section.screenshot({ path: "runtime/hint-tracks-narrow.png" });
  assert.ok(await section.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await guest.setViewportSize({ width: 1366, height: 850 });
  await rows.last().getByRole("button").click();
  await expect(section).toContainText("Écarts");
  await expect(section).not.toContainText(/Fenêtre|Consécutifs|Glisser/);
  await rows.first().getByRole("button").click();
  await expect(rows.first()).toContainText("Fenêtre");
  await expect(section).not.toContainText("Glisser");
  await rows.first().getByRole("button").click();
  await expect(rows.first()).toContainText("Glisser");
  await expect(section).not.toContainText("Consécutifs");
  await expect(guest.locator(".proof-reveal-gate")).not.toHaveAttribute("open", "");
  await guest.locator(".proof-reveal-gate summary").first().click();
  await expect(guest.locator("#solution-" + third.id + " .proof-hint-track")).toHaveText("Piste 3");
  console.log("PASS independent reveals, multiple hints, matching solution and guest restrictions");

  const translated = await db.problem.create({ data: {
    slug: prefix + "-en", title: "Approaches", language: "en", authorId, ...body("Problem"),
    translationGroupId: problem.translationGroupId, translatedFromProblemId: problemId,
    verificationMode: "AUTHOR_REVIEW", qualityStatus: "REVIEWED", thread: { create: {} }
  } });
  await db.problemProof.create({ data: {
    problemId: translated.id, authorId, language: "en", ...body("Hidden proof"),
    translationGroupId: third.translationGroupId, translatedFromProofId: third.id
  } });
  for (const index of [0, 2]) {
    const source = hints[index];
    await db.problemHint.create({ data: {
      problemId: translated.id, position: source.position, translationGroupId: source.translationGroupId,
      translatedFromHintId: source.id, solutionGroupId: source.solutionGroupId, authorId,
      ...body(index ? "Distances" : "Window")
    } });
  }
  const mobile = await webkit.launch();
  try {
    const english = await newPage(mobile, 360, "en");
    await english.goto(path + "-en?viewLanguage=en");
    const panel = english.locator("#problem-hints");
    await expect(panel.locator(".problem-hints")).toHaveCount(3);
    await expect(english.locator(".proof-reveal-gate, .proof-card")).toHaveCount(0);
    await expect(english.locator(".guest-content-view-gate")).toHaveCount(0);
    await panel.screenshot({ path: "runtime/hint-tracks-en.png" });
    await panel.getByRole("group", { name: "Approach 3" }).getByRole("button").click();
    await expect(panel).toContainText("Distances");
    await expect(panel).not.toContainText(/Window|Consécutifs|Glisser/);
    await panel.getByRole("group", { name: "Approach 2" }).getByRole("button").click();
    await expect(panel).toContainText("Consécutifs");
    await expect(panel.locator(".problem-hint-language")).toBeVisible();
    for (const width of [390, 360, 320]) {
      await english.setViewportSize({ width, height: 800 });
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    console.log("PASS mobile, partial translations, original fallback and gated solutions");
  } finally { await mobile.close(); }

  const editor = await newPage(browser, 1280, "fr", true);
  await editor.goto(path + "/edit");
  const cards = editor.locator("article.problem-hint-admin-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(1).locator("select")).toBeDisabled();
  await expect(cards.first().locator("select")).toHaveValue(first.translationGroupId);
  await cards.first().locator(".cm-content").first().waitFor();
  await cards.first().locator("select").selectOption(second.translationGroupId);
  await cards.first().locator("form").first().locator("button[type=submit]").last().click();
  await expect(editor).toHaveURL(url => url.searchParams.get("hints") === "updated");
  const translations = await db.problemHint.findMany({ where: { translationGroupId: hints[0].translationGroupId } });
  assert.ok(translations.length === 2 && translations.every(h => h.solutionGroupId === second.translationGroupId));
  await editor.goto(path);
  const composer = editor.locator("#add-problem-hint");
  await composer.locator("summary").click();
  await composer.locator("select").selectOption(third.translationGroupId);
  await composer.locator(".cm-content").first().fill("Indice supplémentaire");
  await composer.locator("button[type=submit]").last().click();
  const addedWhere = { problemId, bodyMarkdown: "Indice supplémentaire" };
  await expect.poll(() => db.problemHint.count({ where: addedWhere })).toBe(1);
  const added = await db.problemHint.findFirstOrThrow({ where: addedWhere });
  assert.equal(added.position, 4);
  assert.equal(added.solutionGroupId, third.translationGroupId);
  console.log("PASS editing across translations and adding a hint to an existing approach");

  await db.problemAttempt.create({ data: {
    userId: authorId, problemId, status: "SOLVED", solvedAt: new Date(), discussionUnlockAt: new Date()
  } });
  await editor.reload();
  const personal = editor.locator("#solution-hint");
  await personal.locator("summary").click();
  const picker = personal.locator("select");
  await expect(picker.locator("option")).toHaveCount(3);
  await expect(personal.locator(".cm-content")).toContainText("Écarts");
  await picker.selectOption(String(second.id));
  await expect(personal.locator(".cm-content")).toContainText("Consécutifs");
  await personal.locator(".cm-content").click();
  await editor.keyboard.press("ControlOrMeta+a");
  await editor.keyboard.insertText("Nouvelle version");
  await expect(personal.locator(".cm-content")).toHaveText("Nouvelle version");
  await personal.locator("button[type=submit]").last().click();
  await expect(editor).toHaveURL(url => url.searchParams.get("hintProof") === String(second.id));
  await expect(picker).toHaveValue(String(second.id));
  assert.equal((await db.problemHint.findUniqueOrThrow({ where: { proofId: second.id } })).bodyMarkdown, "Nouvelle version");
  assert.equal((await db.problemHint.findUniqueOrThrow({ where: { proofId: third.id } })).bodyMarkdown, "Écarts");
  console.log("PASS choosing and editing an older personal solution without changing the latest one");

  await db.problemHint.updateMany({ where: { id: added.id }, data: { solutionGroupId: null } });
  await guest.reload();
  await expect(rows).toHaveCount(4);
  await rows.first().getByRole("button").click();
  await expect(rows.first()).toContainText("Indice supplémentaire");
  await expect(section).not.toContainText("Écarts");
  await db.problemHint.deleteMany({ where: { problemId, id: { not: added.id } } });
  await db.problemHint.deleteMany({ where: { problemId: translated.id } });
  await guest.reload();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).not.toContainText("Piste");
  await expect(rows.first().locator(".problem-hint-revealed")).toHaveCount(0);
  assert.deepEqual(pageErrors, []);
  console.log("PASS general hints and legacy single-track layout");
} finally {
  await browser.close();
  await db.problem.deleteMany({ where: { slug: { in: [prefix, prefix + "-en"] } } });
  await db.user.deleteMany({ where: { username: prefix } });
  await db.$disconnect();
}
