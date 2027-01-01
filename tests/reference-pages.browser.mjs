// Use only the disposable local app and PostgreSQL instance used by the citation tests.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chromium, expect as baseExpect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const connection = new URL(process.env.CITATION_TEST_DATABASE_URL);
assert.equal(connection.hostname, "127.0.0.1");
assert.equal(process.env.AUTH_SECRET, "mathwoods-citations-local-test-secret-20260905");
assert.equal(connection.port, "55436");
const baseURL = "http://127.0.0.1:3210";
const db = new PrismaClient({ datasourceUrl: connection.href });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const expect = baseExpect.configure({ timeout: 15000 });
const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
const slug = "pages-" + randomUUID();
const original = "Présentation de l’œuvre.\n\n## Livre I\n\nUne liste de propositions.\n\n## Sources\n\nUne note.";
const record = "/library/references/" + slug;
const source = () => db.libraryReferenceTranslation.findFirstOrThrow({ where: { reference: { slug }, language: "fr" } });
const narrow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, page.url());
async function submitPage(title, text, key, language) {
  const form = page.locator(".reference-page-form");
  await form.locator("input[name=title]").fill(title);
  await form.locator(".cm-content").first().focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
  await expect(form.locator("[name=markdown]")).toHaveValue(text);
  await form.locator("button[type=submit]").click();
  await expect(page).toHaveURL(url => url.pathname === record && url.searchParams.get("lang") === language && url.searchParams.get("part") === key);
  await expect(page.locator(".library-reading-card")).toContainText(text.split("$")[0].trim());
  await narrow();
}

try {
  const token = randomUUID();
  const user = await db.user.create({ data: {
    username: slug, profileSlug: slug, role: "ADMIN", emailVerifiedAt: new Date(), conceptGuideAcknowledgedAt: new Date(),
    sessions: { create: { tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex"), expiresAt: new Date(Date.now()+3600000) } }
  } });
  await context.addCookies([{ name:"math_woods_session", value:token, url:baseURL },{ name:"math-woods-language", value:"fr", url:baseURL }]);
  const book = await db.libraryReference.create({ data: {
    slug, canonicalTitle: "Éléments", authors: "Euclide", publisher:slug, collectionTitle:"Série "+slug, referenceType: "BOOK", status:"PUBLISHED", dedupeKey: slug, createdById:user.id,
    translations: { create: { displayTitle:"Éléments", language:"fr", descriptionMarkdown:original, descriptionHtml:"<p>Présentation de l’œuvre.</p>" } },
    presentationRevisions: { create: { language:"fr", markdown:original, editedById:user.id } }
  } });
  const before = await source();
  await page.goto(record+"?lang=fr");
  await page.waitForURL(url => url.searchParams.has("viewLanguage"));
  await expect(page.locator('a[href*="part=book-1"]').first()).toBeVisible();
  await page.locator(".reference-contents").getByRole("link",{name:"Ajouter une partie", exact:true}).click();
  await submitPage("Livre II","Géométrie et $x^2$.","book-2","fr");
  await expect(page.locator(".library-reading-card .katex").first()).toBeVisible();
  assert.deepEqual(await source(), before);
  await page.locator('a[href*="/pages/edit?lang=en"]').first().click();
  await submitPage("Book II","English summary.","book-2","en");
  await page.goto(record+"?lang=fr&part=book-2");
  await page.locator('a[href*="/pages/edit?lang=fr"]').first().click();
  await submitPage("Livre II — Géométrie","Texte corrigé.","book-2","fr");
  await page.locator('a[href*="/history?lang=fr"]').first().click();
  await expect(page.locator(".revision-card")).toHaveCount(2);
  assert.deepEqual(await source(), before);
  console.log("PASS independent pages, bilingual titles, stable URL, math, history, mobile");

  const summary = await db.libraryReferencePage.findFirstOrThrow({ where:{referenceId:book.id,key:"book-2"} });
  const problem = await db.problem.create({ data: {
    slug, title:"Deux passages", bodyMarkdown:"Démontrer cette identité.", bodyHtml:"<p>Démontrer cette identité.</p>",
    authorId:user.id, language:"fr", thread:{create:{}}, libraryReferences:{ create:{ citationKey:"first", referenceId:book.id, text:"Euclide — Éléments" } }
  } });
  const path = "/problems/"+slug;
  await page.goto(path+"/edit");
  await page.locator(".problem-compose-details-toggle").click();
  const editor = page.locator(".problem-citation-editor");
  const rows = editor.locator("fieldset");
  await rows.first().locator("input[data-locator]").fill("Livre II, proposition 4");
  await rows.first().locator("select[data-page]").selectOption(String(summary.id));
  await editor.getByRole("button",{name:"Citer un autre passage"}).click();
  await expect(rows).toHaveCount(2);
  await rows.last().locator("input[data-locator]").fill("CORRIGE-INVISIBLE");
  await rows.last().getByRole("checkbox",{name:/Masquer/}).check();
  await narrow();
  await page.locator('input[name="editSummary"]').fill("Deux passages du même livre");
  await page.locator('form.problem-compose-form button[type="submit"]').first().click();
  await expect(page).toHaveURL(new RegExp(path+"(\\?|$)"));
  const citations = await db.problemLibraryReference.findMany({ where:{problemId:problem.id}, orderBy:{position:"asc"} });
  assert.deepEqual(citations.map(c=>[c.referenceId,c.pageId,c.spoiler]),[[book.id,summary.id,false],[book.id,null,true]]);
  await page.locator(".citation-summary").click();
  await expect(page).toHaveURL(url => url.pathname === record && url.searchParams.get("part") === "book-2" && url.searchParams.get("lang") === "fr");
  const guest = await browser.newContext({baseURL});
  assert.equal((await guest.request.get("/api/library/reference-pages?ids="+book.id)).status(),403);
  for (const suffix of ["","/export?format=bibtex","/export?format=json"]) {
    const response = await guest.request.get(path+suffix);
    assert.equal(response.status(),200);
    const text = await response.text();
    assert.match(text,/proposition 4/);
    assert.doesNotMatch(text,/CORRIGE-INVISIBLE/);
    if (!suffix) assert.match(text,/part=book-2/);
    else assert.doesNotMatch(text,/part=book-2/);
  }
  await guest.close();
  console.log("PASS multiple passages, optional summary, guest HTML, JSON and BibTeX");

  await page.goto(record+"?lang=fr&part=book-1");
  await page.getByRole("link",{name:"Créer une page à partir de cette section"}).click();
  await expect(page.locator(".reference-page-form .cm-content").first()).toContainText("Une liste de propositions.");
  await page.locator(".reference-page-form input[name=transfer]").check();
  await page.locator(".reference-page-form button[type=submit]").click();
  await expect(page).toHaveURL(url => url.pathname === record && url.searchParams.get("lang") === "fr" && url.searchParams.get("part") === "book-1");
  await expect(page.locator(".library-reading-card")).toContainText("Une liste de propositions.");
  assert.equal((await source()).descriptionMarkdown,"Présentation de l’œuvre.\n\n## Sources\n\nUne note.");
  assert.equal(await db.libraryReferencePresentationRevision.count({where:{referenceId:book.id,markdown:original,editedById:user.id}}),1);
  await expect(page.getByRole("link",{name:"Historique de la fiche d’origine"})).toBeVisible();
  console.log("PASS opt-in transfer, original link, revision and unrelated text preserved");

  const concept = await db.concept.create({data:{
    slug, title:"Propositions antiques", language:"fr", createdById:user.id,
    bodyMarkdown:"Une définition.", bodyHtml:"<p>Une définition.</p>",
    libraryReferences:{create:{citationKey:"original",referenceId:book.id,text:"Euclide — Éléments"}}
  }});
  await page.goto("/concepts/"+slug+"/edit");
  await rows.first().locator("input[data-locator]").fill("Livre I, proposition 1");
  await rows.first().locator("select[data-page]").selectOption({label:"Livre I"});
  await editor.getByRole("button",{name:"Citer un autre passage"}).click();
  await rows.last().locator("input[data-locator]").fill("Livre II, proposition 4");
  await rows.last().locator("select[data-page]").selectOption(String(summary.id));
  await page.locator('.content-editor-actions button[type="submit"]').click();
  await expect(page).toHaveURL(url => url.pathname === "/concepts/"+slug);
  await expect(page.locator(".citation-summary")).toHaveCount(2);
  assert.equal(await db.conceptLibraryReference.count({where:{conceptId:concept.id,pageId:{not:null}}}),2);
  console.log("PASS two passages of one book linked to different summaries on a concept");

  const articleTitle="Un commentaire "+slug;
  await page.goto("/library/references/new");
  const articleForm=page.locator("form.library-reference-form");
  await articleForm.locator('input[name=title]').fill(articleTitle);
  await articleForm.locator('select[name=referenceType]').selectOption("ARTICLE");
  await articleForm.getByRole("button",{name:"Ajouter un auteur"}).click();
  await articleForm.getByLabel("Nom de l’auteur 1").fill("Autrice du commentaire");
  await articleForm.getByText("Édition, traduction et collection",{exact:true}).click();
  await expect(articleForm.locator('[name="journal"]')).toBeVisible();
  await articleForm.getByLabel("Rechercher le recueil (facultatif)").fill(slug);
  await articleForm.getByRole("button",{name:"Choisir",exact:true}).click();
  await expect(articleForm.locator('input[name=containerId]')).toHaveValue(String(book.id));
  await articleForm.locator('input[name=collectionTitle]').fill(book.collectionTitle);
  await articleForm.locator('button[name=intent][value=submit]').click();
  await expect(page).toHaveURL(url => url.pathname.startsWith("/library/references/") && !url.pathname.endsWith("/new"));
  const article=await db.libraryReference.findFirstOrThrow({where:{canonicalTitle:articleTitle}});
  assert.equal(article.containerId,book.id);
  assert.equal(article.workId,null);
  assert.equal(article.collectionTitle,book.collectionTitle);
  await expect(page.locator(".library-bibtex")).toContainText("@incollection");
  await page.goto(record+"?lang=fr");
  await expect(page.locator(".library-entry-section").filter({hasText:"Textes du recueil"})).toContainText(articleTitle);
  const catalogue=await (await context.request.get("/library/references/export?format=json")).json();
  assert.equal(catalogue.find(r=>r.slug===slug).presentationPages.length,2);
  assert.equal(catalogue.find(r=>r.slug===article.slug).containerSlug,slug);
  assert.deepEqual(errors,[]);
  console.log("PASS published collection, independent contribution, parent book and catalogue export");
} catch (error) {
  console.error(page.url(), (await page.locator("body").innerText()).slice(-800), errors);
  await page.screenshot({path:"runtime/summary-failure.png",fullPage:true}).catch(()=>{});
  throw error;
} finally {
  await browser.close();
  await db.$disconnect();
}
