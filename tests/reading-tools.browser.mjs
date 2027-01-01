import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";
import { withConceptNote } from "../lib/concept-note.ts";
import { renderMarkdown } from "../lib/markdown.ts";

nextEnv.loadEnvConfig(process.cwd(), true);
const baseURL = process.env.MW_TEST_URL ?? "http://127.0.0.1:3000";
for (const url of [baseURL, process.env.DATABASE_URL])
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(url).hostname), "Local tests only");
const db = new PrismaClient(), prefix = "reading-" + randomUUID(), token = randomUUID();
const dir = "runtime/reading-tools";
mkdirSync(dir, { recursive: true });
const expect = baseExpect.configure({ timeout: 20000 });
try {
  const author = await db.user.create({ data: {
    username: prefix, profileSlug: prefix, displayName: "Ada " + prefix.slice(8, 12), role: "ADMIN", emailVerifiedAt: new Date(), conceptGuideAcknowledgedAt: new Date(),
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET?.trim() || "development-only-change-me").update(token).digest("hex") } }
  } });
  const image = baseURL + "/art/birch-grove.jpg";
  const article = "La **fonction exponentielle** vérifie $f'=f$.\n\n![Forêt](" + image + ' "Artiste | CC BY | https://example.org")';
  const concept = await db.concept.create({ data: {
    title: "Exponentielle", slug: prefix, language: "fr", createdById: author.id, status: "USABLE",
    canAppearInConceptBrowser: false, domainCode: "analysis",
    aliases: { create: { alias: "Exponentielles", aliasSlug: prefix + "-alias" } },
    bodyMarkdown: withConceptNote(article, "Pour un autre sens, voir [[Série entière]]."), bodyHtml: await renderMarkdown(article)
  } });
  const exercise = await db.problem.create({ data: {
    authorId: author.id, slug: prefix, language: "fr", isExercise: true, status: "PUBLISHED",
    title: "Projection de $x^2$", bodyMarkdown: "1) Justifier.\n\nOn pose $p$.\n2) Calculer.\n3) Conclure.", bodyHtml: "",
    conceptExerciseLinks: { create: { conceptId: concept.id } }
  } });
  const markdown = "Introduction\n\n## Livre I\nAxiomes\n\n## Livre II\n[Définition](/concepts/" + prefix + ")";
  const book = { slug: prefix, searchable: true, dedupeKey: prefix, canonicalTitle: "Éléments", authors: "Euclide", referenceType: "BOOK", iconUrl: image,
    imageCredit: "Artiste", imageLicense: "CC BY", imageCreditUrl: "https://example.org", imageAlt: "Forêt " + prefix };
  await db.libraryReference.create({ data: {
    ...book, status: "PUBLISHED", translations: { create: { language: "fr", displayTitle: "Éléments", descriptionMarkdown: markdown,
      descriptionHtml: await renderMarkdown(markdown) } },
    problemLinks: { create: { problemId: exercise.id, text: "Éléments", locator: "Livre 1, proposition 2" } },
    conceptLinks: { create: { conceptId: concept.id, text: "Éléments", locator: "Livre 2" } }
  } });
  await db.libraryReference.create({ data: { ...book, status: "DRAFT", slug: prefix + "-draft", dedupeKey: prefix + "-draft" } });
  for (const [engine, locale, width, height] of [[chromium,"fr",1280,880], [webkit,"en",375,760]]) {
    const browser = await engine.launch({ headless: true });
    try {
      const context = await browser.newContext({ baseURL, viewport: { width, height } });
      await context.addCookies([{ name:"math_woods_session", value:token, url:baseURL },{ name:"math-woods-language", value:locale, url:baseURL }]);
      const errors = [];
      let page;
      const goto = async href => {
        // Keep separate document loads independent of dev-server HMR while
        // retaining the real client-side navigation from the work to Book I.
        if (page) await page.close();
        page = await context.newPage();
        page.setDefaultTimeout(25000);
        page.on("pageerror", e => errors.push(href + " " + e.message));
        page.on("console", msg => { if (msg.type() === "error") console.log("Console", msg.text().slice(-600)); });
        const response = await page.goto(href, { timeout: 120000, waitUntil:"domcontentloaded" });
        assert.ok(response.ok(), href + " " + response.status());
        console.log(engine.name(), href);
      };
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Horizontal overflow " + page.url());
      const capture = async name => {
        await page.waitForLoadState("networkidle");
        if (name === "images" || name === "book") {
          await expect.poll(() => page.locator(".forest-page-hero > img").evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
        }
        if (name === "images") {
          await expect.poll(() => page.locator(".image-catalogue img").evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
          await page.locator(".image-catalogue-search input[type=search]").fill("");
        }
        await page.screenshot({caret:"initial", path:dir + "/" + locale + "-" + name + ".png"});
      };
      await goto("/concepts/" + prefix);
      await expect(page.locator(".concept-hatnote a")).toBeVisible();
      await expect(page.locator(".concept-alias-list li")).not.toBeVisible();
      const img = page.locator(".concept-reading-surface img[data-view-image]");
      await expect(img).toBeVisible();
      await capture("concept");
      await fits();
      assert.ok((await page.locator(".concept-reading-surface").boundingBox()).y < height * .60);
      await page.locator(".content-status-trigger").click();
      await expect(page.locator(".content-status-panel")).toBeVisible();
      await page.keyboard.press("Escape");
      await img.focus();
      await page.keyboard.press("Enter");
      const dialog = () => page.locator(".mw-image-viewer[open]");
      await expect(dialog()).toContainText("CC BY");
      await page.keyboard.press("Escape");
      await page.locator(".concept-alias-list summary").click();
      await expect(page.locator(".concept-alias-list li")).toHaveText("Exponentielles");
      await goto("/problems/" + prefix);
      await expect(page.locator(".exercise-concept-link")).toHaveText("Exponentielle");
      await expect(page.locator('ol[start="2"] > li')).toHaveCount(2);
      await capture("exercise");
      await fits();
      await goto("/contributing/guides/concepts");
      await expect(page.locator(".concept-guide-welcome")).toContainText(locale === "fr" ? "N'hésitez pas" : "Go ahead");
      await capture("guide");
      await goto("/library/references/" + prefix + "?lang=fr");
      await expect(page.locator(".reference-site-links .library-link-item")).toHaveCount(1);
      await expect(page.locator(".reference-site-links .katex")).toHaveCount(1);
      await expect(page.locator(".reference-site-links[open]")).toHaveCount(0);
      await capture("book");
      await page.getByRole("link",{name:"Livre I",exact:true}).click();
      await expect(page.locator(".library-reading-card")).toContainText("Axiomes");
      await expect(page.locator(".reference-site-links[open]")).toHaveCount(1);
      await fits();
      await page.waitForLoadState("networkidle");
      const imagesTab = '.library-nav-link[href="/library/images"]';
      for (const role of ["ADMIN", "MODERATOR", "USER"]) {
        await db.user.update({ where: { id: author.id }, data: { role } });
        await goto("/library/references");
        await expect(page.locator('.library-nav-link[data-section="references"]')).toBeVisible();
        await expect(page.locator(imagesTab)).toHaveCount(0);
        await expect(page.locator('a[href="/library/references/new"]')).toHaveCount(role === "USER" ? 0 : 1);
        await expect(page.locator(".library-catalogue-export")).toHaveCount(role === "USER" ? 0 : 1);
        const denied = await context.request.get("/library/images?q=" + prefix, { maxRedirects: 0 });
        assert.ok([303, 307, 308].includes(denied.status()), role + " cannot open the image catalogue");
      }
      await db.user.update({ where: { id: author.id }, data: { role: "OWNER" } });
      await goto("/library/references");
      await expect(page.locator(imagesTab)).toHaveCount(1);
      await goto("/library/images?q=" + prefix);
      await expect(page.locator(imagesTab)).toHaveAttribute("aria-current", "page");
      await expect(page.locator(".image-catalogue-card")).toHaveCount(1);
      await capture("images");
      await fits();
      await page.locator(".image-catalogue img[data-view-image]").click();
      await db.user.update({ where: { id: author.id }, data: { role: "ADMIN" } });
      await expect(dialog()).toContainText("Artiste");
      await expect(dialog()).toContainText("CC BY");
      await capture("credit");
      await page.keyboard.press("Escape");
      if (locale === "fr") {
        await goto("/concepts/" + prefix + "/edit");
        const note = page.locator(".concept-note-field input");
        await expect(note).toHaveValue("Pour un autre sens, voir [[Série entière]].");
        await expect(page.locator(".cm-editor").first()).toBeVisible();
        await note.fill("Voir [[Logarithme]].");
        await expect.poll(() => note.evaluate(el => new FormData(el.form).get("bodyMarkdown"))).toContain("Voir [[Logarithme]].");
      }
      const guest = await browser.newContext({ baseURL, viewport: { width, height } });
      await guest.addCookies([{ name:"math-woods-language", value:locale, url:baseURL }]);
      const visitor = await guest.newPage();
      visitor.on("pageerror", e => errors.push("visitor " + e.message));
      for (const section of ["", "/history", "/mathematicians", "/quotes?add=1", "/references"]) {
        await visitor.goto("/library" + section, { timeout: 90000, waitUntil:"domcontentloaded" });
        await expect(visitor.locator(".library-nav-link[aria-current=page]")).toHaveCount(1);
        await expect(visitor.locator(imagesTab)).toHaveCount(0);
        await expect(visitor.locator('.library-root a[href$="/new"], .library-catalogue-export, .mw-quote-form')).toHaveCount(0);
        assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), section);
      }
      if (width < 500) await visitor.locator(".nav-menu > summary").click();
      await expect(visitor.locator('header a[href="/library"]:visible')).toHaveCount(1);
      const record = "/library/references/" + prefix;
      await visitor.goto(record + "?lang=fr&part=book-1");
      await expect(visitor.locator(".library-reading-card")).toContainText("Axiomes");
      await expect(visitor.locator('.library-root a[href*="/edit"], .library-root a[href*="/history?"]')).toHaveCount(0);
      const response = await guest.request.get("/library/images", { maxRedirects: 0 });
      assert.ok([303, 307, 308].includes(response.status()));
      await guest.close();
      assert.deepEqual(errors, []);
      console.log("PASS", engine.name(), locale);
    } finally { await browser.close(); }
  }
} finally {
  await db.libraryReference.deleteMany({ where: { slug: { in: [prefix, prefix + "-draft"] } } });
  await db.problem.deleteMany({ where: { slug: prefix } });
  await db.concept.deleteMany({ where: { slug: prefix } });
  await db.user.deleteMany({ where: { username: prefix } });
  await db.$disconnect();
}
