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

// Measuring just the float doesn't catch WebKit drawing text underneath it.
async function assertWrapping(figure, side, expectedRows) {
  // Moving a widget creates a new lazy image, even for an already cached URL.
  await figure.locator("img").evaluate(img => img.decode());
  const layout = await figure.evaluate((el, side) => {
    const editor = el.classList.contains("cm-md-image");
    const text = editor ? el.closest(".cm-line").nextElementSibling : el.parentElement;
    const photo = el.querySelector("img").getBoundingClientRect();
    const caption = el.querySelector("figcaption, .mw-figure-caption").getBoundingClientRect();
    const lines = [];
    for (const node of text.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      lines.push(...range.getClientRects());
    }
    const beside = lines.filter(r => r.bottom > photo.top + 2 && r.top < caption.bottom - 2);
    // CodeMirror can split a line into several text nodes. Count the rows
    // reaching across the column above the right-hand image, not the nodes.
    const edge = text.getBoundingClientRect().left + text.clientWidth * .75;
    const fullRows = new Set(lines.filter(r => r.bottom <= photo.top && r.right > edge).map(r => Math.round(r.top)));
    return {
      above: fullRows.size,
      beside: beside.length > 1,
      overlap: beside.some(r => side === "left" ? r.left < photo.right : r.right > photo.left)
    };
  }, side);
  if (expectedRows !== undefined) assert.equal(layout.above, expectedRows, "Full lines above the photo");
  assert.ok(layout.above > 0 && layout.beside && !layout.overlap, JSON.stringify(layout));
}

// Check the actual draft and reader, not just the editor's float class.
async function checkSavedLayout(context, placement, withHeadings = true) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/explorations/new");
  const form = page.locator(".essay-form");
  const editor = form.locator(".essay-composer .cm-content:visible");
  const title = "Les arbres";
  await form.locator("input[name=title]").fill(title);
  await editor.click();
  const url = markdownImageSrcWithWidth(image, 40, false, { placement: "center", caption: "Une forêt" });
  await page.keyboard.insertText([
    "![Forêt](" + url + ")",
    ...(withHeadings ? ["## Un arbre"] : []),
    "Un arbre à $n$ sommets possède $n-1$ arêtes.",
    // Three blank lines before the next paragraph can put it just below the float.
    ...(!withHeadings ? ["\n\n**Définition.** Un sommet de degré un est une feuille."] : []),
    "$$|E|=n-1$$",
    "> On peut le démontrer par récurrence.",
    "Un arbre réduit à un sommet n’a aucune arête. Si l’arbre a au moins deux sommets, " +
      "prenons un chemin de longueur maximale. Chacune de ses extrémités est une feuille, " +
      "sinon on pourrait prolonger le chemin ou former un cycle. Retirons l’une de ces feuilles " +
      "et son unique arête. Il reste un arbre avec un sommet et une arête de moins.",
    ...(withHeadings ? ["## Cas général"] : []),
    "Une forêt à $n$ sommets et $k$ composantes connexes possède donc $n-k$ arêtes."
  ].join("\n\n"));
  const photo = editor.locator('img[alt="Forêt"]');
  await photo.evaluate(img => img.decode());
  await photo.evaluate(img => img.scrollIntoView({ block: "center" }));
  const origin = await photo.boundingBox(), column = await editor.boundingBox();
  const y = origin.y + origin.height * .65;
  await page.mouse.move(origin.x + origin.width / 2, y);
  await page.mouse.down();
  const x = placement === "left" ? column.x + origin.width / 2 : column.x + column.width - origin.width / 2;
  await page.mouse.move(x, y, { steps: 8 });
  await expect(page.locator(".mw-figure-drop")).toBeVisible();
  await page.mouse.up();
  await expect(editor.locator(".cm-md-image")).toHaveAttribute("data-placement", placement);
  const source = await form.locator('textarea[name="bodyMarkdown"]').first().inputValue();
  const side = markdownImageSizingFromSrc(source.match(/!\[Forêt\]\((\S+?)\)/)[1]);
  assert.equal(side.figure.placement, placement);
  await form.locator("button[value=draft]").click();
  await expect(form.locator(".essay-actions [role=status]")).toHaveText(/Brouillon enregistré|Draft saved/);
  // Compare what the author saw with the saved page, including the case
  // where there is no table of contents to fill the public actions column.
  const widths = [1360, 1536, 1920, 2560, 910, 820, 375];
  async function measure(root, width) {
    await root.page().setViewportSize({ width, height: 900 });
    await root.locator('img[alt="Forêt"]').evaluate(img => img.decode());
    await root.page().evaluate(() => document.fonts.ready);
    return root.evaluate(el => {
      const line = el.querySelector(".cm-line") ?? el;
      const style = getComputedStyle(line);
      const img = el.querySelector('img[alt="Forêt"]').getBoundingClientRect();
      const caption = el.querySelector("figcaption, .mw-figure-caption").getBoundingClientRect();
      const paragraph = [...el.querySelectorAll(".cm-line, p")].find(p => p.textContent.startsWith("Un arbre à"));
      const definition = [...el.querySelectorAll(".cm-md-strong, strong")].find(node => node.textContent === "Définition.");
      const frame = el.closest(".cm-editor");
      const gutter = frame?.querySelector(".cm-gutters").getBoundingClientRect();
      return {
        editor: frame && {
          inset: gutter.left - frame.getBoundingClientRect().left,
          gutter: gutter.width,
          background: getComputedStyle(frame).backgroundColor,
          numbers: getComputedStyle(frame.querySelector(".cm-lineNumbers .cm-gutterElement")).fontSize
        },
        column: line.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        type: [style.fontFamily, style.fontSize, getComputedStyle(el).lineHeight],
        photo: [img.width, img.height, caption.bottom - img.top],
        firstLine: paragraph.getBoundingClientRect().top - img.top,
        definition: definition && {
          left: definition.getBoundingClientRect().left - img.left,
          top: definition.getBoundingClientRect().top - paragraph.getBoundingClientRect().top,
          weight: getComputedStyle(definition).fontWeight
        }
      };
    });
  }
  const editing = new Map();
  for (const width of widths) {
    const before = await measure(editor, width);
    assert.ok(Math.abs(before.editor.inset) <= 1, "Line numbers at the left edge at " + width);
    assert.ok(before.editor.gutter > 0 && before.editor.gutter <= 40, "Compact gutter at " + width);
    editing.set(width, before);
  }
  if (withHeadings) {
    // The form widths can differ. The editor and the type should look the same.
    const problem = await context.newPage();
    await problem.goto("/problems/new");
    const statement = problem.locator(".markdown-editor:has(textarea[name=bodyMarkdown]) .cm-content:visible").first();
    await statement.click();
    await problem.keyboard.insertText(source);
    await statement.blur();
    for (const width of widths) {
      const other = await measure(statement, width);
      assert.deepEqual(other.type, editing.get(width).type, "Problem and exploration typography at " + width);
      assert.deepEqual(other.editor, editing.get(width).editor, "Problem and exploration frame at " + width);
    }
    await problem.close();
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  await form.locator("button[value=preview]").click();
  const paper = page.locator(".essay-paper");
  const saved = paper.locator(".mw-figure-" + placement);
  await expect(saved).toBeVisible();
  const slug = new URL(page.url()).pathname.split("/")[2];
  const draft = await db.explorationArticle.findUniqueOrThrow({ where: { slug } });
  assert.equal(draft.publishedAt, null);
  assert.equal(draft.draft.bodyMarkdown.replaceAll("\r\n", "\n"), source.trim());
  await saved.locator("img").evaluate(img => img.decode());
  await page.evaluate(() => document.fonts.ready);

  for (const width of widths) {
    const before = editing.get(width);
    const after = await measure(paper.locator(".prose-math").first(), width);
    assert.ok(Math.abs(before.column - after.column) <= 1, "Text column at " + width);
    assert.deepEqual(before.type, after.type, "Paragraph typography at " + width);
    assert.ok(before.photo.every((size, i) => Math.abs(size - after.photo[i]) <= 1), "Photo and caption at " + width);
    // Stacked mobile images keep their editing controls under the caption.
    if (width > 375) assert.ok(Math.abs(before.firstLine - after.firstLine) <= 1, "Text beside image at " + width);
    if (!withHeadings) {
      // Measure from the first paragraph so the mobile edit toolbar cancels out.
      assert.ok(before.definition && after.definition);
      assert.equal(before.definition.weight, after.definition.weight);
      assert.ok(Math.abs(before.definition.top - after.definition.top) <= 1, "Definition height at " + width);
      assert.ok(Math.abs(before.definition.left - after.definition.left) <= 1, "Definition wrapping at " + width);
      continue;
    }
    const geometry = await paper.evaluate((el, placement) => {
      const img = el.querySelector(".mw-figure img").getBoundingClientRect();
      const bounds = selector => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector(selector));
        return range.getClientRects()[0];
      };
      const title = bounds("h2");
      const lines = [title, bounds("h2 + p"), bounds(".katex-display .katex-html"), bounds("blockquote p")];
      const beside = r => r.top < img.bottom && (placement === "left" ? r.left >= img.right : r.right <= img.left);
      return {
        beside: beside(title),
        overlap: lines.some(r => r.top < img.bottom && r.bottom > img.top && r.left < img.right && r.right > img.left),
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        allBeside: lines.every(beside)
      };
    }, placement);
    assert.equal(geometry.beside, width !== 375, "Heading at " + width);
    assert.equal(geometry.overlap, false, "Overlap at " + width);
    assert.equal(geometry.overflow, false, "Overflow at " + width);
    if (width >= 1360) assert.ok(geometry.allBeside, "Title, paragraph, formula and quote beside the photo");
    if (width === 1360) await paper.screenshot({path: dir + "/" + page.context().browser().browserType().name() + "-saved.png"});
  }
  await page.close();
}

try {
  const author = await db.user.create({ data: {
    role: "MODERATOR", username: prefix, profileSlug: prefix, displayName: "Auteur de test", emailVerifiedAt: new Date(),
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
  } });
  await db.concept.create({ data: { slug: prefix, title: "Euclide", language: "fr", createdById: author.id,
    bodyMarkdown: "Définition.", bodyHtml: "<p>Définition.</p>" } });
  const book = { slug: prefix, searchable: true, dedupeKey: prefix, canonicalTitle: "Éléments", authors: "Euclide", referenceType: "BOOK" };
  const ref = await db.libraryReference.create({ data: { ...book, status: "PUBLISHED" } });
  const part = await db.libraryReferencePage.create({ data: { referenceId: ref.id, key: "livre-1",
    translations: { create: { language: "fr", title: "Livre I", markdown: "Définitions", html: "Définitions" } } } });
  const draft = await db.libraryReference.create({ data: { ...book, status: "DRAFT", dedupeKey: prefix + "-draft", slug: prefix + "-draft" } });
  const options = { placement: "right", inset: 12, rows: 4, caption: "Une **forêt** de $n$ arbres · [Suite](#page-2) · [Web](https://example.org/a)", key: "forest01",
    credit: "Illustration de test", license: "CC BY", source: "https://example.org/a", reference: ref.id, page: part.id };
  const picture = "![Arbres](" + markdownImageSrcWithWidth(image, 38, true, options) + ")";
  const bodyMarkdown = [
    "Observons la [figure](#mw-figure-forest01).",
    picture + "\nUne forêt est un graphe sans cycle. Chacune de ses composantes connexes est un arbre. " +
      "Choisissons un arbre qui contient au moins deux sommets et suivons un chemin aussi long que possible. " +
      "Son dernier sommet est une feuille. En effet, si ce sommet avait un autre voisin, on pourrait soit prolonger " +
      "le chemin, soit revenir sur un sommet déjà visité. Dans ce dernier cas, on aurait dessiné un cycle. " +
      "Si on retire la feuille et son unique arête, la composante restante ne contient toujours aucun cycle. " +
      "Elle reste connexe car un chemin entre deux autres sommets ne passe jamais par la feuille. " +
      "Le nombre de sommets et le nombre d’arêtes diminuent donc chacun d’une unité. " +
      "Reprenons alors notre arbre et supprimons une feuille à la fois, jusqu’à obtenir un sommet isolé. " +
      "Combien de feuilles avons-nous retirées en tout ? Chaque sommet retiré emporte une arête, et le dernier sommet " +
      "n’en possède plus aucune. Cet argument ne dépend pas du choix de la feuille à chaque étape. " +
      "On retrouve ainsi une propriété fondamentale des arbres finis. Chaque arbre possède exactement une arête " +
      "de moins que de sommets. Pour une forêt, il suffit d’appliquer le même raisonnement à chacun des arbres " +
      "et d’additionner les résultats. On retranche une unité pour chaque composante connexe, même si celle-ci " +
      "se réduit à un sommet isolé. Imaginons par exemple deux arbres ayant respectivement trois et cinq sommets. " +
      "Le premier possède deux arêtes et le second quatre. Leur réunion disjointe possède donc six arêtes pour huit sommets.",
    "On peut donc raisonner par récurrence sur le nombre de sommets.",
    "$$|E|=|V|-k$$",
    "## Un autre exemple",
    "Avant\n![Exemple](" + image + '#mw-width-32 "Auteur | CC0 | https://example.org")\nAprès',
    "Dernier paragraphe."
  ].join("\n\n");
  const second = "La seconde page.\n\n![Aperçu](" + markdownImageSrcWithWidth(image, 38, false, {
    caption: "[Retour](#page-1)", hideCaption: true
  }) + ")";
  const fields = { title: "Arbres et forêts", domainCodes: ["algebra"], bodyMarkdown, summary: "Une promenade." };
  await db.explorationArticle.create({ data: {
    ...fields, slug: prefix, language: "fr", authorId: author.id, creationKey: prefix, revision: 1, publishedAt: new Date(),
    revisions: { create: { version: 1, snapshot: { ...emptyArticle, ...fields, additionalPages: [second] } } }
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
      await checkSavedLayout(context, fr ? "left" : "right");
      await checkSavedLayout(context, fr ? "right" : "left", false);
      console.log(name, "drag, save and preview beside headings, math and quotations OK");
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
      const caption = first.locator(".mw-figure-caption");
      await expect(caption.getByText("forêt", { exact: true })).toBeVisible();
      await expect(caption.getByRole("link", { name: "Suite" })).toHaveAttribute("href", /page=2#exploration-text/);
      await expect(caption.getByRole("link", { name: "Web" })).toHaveAttribute("target", "_blank");
      await expect(first.locator("img")).toHaveAttribute("data-view-image", "");
      await expect.poll(() => first.locator("img").evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
      assert.equal(await first.evaluate(el => getComputedStyle(el).float), fr ? "right" : "none");
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await fits();
      await page.screenshot({path: dir + "/" + name + "-reading.png"});
      const link = page.locator(".mw-figure-link");
      await expect(link).toHaveText("figure 1");
      // Wait for the client viewer to handle the anchor on slower devices.
      await page.waitForLoadState("networkidle");
      await link.click();
      const dialog = page.locator(".mw-image-viewer[open]");
      await expect(dialog.getByText("Éléments · Livre I")).toHaveAttribute("href", /part=livre-1/);
      await expect(dialog.getByRole("link", { name: "Source" })).toHaveAttribute("href", "https://example.org/a");
      await expect(dialog.locator(".katex")).toBeVisible();
      await expect(dialog.getByRole("link", { name: "Suite" })).toHaveAttribute("href", /page=2#exploration-text/);
      await expect(dialog.getByRole("link", { name: "Web" })).toHaveAttribute("target", "_blank");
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

      if (!fr) await page.setViewportSize({ width: 1360, height: 850 });
      await assertWrapping(first, "right", options.rows);
      await page.setViewportSize({ width, height: 850 });
      await caption.getByRole("link", { name: "Suite" }).click();
      await expect(page.locator(".essay-paper")).toContainText("La seconde page.");
      // Page links preserve the article's language. Let the language selector
      // complete its route refresh before opening the viewer.
      await page.waitForLoadState("networkidle");
      await expect(dialog).toHaveCount(0);
      await expect(page.locator(".essay-paper").getByRole("link", { name: "Retour", exact: true })).toHaveCount(0);
      const onlyOnZoom = page.locator('.essay-paper img[alt="Aperçu"]');
      await expect(onlyOnZoom).toHaveAttribute("data-view-image", "");
      await onlyOnZoom.click();
      await dialog.getByRole("link", { name: "Retour" }).click();
      await expect(first).toBeVisible();
      await expect(dialog).toHaveCount(0);
      await page.waitForLoadState("networkidle");
      await context.addCookies([{ name: "math-woods-language", value: locale, url: baseURL }]);
      await page.goto(path + "/edit");
      // CodeMirror only mounts widgets near the viewport on long pages.
      const editor = page.locator(".cm-content").filter({ has: page.locator('img[alt="Arbres"]') }).first();
      await editor.evaluate(el => el.scrollIntoView({ block: "end" }));
      const last = page.locator('.cm-md-image:has(img[alt="Exemple"])');
      await expect(last).toBeVisible();
      await last.locator("img").hover();
      await last.locator(".cm-md-image-border-toggle input").check();
      const markdown = page.locator("textarea[name=bodyMarkdown]").first();
      await expect(markdown).toHaveValue(/mw-width-32&mw-border "Auteur \| CC0 \| https:\/\/example.org"/);
      await last.locator("img").click();
      const form = page.locator(".mw-image-settings[open]");
      await expect(form).toBeVisible();
      await form.getByRole("button", { name: fr ? "Gauche" : "Left" }).click();
      await page.screenshot({path: dir + "/" + name + "-placement.png"});
      const input = form.getByLabel(fr ? "Légende" : "Caption", { exact: true });
      const sample = form.locator(".mw-figure-sample");
      const menu = form.locator(".markdown-link-menu");
      const add = menu.getByRole("button", { name: fr ? "Ajouter un lien" : "Add link", exact: true });
      const select = (a, b) => input.evaluate((field, [a, b]) => { field.focus(); field.setSelectionRange(a, b); }, [a, b]);
      await input.fill("Angle ABC et Euclide");
      await select(0, 5);
      await input.press("Control+i");
      await expect(sample.locator("em")).toHaveText("Angle");
      await input.press("Control+i");
      await input.press("Control+u");
      await expect(sample.locator("u")).toHaveText("Angle");
      await input.press("Control+u");
      await expect(input).toHaveValue("Angle ABC et Euclide");
      await select(6, 9);
      await form.getByRole("button", { name: "LaTeX" }).click();
      await expect(sample.locator(".katex")).toBeVisible();
      assert.equal(await input.evaluate(field => field.selectionStart), 7);
      await select(0, 5);
      await form.getByRole("button", { name: fr ? "Gras" : "Bold" }).click();
      await expect(sample.locator("strong")).toHaveText("Angle");
      assert.equal(await input.evaluate(field => field.selectionStart), 2);
      await select(19, 26);
      await form.getByRole("button", { name: fr ? "Lien interne" : "Internal link" }).click();
      await expect(menu.locator('[role="combobox"]')).toHaveValue("Euclide");
      await expect(menu.locator("option[value=reference]")).toHaveCount(0);
      await menu.locator('[role="option"][data-link-type="concept"]').first().click();
      await add.click();
      await expect(sample.getByRole("link", { name: "Euclide" })).toHaveAttribute("href", "/concepts/" + prefix);
      assert.ok(await input.evaluate(field => field.selectionStart === field.value.length));
      await select(2, 7);
      await input.press("Control+k");
      await menu.locator("select").first().selectOption("page");
      await menu.locator("select").last().selectOption("2");
      await add.click();
      await expect(sample.getByRole("link", { name: "Angle" })).toHaveAttribute("href", "#page-2");
      assert.equal(await input.evaluate(field => field.selectionStart), 18);
      const end = (await input.inputValue()).length;
      await select(end, end);
      await page.keyboard.insertText(" · Web");
      const n = (await input.inputValue()).length;
      await select(n - 3, n);
      await form.getByRole("button", { name: fr ? "Lien externe" : "External link" }).click();
      await menu.locator('input[type="url"]').fill("javascript:bad");
      await expect(add).toBeDisabled();
      await menu.locator('input[type="url"]').fill("https://example.org/(ABC)");
      await page.screenshot({path: dir + "/" + name + "-caption-link.png"});
      await add.click();
      await expect(sample.getByRole("link", { name: "Web" })).toHaveAttribute("href", "https://example.org/%28ABC%29");
      const rich = await input.inputValue();
      await fits();
      await page.screenshot({path: dir + "/" + name + "-caption.png"});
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
      assert.equal(info.figure.caption, rich);
      await expect(last.locator("figcaption a")).toHaveCount(3);
      await expect(last.locator("figcaption")).toContainText("Figure 2 ·");
      assert.ok(info.figure.key);
      assert.equal(info.width, 32);
      assert.equal(info.bordered, true);
      await last.locator(".cm-md-image-move").press("ArrowDown");
      await expect(markdown).not.toHaveValue(source);
      await page.keyboard.press("Control+z");
      await expect(markdown).toHaveValue(source);
      await last.scrollIntoViewIfNeeded();
      await page.screenshot({path: dir + "/" + name + "-editor.png"});
      await last.locator("img").hover();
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

      // Move the image itself within a single paragraph, without changing its text.
      await page.setViewportSize({ width: 1360, height: 850 });
      // At phone width the first figure can be outside CodeMirror's rendered
      // lines after editing the last one. Scroll the page back before locating it.
      await page.locator(".essay-composer .cm-content:visible").evaluate(el => el.scrollIntoView({ block: "start" }));
      const original = page.locator('.cm-md-image:has(img[alt="Arbres"])');
      const photo = original.locator("img");
      await photo.evaluate(el => el.scrollIntoView({ block: "center" }));
      await expect.poll(() => photo.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
      await expect(original.locator("figcaption")).toContainText("Figure 1 ·");
      await assertWrapping(original, "right", options.rows);
      const a = await photo.boundingBox();
      const x = a.x + a.width / 2, y = a.y + a.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - a.width, y + 56, { steps: 10 });
      await expect(page.locator(".mw-figure-drop")).toBeVisible();
      await page.mouse.up();
      await page.mouse.move(0, 0);
      await expect(original).toHaveAttribute("data-placement", "left");
      await expect(form).toHaveCount(0);
      const moved = await markdown.inputValue();
      const raw = moved.match(/!\[Arbres\]\((\S+?)\)/)[1];
      const result = markdownImageSizingFromSrc(raw).figure;
      assert.ok(result.inset > 0 && result.inset < 50 && result.rows > options.rows);
      assert.equal(result.key, options.key);
      assert.equal(result.credit, options.credit);
      assert.equal(result.caption, options.caption);
      assert.equal(moved.replace("![Arbres](" + raw + ")", picture), source);
      await assertWrapping(original, "left");
      await page.screenshot({path: dir + "/" + name + "-wrapped.png"});
      await page.keyboard.press("Control+z");
      await expect(markdown).toHaveValue(source);
      await original.locator(".cm-md-image-move").press("ArrowLeft");
      await expect(markdown).not.toHaveValue(source);
      await page.keyboard.press("Control+z");
      await expect(markdown).toHaveValue(source);
      assert.deepEqual(errors, []);
      console.log(name, "settings, attribution, movement, undo and private draft OK");
    } finally { await browser.close(); }
  }
} finally {
  await db.explorationArticle.deleteMany({ where: { author: { username: prefix } } });
  await db.libraryReference.deleteMany({ where: { slug: { in: [prefix, prefix + "-draft"] } } });
  await db.concept.deleteMany({ where: { slug: prefix } });
  await db.user.deleteMany({ where: { username: prefix } });
  await db.$disconnect();
}
