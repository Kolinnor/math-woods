// Run only on a fresh isolated database and its matching local Next.js server.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";
import { Prisma, PrismaClient } from "@prisma/client";
import { dailyProblemDateKey } from "../lib/daily-problem-schedule.ts";
import { HOME_GUEST_PROBLEM_GROUP_IDS } from "../lib/home-guest-problems.ts";

const baseURL = process.env.APP_URL;
assert.equal(baseURL, "http://127.0.0.1:3211");
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "55436");
assert.equal(url.pathname, "/trusted_test");
assert.ok(process.env.AUTH_SECRET);
const db = new PrismaClient();
assert.equal(await db.quote.count(), 0, "Use a fresh disposable database");
const browser = await (process.env.WEBKIT ? webkit : chromium).launch();
const expect = baseExpect.configure({ timeout: 16000 });
const key = "quote-" + randomUUID().slice(-9);
const ids = [];
const errors = [];
let exampleTip;
const screenshots = !!process.env.QUOTE_SCREENSHOTS;

async function visit(role, language = "fr", width = 1280) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await context.addCookies([{ name: "math-woods-language", value: language, url: baseURL }]);
  if (role) {
    const token = randomUUID();
    const user = await db.user.create({ data: {
      role, username: key + role, profileSlug: key + role, emailVerifiedAt: new Date(),
      displayName: { ADMIN: "Camille", USER: "Louise", MODERATOR: "Jules" }[role],
      sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
        tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
    } });
    ids.push(user.id);
    await context.addCookies([{ name: "math_woods_session", value: token, url: baseURL }]);
  }
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  page.setDefaultNavigationTimeout(60000);
  page.on("pageerror", error => errors.push(error.message.slice(0, 130)));
  return page;
}

async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.url());
}

const quotePath = (slug, library = false) => `${library ? "/library" : ""}/quotes?quote=${slug}#quote-${slug}`;

async function submit(page) {
  const form = page.locator(".mw-quote-form");
  await form.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(url => url.pathname === "/library/quotes" && url.searchParams.has("quote"));
  await expect(form).toHaveCount(0);
  const current = page.locator(".mw-quote-item[aria-current=true]");
  await expect(current).toHaveAttribute("id", "quote-" + new URL(page.url()).searchParams.get("quote"));
  await expect(current.locator(".mw-quote-details")).toHaveAttribute("open", "");
  await expect(current.locator("blockquote")).toBeInViewport();
}

try {
  const admin = await visit("ADMIN");
  const trusted = await visit("MODERATOR", "fr", 375);
  const ordinary = await visit("USER");
  const guest = await visit(null, "fr", 320);
  const english = await visit(null, "en", 375);
  const library = "/library/quotes";
  const picked = page => page.locator(".mw-quote-daily");
  await ordinary.goto(library + "/new");
  await expect(ordinary.locator(".mw-quote-form")).toHaveCount(0);
  await guest.goto("/");
  await expect(picked(guest)).toHaveCount(0);
  const portraitUrl = "/mathematicians/emmy-noether.jpg";
  const portrait = page => picked(page).locator(".library-portrait-frame img");
  const person = await db.mathematician.create({ data: {
    portraitUrl, portraitCrop: { x: 45, y: 2, zoom: 2 },
    slug: key, name: "Ada Exemple", birthPlace: "", lifespan: "1800–1880", status: "PUBLISHED",
    translations: { create: { language: "fr", displayName: "Ada Exemple" } }
  } });
  const book = await db.libraryReference.create({ data: {
    slug: key, canonicalTitle: "Carnet des nombres", referenceType: "BOOK", status: "PUBLISHED", dedupeKey: key,
    translations: { create: { language: "fr", displayTitle: "Carnet des nombres" } }
  } });
  const dateKey = dailyProblemDateKey();
  const problem = { bodyHtml: "<p>Exercice</p>", bodyMarkdown: "Exercice", language: "fr", authorId: ids[0] };
  const daily = await db.problem.create({ data: {
    ...problem, slug: key, title: "La diagonale du damier", difficulty: 22, domain: "COMBINATORICS"
  } });
  await db.dailyProblemSchedule.create({ data: { dateKey, problemId: daily.id, imageUrl: "/art/rye.jpg" } });
  await db.problem.createMany({ data: HOME_GUEST_PROBLEM_GROUP_IDS.map((translationGroupId, i) => ({
    ...problem, slug: key + "-" + i, translationGroupId, difficulty: 12 + i * 6, domain: "ALGEBRA",
    title: ["La pièce manquante", "Une somme de carrés", "Les racines du polynôme", "Le problème du parc"][i]
  })) });
  exampleTip = await db.tip.create({ data: {
    position: 9981, title: "Commencer par un cas simple", description: "", body: "Que se passe-t-il sur un damier de deux cases sur deux ?",
    dailySchedules: { create: { dateKey } }
  } });
  await db.concept.create({ data: {
    slug: key, title: "Définition", bodyHtml: "<p>Terme</p>", bodyMarkdown: "Terme", language: "fr", canAppearInConceptBrowser: true
  } });

  await admin.goto(library);
  await admin.waitForLoadState("networkidle");
  await admin.getByRole("link", { name: "Ajouter une citation" }).click();
  await expect(admin).toHaveURL(url => url.pathname === library && url.searchParams.has("add"));
  await expect(admin.locator(".library-catalogue-form")).toBeVisible();
  const form = admin.locator(".mw-quote-form");
  // React must have attached the form handlers before simulating keyboard input.
  await form.locator(".cm-content").first().waitFor({ state: "attached" });
  const check = form.locator('[name="homeEligible"]');
  await expect(check).not.toBeChecked();
  const math = "Chaque carré $n^2$ est une somme de nombres impairs.";
  await form.locator("[name=text]").fill(math);
  await form.locator("[name=attribution]").selectOption("ATTESTED");
  for (const [index, word] of ["Ada", "Carnet"].entries()) {
    const picker = form.locator(".library-entry-picker").nth(index);
    await picker.getByRole("combobox").fill(word);
    await picker.locator("li button").first().click();
  }
  await expect(portrait(admin)).toHaveAttribute("src", portraitUrl);
  await form.locator("[name=attribution]").selectOption("ANONYMOUS");
  await expect(portrait(admin)).toHaveCount(0);
  await form.locator("[name=attribution]").selectOption("ATTESTED");
  await form.locator("[name=passage]").fill("p. 7");
  await form.locator("[name=dateLabel]").fill("Vers 1850");
  await form.locator("details > summary").first().click();
  await form.locator("[name=problemSlugs]").fill(baseURL + "/problems/" + key);
  await form.locator("[name=conceptSlugs]").fill(key);
  await form.locator("[name=provenanceDetails]").fill("Édition de test");
  await check.check();
  await expect(picked(admin).locator(".katex")).toBeVisible();
  if (screenshots) await form.screenshot({path: "../quotation-form.png"});
  await submit(admin);
  const entry = await db.quote.findFirstOrThrow({ where: { text: math } });
  const path = quotePath(entry.slug);
  const oldPath = "/quotes/" + entry.slug;
  await expect(admin.locator(".mw-quote-item[aria-current=true]")).toContainText("Édition de test");
  await expect(admin.locator(".mw-quote-item[aria-current=true] .mw-quote-credit cite")).toHaveText(entry.provenance + " · p. 7 · Vers 1850");
  const authorPath = "/library/mathematicians/" + person.slug;
  await expect(admin.locator(".mw-quote-context a[href^='/library/']")).toHaveCount(1);
  await expect(admin.locator(".mw-quote-item .mw-quote-author")).toHaveAttribute("href", authorPath);
  await expect(admin.locator(".mw-quote-item .mw-quote-portrait")).toHaveAttribute("href", authorPath);
  assert.equal(entry.mathematicianId, person.id);
  assert.equal(entry.referenceId, book.id);
  assert.equal(entry.homeEligible, true);
  await guest.goto(oldPath);
  await expect(guest).toHaveURL(url => url.pathname === "/quotes" && url.searchParams.get("quote") === entry.slug);
  await expect(guest.locator(".mw-quote-details[open]")).toContainText("Édition de test");
  await expect(guest.locator(".mw-quote blockquote .katex")).toBeVisible();
  await expect(guest.locator(".mw-quote-item .mw-quote-author")).toHaveAttribute("href", authorPath);
  await expect(guest.locator(".mw-quote-context a[href^='/library/references/']")).toHaveCount(1);
  await expect(guest.locator('a[href*="/problems/' + key + '"]').first()).toBeVisible();
  await expect(guest.locator('a[href*="/concepts/' + key + '"]').first()).toBeVisible();
  await fits(guest);
  console.log("Public quote, LaTeX, source, permissions and linked pages OK");

  for (const reader of [guest, ordinary]) {
    await reader.goto(library + "?edit=" + entry.slug + "&status=archived");
    await expect(reader.locator(".mw-quote-item .mw-quote-author")).toHaveAttribute("href", authorPath);
    await expect(reader.locator(".mw-quote-form, .mw-quote-tools a[href*='edit='], a[href*='add=1'], select[name=status]")).toHaveCount(0);
    await fits(reader);
  }
  await Promise.all([guest.goto("/"), ordinary.goto("/"), english.goto("/")]);
  for (const reader of [guest, ordinary]) {
    await expect(picked(reader)).toHaveCount(1);
    await expect(reader.locator(".home-daily-problem + .mw-quote-daily + [data-tour-target=recommendations] + .home-tip-card")).toHaveCount(1);
    await expect(reader.locator(".home-recommendation-grid > a")).toHaveCount(2);
    await expect(picked(reader)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(picked(reader).locator(".mw-quote-interlude")).toBeVisible();
    await expect(picked(reader).locator(".mw-quote-credit cite")).toHaveText(entry.provenance + " · Vers 1850");
    await expect(picked(reader).locator("blockquote")).toHaveCSS("overflow-y", "visible");
    await expect(picked(reader).locator("blockquote")).toHaveCSS("overflow-x", "visible");
    await expect(picked(reader).locator(".mw-quote-author")).toHaveAttribute("href", authorPath);
    await expect(picked(reader).locator(".mw-quote-portrait")).toHaveAttribute("href", authorPath);
    await expect(portrait(reader)).toBeVisible();
    await expect(portrait(reader)).toHaveAttribute("src", portraitUrl);
    await expect(portrait(reader)).toHaveCSS("object-position", "45% 2%");
    await expect.poll(() => portrait(reader).evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await fits(reader);
  }
  await expect(picked(english)).toHaveCount(0);
  await trusted.goto("/", { waitUntil: "networkidle" });
  await expect(picked(trusted).locator("a")).toHaveCount(2);
  await expect(picked(trusted).locator(".mw-quote-author")).toHaveAttribute("href", authorPath);
  await expect(picked(trusted).locator(".mw-quote-portrait")).toHaveAttribute("href", authorPath);
  await expect(trusted).toHaveURL(url => url.searchParams.has("recommendationSet"));
  await picked(trusted).locator("blockquote").click();
  await expect(trusted).toHaveURL(url => url.pathname === "/");
  await picked(trusted).locator(".mw-quote-portrait img").click();
  await expect(trusted).toHaveURL(url => url.pathname === authorPath);
  await trusted.goto("/search?q=impairs");
  await expect(trusted.locator("#results-quotes a")).toHaveAttribute("href", authorPath);
  await trusted.goto("/library?q=impairs");
  await expect(trusted.locator(".library-search-groups [data-room=quotes] li a")).toHaveAttribute("href", authorPath);
  assert.equal(await db.quoteDay.count(), 1);
  if (screenshots) {
    await guest.screenshot({path: "../accueil-mobile.png", fullPage: true});
    await ordinary.screenshot({path: "../accueil-membre.png", fullPage: true});
    await picked(guest).screenshot({path: "../quotation-mobile.png"});
    await picked(ordinary).screenshot({path: "../quotation-wide.png"});
  }
  await ordinary.setViewportSize({ width: 390, height: 844 });
  await expect(ordinary.getByRole("heading", { name: "Pour vous", exact: true })).toBeVisible();
  await expect(ordinary.getByRole("link", { name: /Tout voir/ }).first()).toBeVisible();
  await fits(ordinary);
  if (screenshots) await ordinary.screenshot({path: "../accueil-membre-mobile.png", fullPage: true});
  for (const data of [{ status: "DRAFT" }, { status: "PUBLISHED", portraitUrl: null }]) {
    await db.mathematician.update({ where: { id: person.id }, data });
    await guest.reload();
    await expect(picked(guest)).toHaveCount(1);
    await expect(picked(guest).locator(".library-portrait-frame")).toHaveCount(0);
    await trusted.goto("/");
    await expect(picked(trusted).locator(".mw-quote-portrait")).toHaveCount(0);
    await expect(picked(trusted).locator(".mw-quote-author")).toHaveCount(data.status === "DRAFT" ? 0 : 1);
  }
  await db.mathematician.update({ where: { id: person.id }, data: { portraitUrl, portraitCrop: Prisma.DbNull } });
  await guest.reload();
  await expect(portrait(guest)).toHaveCSS("object-position", "50% 0%");
  if (screenshots) await picked(guest).screenshot({path: "../quotation-unframed.png"});
  await admin.goto(library + "/" + entry.slug + "/edit");
  await expect(admin).toHaveURL(url => url.pathname === library && url.searchParams.get("edit") === entry.slug);
  await expect(portrait(admin)).toHaveAttribute("src", portraitUrl);
  console.log("Published portrait, crop, preview, withdrawal and missing image OK");
  for (const catalogue of ["mathematicians", "references"]) {
    const linkedPage = await trusted.context().newPage();
    await linkedPage.goto("/library/" + catalogue + "/" + key + "?lang=fr");
    await expect(linkedPage.locator(".mw-quote-related a")).toHaveAttribute("href", authorPath);
    await expect(linkedPage.locator(".mw-quote-related a blockquote")).toHaveCount(0);
    await linkedPage.close();
  }
  await admin.goto(library + "?status=eligible&author=Ada&language=fr");
  await expect(admin.locator(".mw-quote-item")).toHaveCount(1);
  await expect(admin.locator(".mw-quote-item")).toContainText("Dernière apparition");
  if (screenshots) await admin.locator(".library-catalogue-workspace").screenshot({path:"../quotation-catalogue.png"});
  await trusted.goto(library + "?q=Carnet");
  await expect(trusted.locator(".mw-quote-item")).toHaveCount(1);
  await fits(trusted);
  await trusted.locator(".mw-quote-item summary").first().click();
  await expect(trusted.locator(".mw-quote-context")).toBeVisible();
  if (screenshots) await trusted.locator(".mw-quote-item").screenshot({path: "../quote-details-mobile.png"});
  await trusted.getByRole("link", { name: "Traduire", exact: true }).click();
  await expect(trusted).toHaveURL(url => url.pathname === library && url.searchParams.get("q") === "Carnet");
  await expect(trusted.locator(".mw-quote-list")).toBeVisible();
  await expect(trusted.locator("[name=homeEligible]")).toHaveCount(0);
  await trusted.locator(".mw-quote-form .cm-content").first().waitFor({ state: "attached" });
  await trusted.locator("[name=text]").fill("A square is a sum of odd numbers.");
  await submit(trusted);
  const translation = await db.quote.findFirstOrThrow({ where: { language: "en" } });
  assert.equal(translation.translationGroupId, entry.translationGroupId);
  assert.equal(translation.homeEligible, false);
  await guest.goto(path);
  await guest.locator('.mw-quote-tools a[hreflang="en"]').click();
  await expect(guest.locator(".mw-quote-item[aria-current=true] blockquote")).toContainText("A square");
  await expect(guest.locator(".mw-quote-item")).toHaveCount(1);
  console.log("Language selection, translation, catalogue filters and both backlinks OK");

  await trusted.goto(library + "?q=Carnet&language=fr");
  await trusted.getByRole("link", { name: "Modifier", exact: true }).click();
  await expect(trusted.locator("#quote-editor")).toBeVisible();
  await trusted.getByRole("link", { name: "Annuler" }).click();
  await expect(trusted.locator("#quote-editor")).toHaveCount(0);
  assert.equal(new URL(trusted.url()).searchParams.get("q"), "Carnet");
  await trusted.getByRole("link", { name: "Modifier", exact: true }).click();
  await fits(trusted);
  await expect(trusted.locator("[name=homeEligible]")).toHaveCount(0);
  await trusted.locator(".mw-quote-form .cm-content").first().waitFor({ state: "attached" });
  await trusted.locator("[name=text]").fill("Une nouvelle version du texte.");
  await submit(trusted);
  assert.equal(new URL(trusted.url()).searchParams.get("q"), "Carnet");
  assert.equal((await db.quote.findUniqueOrThrow({where:{id:entry.id}})).homeEligible, false);
  await guest.goto("/");
  await expect(picked(guest)).toHaveCount(0);
  await admin.goto(library + "?language=fr");
  await admin.locator(".mw-quote-item form button").click();
  await expect(admin.locator(".mw-quote-item")).toHaveCount(0);
  await guest.goto(oldPath);
  await expect(guest.locator(".mw-quote")).toHaveCount(0);
  await guest.goto("/search?q=nouvelle");
  await expect(guest.locator("#results-quotes").getByText(/Une nouvelle version/)).toHaveCount(0);
  await admin.goto(library + "?status=archived");
  await admin.locator(".mw-quote-item form button").click();
  await expect(admin.locator(".mw-quote-item")).toHaveCount(0);
  await guest.goto(path);
  await expect(guest.locator(".mw-quote")).toBeVisible();
  console.log("Revocation, immediate withdrawal, archive, restoration OK");

  // Simulate older publication days without changing the app clock.
  const second = await db.quote.create({data:{slug:key+"-second", language:"fr",text:"Deux",homeEligible:true}});
  const third = await db.quote.create({data:{slug:key+"-third",language:"fr",text:"Trois",homeEligible:true}});
  const updated = await db.quote.update({where:{id:entry.id},data:{homeEligible:true}});
  await db.quoteDay.updateMany({where:{quoteId:entry.id},data:{dateKey:"2020-01-01"}});
  for (const [index, expected] of [second, third, updated].entries()) {
    await guest.goto("/");
    await expect(picked(guest).locator("blockquote")).toContainText(expected.text);
    await expect(picked(guest).locator("a")).toHaveCount(expected.mathematicianId ? 2 : 0);
    await db.quoteDay.updateMany({where:{dateKey:{gt:"2020-01-04"}},data:{dateKey:"2020-01-0" + (index + 2)}});
  }
  console.log("No repeat before every eligible quote has appeared");
  await db.quote.createMany({data: Array.from({length:61},(_,i)=>({
    slug: key + "-older-" + i, text: "Exemple " + i, language: "fr"
  }))});
  await admin.goto(oldPath);
  await expect(admin).toHaveURL(url => url.pathname === library && url.searchParams.get("quote") === entry.slug);
  await expect(admin.locator(".mw-quote-item[aria-current=true] blockquote")).toContainText("Une nouvelle version");
  await expect(admin.locator(".pagination-status")).toContainText("3");
  await expect(admin.locator(".mw-quote-item[aria-current=true] blockquote")).toBeInViewport();
  await guest.goto(path);
  await expect(guest.locator(".mw-quote-item[aria-current=true] blockquote")).toContainText("Une nouvelle version");
  await expect(guest.locator(".mw-quote-item")).toHaveCount(61);
  await fits(guest);
  console.log("Old bookmarks, exact translation, inline editing, paging and filters OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await db.quote.deleteMany({where:{OR:[{contributorId:{in:ids}},{slug:{startsWith:key}}]}});
  if (exampleTip) await db.tip.delete({ where: { id: exampleTip.id } });
  await db.problem.deleteMany({where:{slug:{startsWith:key}}});
  await db.concept.deleteMany({where:{slug:key}});
  await db.libraryReference.deleteMany({where:{slug:key}});
  await db.mathematician.deleteMany({where:{slug:key}});
  await db.user.deleteMany({where:{id:{in:ids}}});
  await db.$disconnect();
}
