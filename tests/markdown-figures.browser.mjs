// Run against a disposable migrated PostgreSQL instance and a local Next server.
import { PrismaClient } from "@prisma/client";
import { randomUUID, createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";
import assert from "node:assert/strict";
import { markdownImageSrcWithWidth, markdownImageSizingFromSrc } from "../lib/markdown-images.ts";
import { emptyArticle } from "../lib/articles.ts";

const baseURL = process.env.APP_URL;
assert.ok(["http://127.0.0.1:3210", "http://127.0.0.1:3211"].includes(baseURL));
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "55436");
const db = new PrismaClient(), prefix = "fig-" + randomUUID(), token = randomUUID();
const dir = "runtime/figures";
mkdirSync(dir, { recursive: true });
const expect = baseExpect.configure({ timeout: 10000 });
const image = baseURL + "/art/birch-grove.jpg";
const path = "/explorations/" + prefix;

try {
  const author = await db.user.create({ data: {
    role: "MODERATOR", username: prefix, profileSlug: prefix, displayName: "Auteur de test", emailVerifiedAt: new Date(),
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
  } });
  const book = { slug: prefix, searchable: true, dedupeKey: prefix, canonicalTitle: "Éléments", authors: "Euclide", referenceType: "BOOK" };
  const ref = await db.libraryReference.create({ data: { ...book, status: "PUBLISHED" } });
  const part = await db.libraryReferencePage.create({ data: { referenceId: ref.id, key: "livre-1",
    translations: { create: { language: "fr", title: "Livre I", markdown: "Définitions", html: "Définitions" } } } });
  const draft = await db.libraryReference.create({ data: { ...book, status: "DRAFT", dedupeKey: prefix + "-draft", slug: prefix + "-draft" } });
  const options = { placement: "right", caption: "Une forêt de $n$ arbres", key: "forest01",
    credit: "Illustration de test", license: "CC BY", source: "https://example.org/a", reference: ref.id, page: part.id };
  const picture = "![Arbres](" + markdownImageSrcWithWidth(image, 38, true, options) + ")";
  const bodyMarkdown = [
    "Observons la [figure](#mw-figure-forest01).",
    picture + "\nUne forêt est un graphe sans cycle. Chacune de ses composantes connexes est un arbre. " +
      "Si on retire une feuille et son unique arête, la composante restante ne contient toujours aucun cycle.",
    "On peut donc raisonner par récurrence sur le nombre de sommets.",
    "$$|E|=|V|-k$$",
    "## Un autre exemple",
    "Avant\n![Exemple](" + image + '#mw-width-32 "Auteur | CC0 | https://example.org")\nAprès',
    "Dernier paragraphe."
  ].join("\n\n");
  const fields = { title: "Arbres et forêts", domainCodes: ["algebra"], bodyMarkdown, summary: "Une promenade." };
  await db.explorationArticle.create({ data: {
    ...fields, slug: prefix, language: "fr", authorId: author.id, creationKey: prefix, revision: 1, publishedAt: new Date(),
    revisions: { create: { version: 1, snapshot: { ...emptyArticle, ...fields } } }
  } });
  for (const [engine, locale, width] of [[chromium, "fr", 1360], [webkit, "en", 375]]) {
    const browser = await engine.launch({ headless: true });
    const name = engine.name(), fr = locale === "fr";
    try {
      const guest = await browser.newContext({ baseURL });
      const endpoint = "/api/library/image-sources";
      assert.deepEqual(await (await guest.request.get(endpoint + "?id=" + ref.id)).json(), { allowed: false });
      await guest.close();
      const context = await browser.newContext({ baseURL, viewport: { width, height: 850 } });
      await context.addCookies([{ name: "math_woods_session", value: token, url: baseURL }, { name: "math-woods-language", value: locale, url: baseURL }]);
      const page = await context.newPage(), errors = [];
      page.setDefaultTimeout(13000);
      page.on("pageerror", e => errors.push(e.message));
      assert.equal((await (await page.request.get(endpoint + "?id=" + draft.id)).json()).book, undefined);
      const search = await (await page.request.get(endpoint + "?q=Euclide")).json();
      assert.ok(search.results.some(entry => entry.id === ref.id));
      assert.ok(!search.results.some(entry => entry.id === draft.id));
      await page.goto(path);
      const first = page.locator(".essay-paper .mw-figure-right");
      await expect(first.locator(".mw-figure-caption .katex")).toBeVisible();
      await expect(first.locator("img")).toHaveAttribute("data-view-image", "");
      await expect.poll(() => first.locator("img").evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
      assert.equal(await first.evaluate(el => getComputedStyle(el).float), fr ? "right" : "none");
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await fits();
      await page.screenshot({path: dir + "/" + name + "-reading.png"});
      const link = page.locator(".mw-figure-link");
      await expect(link).toHaveText("figure 1");
      await link.click();
      const dialog = page.locator(".mw-image-viewer[open]");
      await expect(dialog.getByText("Éléments · Livre I")).toHaveAttribute("href", /part=livre-1/);
      await expect(dialog.getByRole("link", { name: "Source" })).toHaveAttribute("href", "https://example.org/a");
      await expect(dialog.locator(".katex")).toBeVisible();
      await expect(dialog).toContainText("Illustration de test");
      await page.screenshot({path: dir + "/" + name + "-viewer.png"});
      await dialog.getByRole("button", { name: fr ? "Agrandir" : "Zoom in" }).click();
      await expect(dialog).toContainText("140 %");
      await dialog.getByRole("button", { name: fr ? "Réinitialiser le zoom" : "Reset zoom" }).click();
      await expect(dialog).toContainText("100 %");
      const stage = dialog.locator(".mw-zoom-stage");
      await stage.dblclick();
      await expect(dialog).toContainText("200 %");
      await page.keyboard.press("0");
      await expect(dialog).toContainText("100 %");
      const box = await stage.boundingBox();
      await page.mouse.move(box.x + box.width * .8, box.y + box.height * .5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * .2, box.y + box.height * .5, { steps: 7 });
      await page.mouse.up();
      await expect(dialog).toContainText("CC0");
      await page.keyboard.press("ArrowLeft");
      await expect(dialog).toContainText("CC BY");
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await first.locator("img").click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: fr ? "Fermer" : "Close" }).click();
      await expect(dialog).toHaveCount(0);
      if (engine === chromium) {
        const session = await context.newCDPSession(page);
        await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
        await first.locator("img").click();
        const area = await stage.boundingBox();
        const pinch = (type, gap) => session.send("Input.dispatchTouchEvent", { type, touchPoints: gap ?
          [1, -1].map((sign, id) => ({ id, x: area.x + area.width / 2 + sign * gap, y: area.y + area.height / 2 })) : [] });
        await pinch("touchStart", 40);
        await pinch("touchMove", 70);
        await pinch("touchMove", 100);
        await pinch("touchEnd", 0);
        await expect(stage).toHaveAttribute("data-zoomed", "true");
        await page.keyboard.press("Escape");
        await session.send("Emulation.setTouchEmulationEnabled", {enabled: false});
        await session.detach();
      }
      console.log(name, "published layout, restricted sources, numbered links, viewer, zoom and swipe OK");

      await page.goto(path + "/edit");
      const widgets = page.locator(".cm-md-image");
      await expect(widgets).toHaveCount(2);
      const last = widgets.last();
      await last.locator(".cm-md-image-border-toggle input").check();
      const markdown = page.locator("textarea[name=bodyMarkdown]").first();
      await expect(markdown).toHaveValue(/mw-width-32&mw-border "Auteur \| CC0 \| https:\/\/example.org"/);
      await last.locator("img").click();
      const form = page.locator(".mw-image-settings[open]");
      await expect(form).toBeVisible();
      await form.getByRole("button", { name: fr ? "Gauche" : "Left" }).click();
      await page.screenshot({path: dir + "/" + name + "-placement.png"});
      await form.getByLabel(fr ? "Légende" : "Caption", {exact:true}).fill("Angle $ABC$");
      await expect(form.locator(".katex")).toBeVisible();
      await form.getByRole("checkbox", { name: fr ? "Numéroter cette figure" : "Number this figure" }).check();
      await form.getByRole("searchbox").fill("Euclide");
      await form.locator(".mw-figure-results button").first().click();
      await form.locator("select").selectOption(String(part.id));
      await expect(form.getByLabel(fr ? "Auteur ou crédit" : "Author or credit")).toHaveValue("Auteur");
      await fits();
      await page.screenshot({path: dir + "/" + name + "-settings.png"});
      await form.getByRole("button", {name:fr ? "Appliquer" : "Apply"}).click();
      await expect(form).toHaveCount(0);
      await expect(last).toHaveAttribute("data-placement", "left");
      const source = await markdown.inputValue();
      const info = markdownImageSizingFromSrc(source.match(/!\[Exemple\]\((\S+?)\)/)[1]);
      assert.equal(info.figure.credit, "Auteur");
      assert.equal(info.figure.page, part.id);
      assert.equal(info.figure.placement, "left");
      assert.equal(info.figure.caption, "Angle $ABC$");
      assert.ok(info.figure.key);
      assert.equal(info.width, 32);
      assert.equal(info.bordered, true);
      await last.locator(".cm-md-image-move").press("ArrowDown");
      await expect(markdown).not.toHaveValue(source);
      await page.keyboard.press("Control+z");
      await expect(markdown).toHaveValue(source);
      await last.scrollIntoViewIfNeeded();
      await page.screenshot({path: dir + "/" + name + "-editor.png"});
      const handle = last.locator(".cm-md-image-move");
      const destination = page.locator(".cm-line").filter({hasText: "Après"}).last();
      const dest = await destination.boundingBox(), drag = await handle.boundingBox();
      await page.mouse.move(drag.x + drag.width / 2, drag.y + drag.height / 2);
      await page.mouse.down();
      await page.mouse.move(dest.x + 10, dest.y + dest.height - 2, { steps: 8 });
      await expect(page.locator(".mw-figure-drop")).toBeVisible();
      await page.mouse.up();
      await expect(markdown).toHaveValue(/Après\n!\[Exemple\]/);
      await page.keyboard.press("Control+z");
      await expect(markdown).toHaveValue(source);
      await fits();
      assert.deepEqual(errors, []);
      console.log(name, "settings, attribution, movement, undo and private draft OK");
    } finally { await browser.close(); }
  }
} finally {
  await db.explorationArticle.deleteMany({ where: { slug: prefix } });
  await db.libraryReference.deleteMany({ where: { slug: { in: [prefix, prefix + "-draft"] } } });
  await db.user.deleteMany({ where: { username: prefix } });
  await db.$disconnect();
}
