// Use a disposable PostgreSQL instance and a local production build.
import { PrismaClient } from "@prisma/client";
import { randomUUID, createHmac } from "node:crypto";
import { chromium, webkit, expect as baseExpect } from "@playwright/test";
import assert from "node:assert/strict";

const baseURL = process.env.APP_URL;
assert.ok(["http://127.0.0.1:3210", "http://127.0.0.1:3211"].includes(baseURL));
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "55436");
const db = new PrismaClient();
const expect = baseExpect.configure({ timeout: 15000 });
try {
  for (const [engine, locale] of [[chromium, "fr"], [webkit, "en"]]) {
    const browser = await engine.launch({ headless: true });
    const username = "save-" + randomUUID(), token = randomUUID();
    try {
      const author = await db.user.create({ data: {
        role: "MODERATOR", username, profileSlug: username, emailVerifiedAt: new Date(),
        sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
          tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
      } });
      const context = await browser.newContext({ baseURL, viewport: { width: locale === "fr" ? 1280 : 375, height: 850 } });
      await context.addCookies([{ name: "math_woods_session", value: token, url: baseURL },
        { name: "math-woods-language", value: locale, url: baseURL }]);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      let posts = 0, loads = 0;
      page.on("request", r => {
        if (r.method() === "POST" && r.headers()["next-action"]) posts++;
        if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads++;
      });
      const form = page.locator(".essay-form");
      const save = form.locator("button[value=draft]");
      const saved = page.locator(".essay-actions [role=status]");
      const label = locale === "fr" ? "Brouillon enregistré" : "Draft saved";
      const editor = form.locator(".essay-composer .cm-content:visible");
      const read = () => db.explorationArticle.findFirstOrThrow({ where: { authorId: author.id } });
      // Simulate a deployment during editing. Only change the version sent by
      // the tab, never the server's receipt, permissions, or redirect target.
      async function staleTab() {
        await page.evaluate(() => {
          const set = FormData.prototype.set;
          FormData.prototype.set = function (name, value, ...rest) {
            return set.call(this, name, name === "editorBuild" ? "old-tab" : value, ...rest);
          };
        });
      }
      await page.goto("/explorations/new");
      await editor.waitFor();
      await form.locator("input[name=title]").fill("Arbres");
      await editor.click();
      await page.keyboard.insertText("Page 1");
      await form.getByRole("button", { name: locale === "fr" ? "Ajouter une page" : "Add a page" }).click();
      await expect(form.locator("input[name=activePage]")).toHaveValue("2");
      await editor.click();
      await page.keyboard.insertText("Page 2");
      const beforeSave = loads;
      await staleTab();
      await save.click();
      await expect(saved).toHaveText(label);
      await editor.waitFor();
      const first = await read();
      assert.equal(first.publishedAt, null);
      assert.equal(first.version, 1);
      assert.deepEqual(first.draft.additionalPages, ["Page 2"]);
      assert.equal(first.draft.bodyMarkdown, "Page 1");
      assert.equal(posts, 1);
      assert.equal(loads, beforeSave + 1);
      const path = "/explorations/" + first.slug + "/edit?saved=1&page=2";
      const savedUrl = new URL(page.url());
      assert.equal(savedUrl.pathname, "/explorations/" + first.slug + "/edit");
      assert.equal(savedUrl.searchParams.get("saved"), "1");
      assert.equal(savedUrl.searchParams.get("page"), "2");
      await expect(form.locator("input[name=activePage]")).toHaveValue("2");

      // A normal subsequent save to the exact same URL stays in the editor.
      await form.locator("input[name=title]").fill("Arbres et forêts");
      await expect(saved).toHaveText("");
      await save.click();
      await expect(saved).toHaveText(label);
      await editor.waitFor();
      assert.equal(loads, beforeSave + 1);
      assert.equal(posts, 2);
      assert.equal((await read()).version, 2);
      assert.equal((await read()).draft.title, "Arbres et forêts");
      assert.equal(await db.explorationArticle.count({where: {authorId: author.id}}), 1);

      // The preview also writes the draft. Keep the current page and never
      // turn this private write into a publication or submit it twice.
      await staleTab();
      await form.locator("button[value=preview]").click();
      await expect(page).toHaveURL(url => url.pathname === "/explorations/" + first.slug + "/preview"
        && url.searchParams.get("page") === "2");
      await expect(page.locator(".essay-paper")).toContainText("Page 2");
      assert.equal(posts, 3);
      assert.equal((await read()).version, 3);
      assert.equal((await read()).publishedAt, null);
      await page.goto(path);
      await editor.waitFor();
      const beforeConflict = loads;

      // A conflict must leave the unsaved form in place, even on an old build.
      await staleTab();
      await form.locator("input[name=title]").fill("À garder");
      await db.explorationArticle.update({ where: { id: first.id }, data: { version: { increment: 1 } } });
      await save.click();
      await expect(page.locator(".essay-actions [role=alert]")).toContainText(
        locale === "fr" ? "Le texte a changé ailleurs" : "The text changed elsewhere");
      await expect(form.locator("input[name=title]")).toHaveValue("À garder");
      assert.equal(loads, beforeConflict);
      assert.equal((await read()).draft.title, "Arbres et forêts");
      assert.deepEqual(errors, []);
      console.log(engine.name(), locale, "old tab, page 2, one save, same URL, preview and conflict OK");
    } finally {
      await browser.close();
      await db.explorationArticle.deleteMany({ where: { author: { username } } });
      await db.user.deleteMany({ where: { username } });
    }
  }
} finally { await db.$disconnect(); }
