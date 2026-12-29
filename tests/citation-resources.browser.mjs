// Real app and disposable database only. No requests to the cited sites.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium, expect as baseExpect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const connection = new URL(process.env.CITATION_TEST_DATABASE_URL);
assert.equal(connection.hostname, "127.0.0.1");
assert.equal(connection.port, "55436");
assert.equal(process.env.AUTH_SECRET, "mathwoods-citations-local-test-secret-20260905");
const db = new PrismaClient({ datasourceUrl: connection.href });
const baseURL = "http://127.0.0.1:3210";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const expect = baseExpect.configure({ timeout: 15000 });
const slug = "cit-" + Date.now();
const token = randomUUID();
const errors = [];
const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 900 } });
const page = await context.newPage();
page.on("pageerror", error => errors.push(error.message));
const small = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),true);
const screenshot = async (target, name) => target.screenshot({path:"runtime/citation-tests/"+name+".png",animations:"disabled"});
mkdirSync("runtime/citation-tests",{recursive:true});
try {
  const author = await db.user.create({data:{
    username:slug, profileSlug:slug, role:"ADMIN", emailVerifiedAt:new Date(), conceptGuideAcknowledgedAt:new Date(),
    sessions:{create:{tokenHash:createHmac("sha256",process.env.AUTH_SECRET).update(token).digest("hex"),expiresAt:new Date(Date.now()+3600000)}}
  }});
  await context.addCookies([{name:"math_woods_session",value:token,url:baseURL},{name:"math-woods-language",value:"fr",url:baseURL}]);
  const create = (key, data) => db.libraryReference.create({data:{
    slug:slug+key, dedupeKey:slug+key, status:"PUBLISHED", createdById:author.id, aliases:[slug+key], ...data
  }});
  const channel = await create("channel",{referenceType:"CHANNEL",canonicalTitle:"Maths en forêt",authors:"Maths en forêt",url:"https://www.youtube.com/@chaine-exemple"});
  const videoId = randomUUID().replaceAll("-","").slice(0,11);
  const known = await create("video",{referenceType:"VIDEO",canonicalTitle:"Les symétries du carré",authors:"Maths en forêt",url:"https://www.youtube.com/watch?v="+videoId});
  const problem = await db.problem.create({data:{
    slug,title:"Deux vidéos",bodyMarkdown:"Une question de géométrie.",bodyHtml:"<p>Une question de géométrie.</p>",
    language:"fr",authorId:author.id,thread:{create:{}}
  }});
  const path = "/problems/"+slug;
  const editor = page.locator(".problem-citation-editor");
  const rows = editor.locator("fieldset");
  await page.goto(path+"/edit");
  await page.locator(".problem-compose-details-toggle").click();
  await editor.getByRole("button",{name:"Rechercher dans le catalogue"}).click();
  const dialog = page.locator(".problem-reference-dialog");
  await dialog.getByRole("textbox").fill(slug+"channel");
  await dialog.getByRole("button",{name:"Choisir",exact:true}).click();
  const first = rows.first();
  await expect(first.locator("strong")).toHaveText("Maths en forêt");
  await expect(first.locator("[data-citation-url]")).toHaveValue("");
  await first.locator("[data-resource-title]").fill("Une construction à la règle et au compas");
  await first.locator("[data-citation-url]").fill("javascript:alert(1)");
  assert.equal(await first.locator("[data-citation-url]").evaluate(input=>input.checkValidity()),false);
  const video = "https://youtu.be/Ns5wR7oPXr0";
  await first.locator("[data-citation-url]").fill(video);
  await first.locator("[data-locator]").fill("12:35");
  await small();
  await screenshot(first,"resource-mobile");
  await first.locator("summary").click();
  await first.locator("[data-role]").selectOption("FURTHER_READING");
  await first.locator("summary").click();
  await first.getByRole("button",{name:"Citer une autre vidéo"}).click();
  const second = rows.nth(1);
  await expect(second.locator("[data-citation-url]")).toHaveValue("");
  await expect(second.locator("[data-resource-title]")).toHaveValue("");
  await second.locator("[data-locator]").fill("04:20");
  await second.getByRole("checkbox").check();
  await second.locator("[data-citation-url]").fill("https://youtu.be/"+videoId+"?t=260");
  const use = second.getByRole("button",{name:"Utiliser cette fiche"});
  await expect(use).toBeVisible();
  await small();
  await use.click();
  await expect(second.locator("[data-locator]")).toHaveValue("04:20");
  await expect(second.getByRole("checkbox")).toBeChecked();
  await page.reload();
  await page.locator(".problem-compose-details-toggle").click();
  await expect(first.locator("[data-resource-title]")).toHaveValue("Une construction à la règle et au compas");
  await expect(second.locator("strong")).toContainText(known.canonicalTitle);
  await editor.getByRole("button",{name:"Aperçu des références"}).click();
  await expect(editor.locator(".citation-actions a").first()).toHaveAttribute("href",/t=755s$/);
  await expect(editor.locator(".citation-role").first()).toHaveText("Pour aller plus loin");
  await page.locator('input[name="editSummary"]').fill("Préciser les sources");
  await page.locator('form.problem-compose-form button[type="submit"]').first().click();
  await expect(page).toHaveURL(url=>url.pathname===path);
  const stored = await db.problemLibraryReference.findMany({where:{problemId:problem.id},orderBy:{position:"asc"}});
  assert.deepEqual(stored.map(c=>[c.referenceId,c.spoiler,c.locator]),[[channel.id,false,"12:35"],[known.id,true,"04:20"]]);
  const reader = page.locator(".problem-citations-reading");
  await expect(reader.getByText("Découvrir la chaîne")).toHaveAttribute("href",channel.url);
  await expect(reader.getByText("Voir la vidéo à 12:35")).toHaveAttribute("href",/t=755s$/);
  await small();
  await screenshot(reader,"resource-reader-mobile");
  const guest = await browser.newContext({baseURL});
  assert.equal((await guest.request.post("/api/references/search",{data:{ids:[known.id]}})).status(),403);
  for(const suffix of ["","/export?format=bibtex","/export?format=json"]){
    const res = await guest.request.get(path+suffix);
    assert.ok(res.ok());
    const body = await res.text();
    assert.ok(body.includes("Une construction"));
    assert.ok(!body.includes(videoId) && !body.includes(known.canonicalTitle) && !body.includes("04:20"));
  }
  await guest.close();
  console.log("PASS FR mobile · timed links, reuse, drafts, roles, publication, guest access and exports");

  await context.addCookies([{name:"math-woods-language",value:"en",url:baseURL}]);
  await page.setViewportSize({width:1250,height:950});
  const site = await create("site",{canonicalTitle:"Mathematical Notes",referenceType:"WEBSITE",url:"https://example.org/"});
  await db.concept.create({data:{
    slug,title:"Translations",language:"en",bodyMarkdown:"A definition.",bodyHtml:"<p>A definition.</p>",createdById:author.id,
    libraryReferences:{create:{citationKey:"original",text:site.canonicalTitle,referenceId:site.id,url:site.url}}
  }});
  const conceptPath = "/concepts/"+slug;
  await page.goto(conceptPath+"/edit");
  await expect(first.locator(".citation-resource")).toBeVisible();
  await expect(first.locator("[data-citation-url]")).toHaveValue("");
  await first.locator("[data-resource-title]").fill("Isometries of the plane");
  await first.locator("[data-citation-url]").pressSequentially("https://example.org/plane");
  await expect(first.locator("[data-citation-url]")).toHaveValue("https://example.org/plane");
  await first.locator("[data-locator]").fill("Section 2");
  await first.locator("summary").click();
  await first.locator("[data-role]").selectOption("PROOF");
  await page.locator(".content-preview-button").click();
  await expect(page.locator(".content-preview-dialog .citation-actions")).toContainText("Visit website");
  await page.keyboard.press("Escape");
  await page.locator('.content-editor-actions button[type="submit"]').click();
  await expect(page).toHaveURL(url=>url.pathname===conceptPath);
  await expect(reader.getByText("View page")).toHaveAttribute("href","https://example.org/plane");
  await expect(reader.getByText("Visit website")).toHaveAttribute("href",site.url);
  await expect(reader.locator(".citation-role")).toHaveText("Proof");
  await screenshot(reader,"resource-reader-en");
  assert.deepEqual(errors,[]);
  console.log("PASS EN concept · restored catalogue type, link, website, role and full preview");
} catch (error) {
  console.error(page.url(), (await page.locator("body").innerText()).slice(-900), errors);
  await screenshot(page,"resource-error").catch(()=>{});
  throw error;
} finally {
  await browser.close();
  await db.$disconnect();
}
