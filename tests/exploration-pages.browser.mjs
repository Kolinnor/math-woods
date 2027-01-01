// Run with the same disposable database and local server as exploration-articles.browser.mjs.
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
const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const expect = baseExpect.configure({ timeout: 25000 });
page.setDefaultNavigationTimeout(100000);
const errors = [];
page.on("pageerror", error => errors.push(error.message.slice(0, 170)));
const token = randomUUID();
const slug = "pages-" + randomUUID().slice(-9);
const path = "/explorations/" + slug;
const paper = page.locator(".essay-paper");
const topPager = paper.locator('.essay-pagination[data-position="top"]');
const pager = paper.locator('.essay-pagination[data-position="bottom"]');
const jump = pager.getByRole("combobox");
const editorBottom = page.locator('.essay-composer .essay-pagination[data-position="bottom"]');
const tools = page.locator(".essay-page-tools");
const editor = page.locator(".essay-composer .cm-content:visible");
const select = tools.getByRole("combobox", { name: "Page à modifier" });
const pageName = tools.getByRole("textbox", { name: "Nom interne de la page" });
async function renamePage(value) {
  await tools.getByRole("button", { name: "Renommer cette page" }).click();
  await pageName.fill(value);
  await pageName.press("Enter");
}
const privateNames = ["Croquis initial", "Plan de preuve", "Pistes internes"];
async function checkPrivate() {
  // Client navigation can keep the earlier editor hydration script in this tab.
  // Check visible text and the full response sent on a fresh reader request.
  const response = await page.request.get(page.url());
  assert.equal(response.status(), 200);
  const html = await response.text(), visible = await page.locator("body").innerText();
  for (const name of privateNames) {
    assert.equal(html.includes(name), false);
    assert.equal(visible.includes(name), false);
  }
}

async function submit(intent) {
  await page.locator('.essay-actions [value="' + intent + '"]').click();
  await expect(page.locator(".essay-actions button:disabled")).toHaveCount(0, { timeout: 60000 });
  const error = page.locator(".essay-actions [role=alert]");
  if (await error.count()) throw Error(await error.innerText());
}
async function add(text) {
  await tools.getByRole("button", { name: "Ajouter une page" }).click();
  await editor.click();
  await page.keyboard.insertText(text);
}
async function fits() {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

try {
  const author = await db.user.create({ data: {
    role: "ADMIN", username: slug, displayName: "Camille", profileSlug: slug, emailVerifiedAt: new Date(),
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
  } });
  await context.addCookies([{ name: "math_woods_session", value: token, url: baseURL },
    { name: "math-woods-language", value: "fr", url: baseURL }]);
  const problem = await db.problem.create({ data: { slug, title: "La somme de deux triangles", language: "fr",
    bodyMarkdown: "Prouver cette identité.", bodyHtml: "Exercice", status: "PUBLISHED", difficulty: 4, listed: true, authorId: author.id } });
  const fields = { title: "Les nombres triangulaires", summary: "Comment compter les points d’un triangle ?",
    prerequisites: "Somme des entiers", domainCodes: ["algebra"], bodyMarkdown: "## Un escalier de points\n\nLa première rangée contient un point." };
  const entry = await db.explorationArticle.create({ data: {
    ...fields, slug, language: "fr", authorId: author.id, creationKey: slug, revision: 1, publishedAt: new Date(),
    revisions: { create: { version: 1, snapshot: { ...fields, topics: [], citations: [] } } }
  } });
  await page.goto(path);
  await expect(paper).toContainText("Un escalier");
  await expect(paper.locator(".pagination")).toHaveCount(0);
  await expect(paper.locator(".essay-toc")).toHaveCount(0);
  await page.goto(path + "/edit");
  await expect(editor).toContainText("Un escalier");
  await expect(select.locator("option").first()).toHaveText("Page 1 sur 1");
  await expect(editorBottom).toHaveCount(0);
  await expect(tools.getByRole("button", { name: "Page suivante" })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 780 });
  await fits();
  assert.ok(await tools.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({ width: 1280, height: 900 });
  // A chapter on the same page is available even before adding another page.
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n\n[Aller à la fin](#section-conclusion)\n\n" + "Une rangée de plus.\n\n".repeat(24) + "##### Conclusion\n\nVoilà.\n\n###### La somme $T_n$\n\nUne identité.");
  await page.locator('.essay-composer button[title="Ajouter un lien"]:visible').click();
  const chapterMenu = page.locator(".markdown-link-menu:visible");
  await chapterMenu.getByLabel("Type de lien").selectOption("chapter");
  await expect(chapterMenu.getByLabel("Chapitre de destination").locator('option[value="section-conclusion"]')).toHaveText("Conclusion");
  await page.keyboard.press("Escape");
  await renamePage(privateNames[0]);
  await expect(select.locator("option").first()).toContainText(privateNames[0]);
  await add("## Pour aller plus loin\n\nQue vaut $T_n + T_{n+1}$ ?\n\n[Exercice](/problems/" + slug + ")\n\n##### Les propositions\n\nFin.\n\n:::fold Liste des 48 propositions\nProposition 1\n:::");
  await expect(select.locator("option:checked")).toHaveText("Page 2 sur 2");
  await renamePage(privateNames[2]);
  await add("## Deux escaliers pour un rectangle\n\nOn juxtapose deux copies de l’escalier.\n\nOn obtient alors $2T_n = n(n+1)$.");
  await renamePage(privateNames[1]);
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n\nLire la suite ");
  await page.keyboard.press("Shift+Home");
  await page.locator('.essay-composer button[title="Ajouter un lien"]:visible').click();
  const menu = page.locator(".markdown-link-menu:visible");
  await menu.getByLabel("Type de lien").selectOption("page");
  await expect(menu.getByLabel("Page de destination").locator('option[value="3"]')).toHaveJSProperty("disabled", true);
  await expect(menu.getByLabel("Page de destination").locator('option[value="2"]')).toHaveText("Page 2 · " + privateNames[2]);
  await menu.getByLabel("Page de destination").selectOption("2");
  await menu.locator(".markdown-link-menu-actions button").last().click();
  await expect.poll(() => page.locator(".essay-form").evaluate(form =>
    new FormData(form).getAll("bodyMarkdown")[2])).toContain("[Lire la suite](#page-2) ");
  async function linkSelection(label) {
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\n\n" + label);
    await page.keyboard.press("Shift+Home");
    await page.locator('.essay-composer button[title="Ajouter un lien"]:visible').click();
  }
  await linkSelection("48 propositions");
  await menu.getByLabel("Type de lien").selectOption("chapter");
  await menu.getByLabel("Chapitre de destination").selectOption("page-2-section-les-propositions");
  await menu.locator(".markdown-link-menu-actions button").last().click();
  await expect.poll(() => page.locator(".essay-form").evaluate(form =>
    new FormData(form).getAll("bodyMarkdown")[2])).toContain("[48 propositions](#page-2-section-les-propositions)");
  await linkSelection("Ouvrir la liste");
  await menu.getByLabel("Type de lien").selectOption("chapter");
  await menu.getByLabel("Chapitre de destination").selectOption("page-2-section--fold-liste-des-48-propositions");
  await menu.locator(".markdown-link-menu-actions button").last().click();
  const destination = paper.getByRole("link", { name: "Lire la suite", exact: true });
  await tools.getByRole("combobox", { name: "Déplacer cette page" }).selectOption("1");
  await expect(select).toHaveValue("1");
  await expect(select.locator("option:checked")).toContainText(privateNames[1]);
  await expect(editor).toContainText("Deux escaliers");
  await page.reload();
  await expect(select.locator("option")).toHaveCount(3);
  await select.selectOption("1");
  await expect(editor).toContainText("Deux escaliers");
  await expect(select.locator("option:checked")).toContainText(privateNames[1]);
  await tools.getByRole("button", { name: "Ajouter une page" }).click();
  await renamePage("Temporaire");
  await page.locator(".essay-actions [value=publish]").click();
  await expect(page.locator(".essay-actions [role=alert]")).toContainText("page 3 est vide");
  page.once("dialog", dialog => dialog.accept());
  await tools.getByRole("button", { name: "Supprimer cette page" }).click();
  await expect(editor).toContainText("Pour aller plus loin");
  await expect(select.locator("option:checked")).toContainText(privateNames[2]);
  await select.selectOption("1");
  await page.setViewportSize({ width: 375, height: 880 });
  await renamePage("X".repeat(80));
  await fits();
  await expect(editorBottom.locator("option:checked")).toContainText("X".repeat(80));
  await tools.getByRole("button", { name: "Page précédente" }).click();
  await expect(editor).toContainText("Un escalier");
  await expect(editorBottom.getByRole("button", { name: "Page précédente" })).toHaveCount(0);
  await editorBottom.getByRole("combobox", { name: "Aller à la page" }).selectOption("2");
  await expect(editor).toContainText("Pour aller plus loin");
  await expect(select).toHaveValue("2");
  await expect(select).toBeInViewport();
  await editorBottom.getByRole("button", { name: "Page précédente" }).click();
  await expect(editor).toContainText("Deux escaliers");
  await expect(select).toHaveValue("1");
  await renamePage(privateNames[1]);
  await submit("preview");
  await expect(page.locator(".forest-page-hero-kicker")).toHaveCount(0);
  await expect(page.locator(".forest-page-title-strip .forest-page-hero-description")).toHaveText("Aperçu du brouillon");
  await expect(jump.locator("option:checked")).toHaveText("Page 2 sur 3");
  await expect(paper).toContainText("Deux escaliers");
  await expect(paper.locator(".prose-math").filter({ hasText: "Pour aller plus loin" })).toHaveCount(0);
  await checkPrivate();
  await expect(topPager).toHaveText("Page 2 sur 3");
  await topPager.getByRole("link", { name: "Page précédente" }).click();
  await expect(paper).toContainText("Un escalier");
  await expect(topPager.locator("a")).toHaveCount(1);
  await jump.selectOption({ label: "Page 2 sur 3" });
  await expect(page).toHaveURL(url => url.pathname === path + "/preview" &&
    url.searchParams.get("page") === "2" && url.hash === "#exploration-text");
  const crossLink = paper.getByRole("link", { name: "48 propositions", exact: true });
  await expect(crossLink).toHaveAttribute("href", "?page=3#section-les-propositions");
  await expect(jump).toBeEnabled();
  await crossLink.click();
  await expect(paper.locator("#section-les-propositions")).toBeInViewport();
  await page.getByRole("button", { name: "Retour au passage" }).click();
  await expect(crossLink).toBeInViewport();
  const toFold = paper.getByRole("link", { name: "Ouvrir la liste" });
  await expect(toFold).toHaveAttribute("href", "?page=3#section--fold-liste-des-48-propositions");
  await expect(jump).toBeEnabled(); // Back restores the HTML before the click handlers are ready.
  await toFold.click();
  const fold = paper.locator("#section--fold-liste-des-48-propositions");
  await expect(fold).toHaveJSProperty("open", true);
  await expect(fold.locator("summary")).toBeInViewport();
  await page.getByRole("button", { name: "Retour au passage" }).click();
  await expect(toFold).toBeInViewport();
  await expect(destination).toHaveAttribute("href", "?page=3#exploration-text");
  await destination.click();
  await expect(page).toHaveURL(url => url.pathname === path + "/preview" &&
    url.searchParams.get("page") === "3" && url.hash === "#exploration-text");
  await expect(jump.locator("option:checked")).toHaveText("Page 3 sur 3");
  await expect(paper.locator(".essay-problem")).toContainText(problem.title);
  await expect(page.getByRole("link", { name: "Reprendre la rédaction" })).toHaveAttribute("href", path + "/edit?page=3");
  await page.goto(path + "?page=2");
  await expect(paper).toContainText("Un escalier");
  await expect(paper.locator(".pagination")).toHaveCount(0);
  console.log("Legacy article, draft isolation, page order, local recovery and preview OK");

  await page.goto(path + "/edit?page=2");
  await expect(editor).toContainText("Deux escaliers");
  await expect(select.locator("option:checked")).toContainText(privateNames[1]);
  await fits();
  await tools.evaluate(node => node.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: "runtime/xa-pages-editor.png" });
  await submit("publish");
  await expect(jump.locator("option:checked")).toHaveText("Page 2 sur 3");
  await expect(paper.locator(".prose-math .katex")).toBeVisible();
  await expect(paper.locator(".prose-math").filter({ hasText: "Un escalier" })).toHaveCount(0);
  const toc = paper.locator(".essay-toc");
  await toc.locator("summary").click();
  await expect(toc.getByText("Les propositions")).toHaveAttribute("href", path + "?viewLanguage=fr&page=3#section-les-propositions");
  await expect(toc.locator(".katex")).toBeVisible();
  await fits();
  await toc.screenshot({ path: "runtime/xa-toc-mobile.png" });
  await toc.locator("summary").click();
  await expect(destination).toHaveAttribute("href", "?viewLanguage=fr&page=3#exploration-text");
  await expect(destination).toHaveCSS("text-decoration-line", "underline");
  await fits();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "runtime/xa-pages-mobile.png" });
  const published = await db.explorationArticle.findUniqueOrThrow({ where: { id: entry.id } });
  assert.equal(published.revision, 2);
  assert.equal(published.draft, null);
  assert.match(published.bodyMarkdown, /Un escalier[\s\S]*Deux escaliers[\s\S]*Pour aller plus loin/);
  assert.ok(published.problemGroups.includes(problem.translationGroupId));
  const revision = await db.explorationArticleRevision.findUniqueOrThrow({
    where: { articleId_version: { articleId: entry.id, version: 2 } }
  });
  assert.deepEqual(revision.snapshot.pageNames, privateNames);
  for (const name of privateNames) assert.equal(published.bodyMarkdown.includes(name), false);
  await checkPrivate();
  await expect(jump.locator("option")).toHaveCount(3);
  await jump.selectOption({ label: "Page 3 sur 3" });
  await expect(page).toHaveURL(url => url.pathname === path && url.searchParams.get("page") === "3" &&
    url.searchParams.get("viewLanguage") === "fr" && url.hash === "#exploration-text");
  await expect(topPager.locator("a")).toHaveCount(1);
  await jump.selectOption({ label: "Page 2 sur 3" });
  await expect(topPager).toHaveText("Page 2 sur 3");
  await pager.getByRole("link", { name: "Page précédente" }).click();
  await expect(jump.locator("option:checked")).toHaveText("Page 1 sur 3");
  await expect(paper).toContainText("Un escalier");
  await expect(pager.locator("a")).toHaveCount(1);
  const samePage = paper.getByRole("link", { name: "Aller à la fin" });
  await samePage.click();
  await expect(paper.locator("#section-conclusion")).toBeInViewport();
  await expect(page.locator(".essay-return")).toBeVisible();
  const backBox = await page.locator(".essay-return").boundingBox();
  const friendsBox = await page.locator(".floating-friends-menu").boundingBox();
  if (friendsBox) assert.ok(backBox.y + backBox.height < friendsBox.y);
  await page.getByRole("button", { name: "Retour au passage" }).click();
  await expect(samePage).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 900 });
  await pager.getByRole("link", { name: "Page suivante" }).click();
  await expect(jump.locator("option:checked")).toHaveText("Page 2 sur 3");
  await expect(pager).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "runtime/xa-pages-desktop.png" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copier le lien" }).click();
  await expect(page.getByText("Lien copié")).toBeVisible();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), baseURL + path + "?viewLanguage=fr&page=2");
  await page.getByRole("link", { name: "Versions" }).click();
  await expect(page.locator("select[name=version]")).toHaveValue("2");
  await checkPrivate();
  await expect(jump.locator("option:checked")).toHaveText("Page 2 sur 3");
  await destination.click();
  await expect(jump.locator("option:checked")).toHaveText("Page 3 sur 3");
  await expect(page).toHaveURL(url => url.pathname === path + "/history" &&
    url.searchParams.get("version") === "2" && url.searchParams.get("page") === "3" && url.hash === "#exploration-text");
  await jump.selectOption({ label: "Page 1 sur 3" });
  await expect(page).toHaveURL(url => url.pathname === path + "/history" &&
    url.searchParams.get("version") === "2" && !url.searchParams.has("page") && url.hash === "#exploration-text");
  await page.goto(path + "/history?version=1&page=3");
  await expect(page.locator(".forest-page-hero-kicker")).toHaveCount(0);
  await expect(page.locator(".forest-page-title-strip .forest-page-hero-description")).toHaveText("Historique");
  await expect(paper).toContainText("Un escalier");
  await expect(paper.locator(".pagination")).toHaveCount(0);
  console.log("Published pages, mobile and desktop navigation, search text, backlinks, sharing and history OK");

  await page.goto(path + "/edit?page=2");
  await expect(select.locator("option:checked")).toContainText(privateNames[1]);
  await expect(select.locator("option").nth(2)).toContainText(privateNames[2]);
  await tools.getByRole("button", { name: "Renommer cette page" }).click();
  await pageName.fill("Ignorer");
  await pageName.press("Escape");
  await expect(select.locator("option:checked")).toContainText(privateNames[1]);
  await renamePage("");
  await expect(select.locator("option").nth(1)).toHaveText("Page 2 sur 3");
  await renamePage(privateNames[1]);
  await page.goto("/explorations/new?translate=" + slug + "&page=2");
  await expect(select.locator("option:checked")).toHaveText("Page 2 sur 3");
  await expect(editor).toContainText("Deux escaliers");
  await expect(select.locator("option")).toHaveCount(3);
  await linkSelection("article original");
  await menu.getByLabel("Type de lien").selectOption("exploration");
  await menu.locator('input[placeholder="Titre, nom ou mot-clé"]').fill("triangulaires");
  await menu.locator('[data-link-type="exploration"]').filter({ hasText: "Les nombres triangulaires" }).first().click();
  await menu.locator(".markdown-link-menu-actions button").last().click();
  await expect.poll(() => page.locator(".essay-form").evaluate(form =>
    new FormData(form).getAll("bodyMarkdown")[1])).toContain("[article original](" + path + ")");
  await page.locator("input[name=title]").fill("Triangular numbers");
  await submit("publish");
  // Opening the published translation sets the interface language via viewLanguage.
  await expect(jump.locator("option:checked")).toHaveText("Page 2 of 3");
  await expect(page.locator(".translation-menu-link")).toHaveAttribute("href", path + "?viewLanguage=fr&page=2");
  await page.reload();
  await expect(jump.locator("option:checked")).toHaveText("Page 2 of 3");
  await expect(destination).toHaveAttribute("href", "?viewLanguage=en&page=3#exploration-text");
  await destination.click();
  await expect(jump.locator("option:checked")).toHaveText("Page 3 of 3");
  await expect(page).toHaveURL(/viewLanguage=en&page=3/);
  await pager.getByRole("combobox", { name: "Go to page" }).selectOption({ label: "Page 1 of 3" });
  await expect(topPager).toHaveText("Page 1 of 3");
  await topPager.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/viewLanguage=en&page=2/);
  await page.goto(path + "/edit?page=1");
  await expect(tools.getByRole("combobox", { name: "Page to edit" })).toBeEnabled();
  await tools.getByRole("button", { name: "Rename this page" }).click();
  await expect(tools.getByRole("textbox", { name: "Internal page name" })).toHaveValue(privateNames[0]);
  assert.deepEqual(errors, []);
  console.log("Translation, English navigation and browser errors OK");
} finally {
  await browser.close();
  await db.explorationArticle.deleteMany({ where: { original: { slug } } });
  await db.explorationArticle.deleteMany({ where: { slug } });
  await db.problem.deleteMany({ where: { slug } });
  await db.user.deleteMany({ where: { username: slug } });
  await db.$disconnect();
}
