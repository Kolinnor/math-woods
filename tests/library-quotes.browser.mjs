// Run only on a fresh isolated database and its matching local Next.js server.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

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
const screenshots = !!process.env.QUOTE_SCREENSHOTS;

async function visit(role, language = "fr", width = 1280) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await context.addCookies([{ name: "math-woods-language", value: language, url: baseURL }]);
  if (role) {
    const token = randomUUID();
    const user = await db.user.create({ data: {
      role, username: key + role, profileSlug: key + role, emailVerifiedAt: new Date(),
      sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
        tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
    } });
    ids.push(user.id);
    await context.addCookies([{ name: "math_woods_session", value: token, url: baseURL }]);
  }
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  page.on("pageerror", error => errors.push(error.message.slice(0, 130)));
  return page;
}

async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.url());
}

async function submit(page) {
  const form = page.locator(".mw-quote-form");
  await form.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(url => url.pathname.startsWith("/quotes/"));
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
  const person = await db.mathematician.create({ data: {
    slug: key, name: "Ada Exemple", birthPlace: "", lifespan: "1800–1880", status: "PUBLISHED",
    translations: { create: { language: "fr", displayName: "Ada Exemple" } }
  } });
  const book = await db.libraryReference.create({ data: {
    slug: key, canonicalTitle: "Carnet des nombres", referenceType: "BOOK", status: "PUBLISHED", dedupeKey: key,
    translations: { create: { language: "fr", displayTitle: "Carnet des nombres" } }
  } });
  await db.problem.create({ data: {
    slug: key, title: "Exercice", bodyHtml: "<p>Exercice</p>", bodyMarkdown: "Exercice", language: "fr", authorId: ids[0]
  } });
  await db.concept.create({ data: {
    slug: key, title: "Définition", bodyHtml: "<p>Terme</p>", bodyMarkdown: "Terme", language: "fr", canAppearInConceptBrowser: true
  } });

  await admin.goto(library + "/new");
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
  await form.locator("[name=passage]").fill("p. 7");
  await form.locator("[name=dateLabel]").fill("Vers 1850");
  await form.locator("details > summary").first().click();
  await form.locator("[name=problemSlugs]").fill(baseURL + "/problems/" + key);
  await form.locator("[name=conceptSlugs]").fill(key);
  await check.check();
  await expect(picked(admin).locator(".katex")).toBeVisible();
  if (screenshots) await form.screenshot({path: "../quotation-form.png"});
  await submit(admin);
  const entry = await db.quote.findFirstOrThrow({ where: { text: math } });
  const path = "/quotes/" + entry.slug;
  assert.equal(entry.mathematicianId, person.id);
  assert.equal(entry.referenceId, book.id);
  assert.equal(entry.homeEligible, true);
  await guest.goto(path);
  await expect(guest.locator(".mw-quote blockquote .katex")).toBeVisible();
  await expect(guest.locator('a[href^="/library/"]')).toHaveCount(0);
  await expect(guest.locator('a[href*="/problems/' + key + '"]').first()).toBeVisible();
  await expect(guest.locator('a[href*="/concepts/' + key + '"]').first()).toBeVisible();
  await fits(guest);
  console.log("Public quote, LaTeX, source, permissions and linked pages OK");

  await Promise.all([guest.goto("/"), ordinary.goto("/"), english.goto("/")]);
  for (const reader of [guest, ordinary]) {
    await expect(picked(reader)).toHaveCount(1);
    await expect(picked(reader).locator("a")).toHaveAttribute("href", path);
    await fits(reader);
  }
  await expect(picked(english)).toHaveCount(0);
  assert.equal(await db.quoteDay.count(), 1);
  if (screenshots) {
    await picked(guest).screenshot({path: "../quotation-mobile.png"});
    await picked(ordinary).screenshot({path: "../quotation-wide.png"});
  }
  for (const catalogue of ["mathematicians", "references"]) {
    await trusted.goto("/library/" + catalogue + "/" + key + "?lang=fr");
    await expect(trusted.locator(".mw-quote-related a")).toHaveAttribute("href", path);
  }
  await admin.goto(library + "?status=eligible&author=Ada&language=fr");
  await expect(admin.locator(".mw-quote-item")).toHaveCount(1);
  await expect(admin.locator(".mw-quote-item")).toContainText("Dernière apparition");
  if (screenshots) await admin.locator(".library-catalogue-workspace").screenshot({path:"../quotation-catalogue.png"});
  await trusted.goto(library + "?q=Carnet");
  await expect(trusted.locator(".mw-quote-item")).toHaveCount(1);
  await fits(trusted);
  await trusted.goto(library + "/new?translate=" + entry.slug);
  await expect(trusted.locator("[name=homeEligible]")).toHaveCount(0);
  await trusted.locator(".mw-quote-form .cm-content").first().waitFor({ state: "attached" });
  await trusted.locator("[name=text]").fill("A square is a sum of odd numbers.");
  await submit(trusted);
  const translation = await db.quote.findFirstOrThrow({ where: { language: "en" } });
  assert.equal(translation.translationGroupId, entry.translationGroupId);
  assert.equal(translation.homeEligible, false);
  await guest.goto(path);
  await expect(guest.locator('.translation-menu a[href*="' + translation.slug + '"]')).toHaveCount(1);
  console.log("Language selection, translation, catalogue filters and both backlinks OK");

  await trusted.goto(library + "/" + entry.slug + "/edit");
  await fits(trusted);
  await expect(trusted.locator("[name=homeEligible]")).toHaveCount(0);
  await trusted.locator(".mw-quote-form .cm-content").first().waitFor({ state: "attached" });
  await trusted.locator("[name=text]").fill("Une nouvelle version du texte.");
  await submit(trusted);
  assert.equal((await db.quote.findUniqueOrThrow({where:{id:entry.id}})).homeEligible, false);
  await guest.goto("/");
  await expect(picked(guest)).toHaveCount(0);
  await admin.goto(library + "?language=fr");
  await admin.locator(".mw-quote-item form button").click();
  await expect(admin.locator(".mw-quote-item")).toHaveCount(0);
  await guest.goto(path);
  await expect(guest.locator(".mw-quote")).toHaveCount(0);
  await guest.goto("/search?q=nouvelle");
  await expect(guest.locator('a[href="' + path + '"]')).toHaveCount(0);
  await admin.goto(library + "?status=archived");
  await admin.locator(".mw-quote-item form button").click();
  await expect(admin.locator(".mw-quote-item")).toHaveCount(0);
  await guest.goto(path);
  await expect(guest.locator(".mw-quote")).toBeVisible();
  console.log("Revocation, immediate withdrawal, archive, restoration OK");

  // Simulate older publication days without changing the app clock.
  const second = await db.quote.create({data:{slug:key+"-second", language:"fr",text:"Deux",homeEligible:true}});
  const third = await db.quote.create({data:{slug:key+"-third",language:"fr",text:"Trois",homeEligible:true}});
  await db.quote.update({where:{id:entry.id},data:{homeEligible:true}});
  await db.quoteDay.updateMany({where:{quoteId:entry.id},data:{dateKey:"2020-01-01"}});
  for (const [index, expected] of [second, third, entry].entries()) {
    await guest.goto("/");
    await expect(picked(guest).locator("a")).toHaveAttribute("href","/quotes/" + expected.slug);
    await db.quoteDay.updateMany({where:{dateKey:{gt:"2020-01-04"}},data:{dateKey:"2020-01-0" + (index + 2)}});
  }
  console.log("No repeat before every eligible quote has appeared");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await db.quote.deleteMany({where:{OR:[{contributorId:{in:ids}},{slug:{startsWith:key}}]}});
  await db.problem.deleteMany({where:{slug:key}});
  await db.concept.deleteMany({where:{slug:key}});
  await db.libraryReference.deleteMany({where:{slug:key}});
  await db.mathematician.deleteMany({where:{slug:key}});
  await db.user.deleteMany({where:{id:{in:ids}}});
  await db.$disconnect();
}
