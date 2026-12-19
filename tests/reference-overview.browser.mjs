// Only run against the disposable reference test database and its local Next server.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chromium, expect as baseExpect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const connection = new URL(process.env.CITATION_TEST_DATABASE_URL);
assert.equal(connection.hostname, "127.0.0.1");
assert.equal(connection.port, "55436");
assert.equal(process.env.AUTH_SECRET, "mathwoods-citations-local-test-secret-20260905");
const db = new PrismaClient({ datasourceUrl: connection.href });
const baseURL = "http://127.0.0.1:3210";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const expect = baseExpect.configure({ timeout: 20000 });
const errors = [];
page.on("pageerror", e => errors.push(e.message));
const slug = "overview-" + randomUUID();
const record = "/library/references/" + slug;
const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.url());
const shot = async name => {
  await fit();
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".forest-page-hero img").first().evaluate(img => img.decode().catch(() => {}), undefined, {timeout: 5000});
  await page.mouse.move(0, 0);
  await page.screenshot({ path: "runtime/library-contribution/" + name + ".png",
    fullPage: name.startsWith("bibliographie"), style: "nextjs-portal {display:none!important}" });
};
async function write(text) {
  const form = page.locator(".reference-page-form");
  await expect(form.locator('input[name="title"], input[name="isbn"]')).toHaveCount(0);
  await form.locator(".cm-content").first().focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
  await expect(form.locator("[name=markdown]")).toHaveValue(text);
  await form.locator("button[type=submit]").click();
  await expect(page).toHaveURL(url => url.pathname === record);
  await expect(page.locator(".library-reading-card")).toContainText(text.split("\n")[0]);
  await fit();
}

try {
  const token = randomUUID();
  const user = await db.user.create({ data: {
    username: slug, profileSlug: slug, displayName: "Camille " + slug.slice(-6), role: "ADMIN", emailVerifiedAt: new Date(),
    sessions: { create: { tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex"), expiresAt: new Date(Date.now()+3600000) } }
  } });
  await context.addCookies([{ name:"math_woods_session", value:token, url:baseURL },{ name:"math-woods-language", value:"fr", url:baseURL }]);
  const book = await db.libraryReference.create({ data: {
    slug, canonicalTitle: "Les Éléments", authors: "Euclide", referenceType: "BOOK", status:"PUBLISHED",
    dedupeKey: slug, createdById: user.id, year: -300, yearLabel: "Vers 300 av. J.-C.",
    translations: { create: { displayTitle:"Les Éléments", language:"fr" } }
  } });
  const source = () => db.libraryReferenceTranslation.findFirstOrThrow({ where:{referenceId:book.id,language:"fr"} });
  await page.goto(record+"?lang=fr&viewLanguage=fr");
  await expect(page.locator(".reference-contents")).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Ajouter une partie"})).toBeInViewport();
  await page.getByRole("link",{name:"Rédiger une présentation"}).click();
  const intro = "Les Éléments rassemblent en treize livres des résultats de géométrie et d’arithmétique.";
  await write(intro + "\n\n## Livre I\n\nLes triangles.\n\n## Livre II\n\nLes aires.");
  const initialText = (await source()).descriptionMarkdown;
  await page.getByRole("link",{name:"Modifier « Livre I »"}).click();
  await write("Les triangles et les parallèles.");
  assert.equal((await source()).descriptionMarkdown, initialText.replace("Les triangles.", "Les triangles et les parallèles."));
  await page.getByRole("link", { name:"Sommaire",exact:true }).click();
  await expect(page.locator(".reference-contents")).toBeVisible();
  await page.getByRole("link",{name:"Modifier la présentation"}).click();
  await expect(page.locator(".reference-page-form [name=markdown]")).toHaveValue(intro);
  const updatedIntro = intro.replace("rassemblent", "réunissent");
  await write(updatedIntro);
  assert.equal((await source()).descriptionMarkdown, initialText.replace(intro, updatedIntro).replace("Les triangles.", "Les triangles et les parallèles."));
  await expect(page.locator(".forest-page-hero-description")).toContainText("Euclide");
  await shot("sommaire-mobile");
  await page.setViewportSize({width:1280,height:840});
  await shot("sommaire");
  await page.getByRole("link", {name:"Ajouter une partie"}).click();
  await expect(page.locator(".reference-page-form .cm-content").first()).toBeVisible();
  await page.setViewportSize({width:360,height:800});
  await fit();
  await page.setViewportSize({width:1280,height:840});
  await shot("partie");
  await page.getByRole("link", {name:"Annuler"}).click();
  const before = await source();
  const count = () => db.libraryReferencePresentationRevision.count({where:{referenceId:book.id}});
  const revisions = await count();
  await page.getByRole("link",{name:"Modifier la fiche bibliographique"}).click();
  const form = page.locator(".library-reference-form");
  await expect(form).toBeVisible();
  await expect(form.locator("[name=descriptionMarkdown], .cm-content, details[open]")).toHaveCount(0);
  await shot("bibliographie");
  await page.setViewportSize({width:360,height:800});
  await shot("bibliographie-mobile");
  const name = "Apollonios " + slug.slice(-8);
  const author = await db.mathematician.create({data:{
    slug, name, lifespan:"", birthPlace:"", status:"PUBLISHED",
    translations:{create:{language:"fr",displayName:name}}
  }});
  await form.getByRole("button",{name:"Ajouter un auteur"}).click();
  await form.getByLabel("Nom de l’auteur 2").fill(name);
  await form.locator(".reference-author-suggestions").getByRole("button",{name:"Choisir"}).first().click();
  await expect(form.getByLabel("Nom de l’auteur 2")).toHaveValue(name);
  await fit();
  await form.getByRole("button", {name:"Enregistrer les modifications"}).click();
  await expect(page).toHaveURL(url => url.pathname === record);
  assert.equal((await source()).descriptionMarkdown,before.descriptionMarkdown);
  assert.equal((await source()).descriptionHtml,before.descriptionHtml);
  assert.equal(await count(),revisions);
  assert.ok(await db.libraryReferenceAuthor.findFirst({where:{referenceId:book.id,mathematicianId:author.id}}));
  await fit();
  assert.deepEqual(errors,[]);
  await context.addCookies([{ name:"math-woods-language", value:"en", url:baseURL }]);
  await page.goto(record+"?lang=fr&viewLanguage=en");
  await expect(page.getByRole("link",{name:"Add a section"})).toBeVisible();
  await fit();
  await page.getByRole("link",{name:"Translate",exact:true}).click();
  await expect(page.locator(".reference-page-form [name=language]")).toHaveValue("en");
  await write("An English overview.");
  assert.equal((await source()).descriptionMarkdown, before.descriptionMarkdown);
  assert.deepEqual(errors,[]);
  console.log("PASS direct writing, legacy section, contents, author search, separate bibliography and responsive layout");
} catch (error) {
  console.error(page.url(), errors);
  await page.screenshot({path:"runtime/library-contribution/failure.png",fullPage:true}).catch(()=>{});
  throw error;
} finally {
  await browser.close();
  await db.$disconnect();
}
