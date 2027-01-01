// Run against a disposable migrated PostgreSQL instance and a local Next server.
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
const expect = baseExpect.configure({ timeout: 25000 });
const prefix = "woods-" + randomUUID().slice(-9);
const ids = [];
const errors = [];

async function account(name, role = "USER", width = 1280) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await context.addCookies([{ name: "math-woods-language", value: "fr", url: baseURL }]);
  let user;
  if (name) {
    const token = randomUUID();
    user = await db.user.create({ data: {
      role, username: prefix + name, profileSlug: prefix + name, emailVerifiedAt: new Date(),
      sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
        tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex") } }
    } });
    ids.push(user.id);
    await context.addCookies([{ name: "math_woods_session", value: token, url: baseURL }]);
  }
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  page.setDefaultNavigationTimeout(100000);
  page.on("pageerror", error => errors.push(error.message.slice(0, 170)));
  return { page, user };
}

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow < 2, page.url() + " overflows by " + overflow);
}

async function editor(page, path) {
  await page.goto(path);
  await page.locator(".cm-editor").first().waitFor();
}

async function submit(page, action) {
  await page.locator('.essay-actions [value="' + action + '"]').click();
  await expect(page.locator(".essay-actions button:disabled")).toHaveCount(0, { timeout: 60000 });
  const error = page.locator(".essay-actions [role=alert]");
  if (await error.count()) throw Error(await error.innerText());
}

try {
  const { page: author, user } = await account("author", "OWNER");
  const collaborator = await account("writer", "MODERATOR");
  const invitee = await account("reader", "ADMIN");
  const { page: mod, user: admin } = await account("review", "ADMIN");
  const { page: guest, user: mobileUser } = await account("mobile", "MODERATOR", 375);
  const member = await account("member");
  const moderator = await account("moderator", "MODERATOR");
  const visitor = await account(null);
  const title = "Initiation à la théorie des nœuds";
  const concept = await db.concept.create({ data: {
    slug: prefix, title: "Entrelacs " + prefix,
    bodyMarkdown: "Une réunion de [nœuds](/concepts/" + prefix + "-two) dans $S^3$.\n\n## Preuve\n\nPartie à masquer.",
    bodyHtml: "<p>Définition</p>", status: "USABLE",
    language: "fr", createdById: user.id
  } });
  await db.concept.create({ data: {
    slug: prefix + "-two", title: "Nœud trivial", bodyMarkdown: "Un cercle dans l’espace.", bodyHtml: "<p>Un cercle dans l’espace.</p>",
    language: "fr", createdById: user.id
  } });
  const exercise = await db.problem.create({ data: {
    slug: prefix + "-exercise", title: "Combien de croisements ?", language: "fr",
    bodyMarkdown: "Dessiner un cercle avec $3$ croisements.", bodyHtml: "Exercice",
    authorId: user.id, status: "PUBLISHED", difficulty: 8, listed: true, isExercise: true
  } });
  const problem = await db.problem.create({ data: {
    slug: prefix, title: "Une projection de $\\mathbb{R}^2$", language: "fr", bodyMarkdown: "Considérer un [entrelacs](/concepts/" + prefix + ").", bodyHtml: "Test",
    authorId: user.id, status: "PUBLISHED", difficulty: 15, listed: true
  } });
  const translation = await db.problem.create({ data: {
    slug: prefix + "-en", title: "A projection", language: "en", bodyMarkdown: "Test", bodyHtml: "Test",
    authorId: user.id, status: "PUBLISHED", difficulty: 15, listed: true, translationGroupId: problem.translationGroupId,
    translatedFromProblemId: problem.id
  } });
  await db.problemAttempt.create({ data: {
    userId: user.id, problemId: translation.id, status: "SOLVED", solvedAt: new Date(), discussionUnlockAt: new Date()
  } });
  await editor(author, "/explorations/new");
  await author.locator('input[name=title]').fill(title);
  await author.locator('textarea[name=summary]').fill("Peut-on défaire un nœud sans couper la corde ?");
  const imagePicker = author.locator(".essay-image-field input[type=file]");
  await imagePicker.setInputFiles("public/art/playlists-forest-lodge.webp");
  const preview = author.locator(".essay-image-field img");
  await expect(preview).toHaveAttribute("src", /^blob:/);
  const selected = await preview.getAttribute("src");
  await imagePicker.setInputFiles({ name: "no.txt", mimeType: "text/plain", buffer: Buffer.from("invalid") });
  await expect(author.locator(".essay-image-field [role=alert]")).toBeVisible();
  await expect(preview).toHaveAttribute("src", selected);
  await author.locator(".cm-content").first().click();
  await author.keyboard.insertText("## Le diagramme\n\nConsidérons $x^2$ et un [entrelacs](https://mathwoods.org/concepts/" + prefix + ")." +
    "\n\n1. Essaie [ce dessin](https://mathwoods.org/problems/" + prefix + "-exercise).\n2. Compare les dessins." +
    "\n\n[Problème](/problems/" + prefix + ")\n\n## Les mouvements\n\nPour aller plus loin.");
  await author.locator("button.domain-picker-tile").filter({ hasText: /^Topologie$/ }).click();
  await author.locator(".essay-form summary").filter({ hasText: "Prérequis" }).click();
  await author.locator("textarea[name=prerequisites]").fill("Connaître les [entrelacs](/concepts/" + prefix + ") dans $S^3$.");
  await author.getByText("Collaborateurs", { exact: true }).click();
  const search = author.locator("input[name=editorSearch]");
  await search.fill(member.user.profileSlug);
  await expect(author.locator(".essay-suggestions [role=option]")).toHaveCount(0);
  await search.press("Escape");
  // Changing the form outside the picker must not grant editing access.
  // Override the submitted value itself. A render on blur can reset a controlled input.
  await author.locator("input[name=editors]").evaluate((input, slug) => {
    input.form.addEventListener("formdata", event => event.formData.set("editors", slug), { once: true });
  }, member.user.profileSlug);
  await author.locator("button[value=draft]").click();
  await expect(author.locator(".essay-actions [role=alert]")).toContainText("utilisateurs de confiance");
  for (const person of [collaborator, invitee]) {
    await search.fill("@" + person.user.profileSlug);
    await author.locator(".essay-suggestions [role=option]").filter({ hasText: person.user.profileSlug }).click();
  }
  await author.getByText("Concepts principaux", { exact: true }).click();
  await author.locator(".additional-concept-links-editor input[type=search]").fill(prefix);
  await author.locator(".additional-concept-links-results button").filter({ hasText: "Entrelacs" }).first().click();
  await author.locator(".essay-form > details > summary").filter({ hasText: "Références" }).click();
  await author.locator(".problem-citation-card textarea").first().fill("Un ouvrage sur les nœuds");
  await submit(author, "draft");
  await author.waitForURL(/\/edit\?/, { timeout: 70000 });
  const draft = await db.explorationArticle.findFirstOrThrow({ where: { authorId: user.id } });
  const path = "/explorations/" + draft.slug;
  assert.equal(draft.publishedAt, null);
  assert.equal(draft.thumbnail, null);
  const firstImage = draft.draftThumbnail;
  assert.match(firstImage, /^data:image\/webp;base64,/);
  assert.equal(draft.draft.thumbnail, firstImage);
  await collaborator.page.goto("/explorations?scope=mine");
  await expect(collaborator.page.locator(".essay-row img.essay-thumbnail")).toHaveAttribute("src", firstImage);
  assert.ok(draft.draft.bodyMarkdown.includes("diagramme"));
  assert.equal(draft.draft.citations.length, 1);
  assert.equal(draft.draft.topics.length, 1);
  for (const route of [path, path + "/history", path + "/edit", path + "/preview", "/explorations"]) {
    const res = await mod.goto(route);
    const html = await res.text();
    assert.ok(!html.includes(title) && !html.includes(firstImage), "draft leaked to moderator on " + route);
  }
  await editor(collaborator.page, path + "/edit");
  await expect(collaborator.page.locator(".essay-collaborators")).toHaveCount(0);
  await expect(collaborator.page.locator("[value=publish]")).toHaveCount(0);
  const summary = "Peut-on toujours défaire un nœud sans couper la corde ?";
  await collaborator.page.locator("textarea[name=summary]").fill(summary);
  await submit(collaborator.page, "preview");
  await expect(collaborator.page.locator(".essay-paper")).toContainText("Le diagramme");
  await expect(collaborator.page.locator(".essay-reader")).not.toContainText(summary);
  await expect(collaborator.page.locator(".essay-toolbar")).toHaveCount(0);
  await expect(collaborator.page.locator(".essay-rail .essay-pre")).toContainText("Connaître les");
  await expect(collaborator.page.locator(".essay-paper")).not.toContainText("Connaître les");
  await author.locator("button[value=publish]").click();
  await expect(author.locator(".essay-actions [role=alert]")).toContainText("changé");
  console.log("Private drafts, collaboration, preview and stale write protection OK");
  await editor(author, path + "/edit");
  await expect(author.locator("textarea[name=summary]")).toHaveValue(summary);
  await submit(author, "publish");
  await expect(author.locator(".essay-paper")).toContainText("Le diagramme");
  await expect(author.locator(".essay-reader")).not.toContainText(summary);
  await expect(author.locator(".essay-problem")).toContainText("Résolu");
  const published = await db.explorationArticle.findUniqueOrThrow({ where: { id: draft.id } });
  assert.equal(await db.explorationArticle.count({ where: { id: draft.id, contributors: { some: { id: invitee.user.id } } } }), 0);
  assert.equal(await db.explorationArticle.count({ where: { id: draft.id, contributors: { some: { id: collaborator.user.id } } } }), 1);
  assert.deepEqual(published.problemGroups.sort(), [problem.translationGroupId, exercise.translationGroupId].sort());
  assert.deepEqual(published.conceptGroups, [concept.translationGroupId]);
  assert.equal(published.thumbnail, firstImage);
  assert.equal(published.draftThumbnail, null);
  await expect(author.locator(".essay-rail .essay-pre .katex")).toBeVisible();
  await expect(author.locator(".essay-paper")).not.toContainText("Connaître les");
  const actions = author.locator(".essay-rail .problem-rail-actions");
  await expect(actions.getByRole("link", { name: "Modifier" })).toHaveAttribute("href", path + "/edit");
  await expect(actions.getByRole("link", { name: "Versions" })).toHaveAttribute("href", path + "/history");
  await expect(actions.getByRole("button", { name: /J’aime|Marquer.*relue/ })).toHaveCount(0);
  await author.getByRole("button", { name: "Non relu", exact: true }).click();
  await expect(author.locator(".content-status-panel .concept-review-requirement")).toBeVisible();
  await expect(author.locator(".content-status-panel form")).toHaveCount(0);
  await author.keyboard.press("Escape");
  await expect(author.locator(".content-status-panel")).toHaveCount(0);
  const paper = await author.locator(".essay-paper").boundingBox();
  assert.ok((await actions.boundingBox()).x >= paper.x + paper.width);
  await author.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await author.bringToFront();
  await actions.getByRole("button", { name: "Copier le lien" }).click();
  await expect(actions.getByText("Lien copié")).toBeVisible();
  assert.equal(await author.evaluate(() => navigator.clipboard.readText()), baseURL + path + "?viewLanguage=fr");
  const api = "/api/explorations/preview?type=problem&slug=" + prefix;
  const trusted = moderator.page;
  await trusted.goto("/library");
  await expect(trusted.locator(".library-root")).toBeVisible();
  for (const href of ["/library", "/explorations"]) {
    await expect(trusted.locator('header a[href="' + href + '"]').first()).toBeAttached();
  }
  await trusted.goto(path);
  await expect(trusted.locator(".essay-reader h1")).toHaveText(title);
  await expect(trusted.locator(".essay-moderation")).toHaveCount(0);
  await expect(trusted.locator(".essay-toolbar a[href$='/edit']")).toHaveAttribute("href", path + "/edit");
  await expect(trusted.locator(".essay-delete")).toHaveCount(0);
  assert.equal((await trusted.request.get(api + "&language=fr")).status(), 200);
  for (const { page } of [visitor, member]) {
    assert.equal((await page.request.get(api + "&language=fr")).status(), 404);
    for (const route of ["/explorations", "/explorations/new", path, path + "/history", path + "/preview", path + "/edit",
      "/profile/" + user.profileSlug, "/search?q=Initiation", "/concepts/" + prefix]) {
      const response = await page.goto(route);
      const html = await response.text();
      assert.ok(!html.includes(title) && !html.includes("toujours défaire") && !html.includes(firstImage), "content disclosed on " + route);
      await expect(page.locator('a[href^="/explorations"], .essay-shell')).toHaveCount(0);
    }
  }
  const sitemap = await visitor.page.request.get("/sitemap.xml");
  assert.equal(sitemap.status(), 200);
  assert.ok(!(await sitemap.text()).includes("/explorations"));
  console.log("Trusted navigation, library, pages, search, profiles, backlinks and sitemap OK");
  const translated = await author.request.get(api + "&language=en");
  assert.match(translated.headers()["cache-control"], /no-store/);
  assert.equal((await translated.json()).titleHtml, "A projection");
  await db.problem.update({ where: { id: exercise.id }, data: { listed: false } });
  assert.equal((await author.request.get(api + "-exercise&language=fr")).status(), 404);
  await db.problem.update({ where: { id: exercise.id }, data: { listed: true } });
  let requests = 0;
  author.on("request", r => { if (r.url().includes("/api/explorations/preview?")) requests++; });
  const word = author.locator(".essay-paper p a").filter({ hasText: "entrelacs" }).first();
  const popover = author.locator(".essay-concept-preview");
  await word.hover();
  await expect(popover).toHaveCount(0);
  assert.equal(requests, 0);
  await word.click();
  await expect(popover.locator(".katex").first()).toBeVisible();
  await expect(popover).not.toContainText("Partie à masquer");
  await expect(popover.locator(".essay-preview-open")).toHaveAttribute("href", new RegExp("/concepts/" + prefix));
  await author.screenshot({ path: "runtime/xa-concept.png" });
  await popover.getByText("nœuds", { exact: true }).click();
  await expect(popover).toHaveCount(1);
  await expect(popover).toContainText("Un cercle");
  await popover.getByRole("button", { name: "Retour" }).click();
  await expect(popover).toContainText("Une réunion");
  await author.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(word).toBeFocused();
  await word.click();
  await expect(popover).toContainText("Une réunion");
  await author.mouse.click(4, 420);
  await expect(popover).toHaveCount(0);
  assert.equal(requests, 2);
  console.log("Concept navigation, cache, access and language checks OK");
  await guest.goto(path);
  const review = guest.locator(".forest-page-title-strip .content-status-trigger");
  await expect(review).toHaveText("Non relu");
  await review.click();
  await expect(guest.locator(".content-status-panel button[type=submit]")).toBeVisible();
  await fits(guest);
  await guest.screenshot({ path: "runtime/xa-review-mobile.png" });
  await guest.keyboard.press("Escape");
  await expect(review).toBeFocused();
  await expect(guest.locator(".essay-problem")).toContainText("projection");
  await expect(guest.locator(".essay-reader")).not.toContainText(summary);
  await expect(guest.locator(".essay-problem")).not.toContainText("Résolu");
  await expect(guest.locator(".essay-paper .katex").first()).toBeVisible();
  await expect(guest.locator(".essay-paper .problem-citations-reading")).toContainText("ouvrage");
  const firstItem = guest.locator(".essay-paper ol > li").first();
  await firstItem.locator("a").first().click();
  // Read it at once: the bar also stops by itself after a delay.
  assert.equal(await guest.evaluate(() => document.documentElement.dataset.navigationPending), undefined, "a preview must not leave the loading bar running");
  const statement = guest.locator(".essay-statement");
  await expect(firstItem.locator(".essay-statement")).toContainText("Dessiner un cercle");
  await expect(statement.locator(".essay-preview-open")).toHaveText("Ouvrir l’exercice");
  await expect(statement.locator(".essay-preview-body .katex")).toBeVisible();
  await fits(guest);
  await guest.screenshot({ path: "runtime/xa-exercise.png" });
  await statement.getByRole("button", { name: "Fermer" }).click();
  await guest.locator(".essay-problem").click();
  await expect(statement).toContainText("Considérer");
  await expect(statement.locator(".essay-preview-open")).toHaveText("Ouvrir le problème");
  await statement.locator("a").first().click();
  const sheet = guest.locator(".essay-concept-preview:modal");
  await expect(sheet).toContainText("Une réunion");
  await fits(guest);
  await guest.screenshot({ path: "runtime/xa-sheet.png", animations: "disabled" });
  await sheet.getByRole("button", { name: "Fermer" }).click();
  await expect(statement).toBeVisible();
  await guest.keyboard.press("Escape");
  await expect(statement).toHaveCount(0);
  await expect(guest.locator(".essay-problem")).toBeFocused();
  assert.equal(await db.problemAttempt.count({ where: { userId: mobileUser.id } }), 0);
  console.log("Mobile sheet, inline list exercises and no problem attempts OK");
  const menu = guest.getByRole("button", { name: "Actions et prérequis" });
  const prerequisites = guest.locator(".essay-rail .essay-pre");
  await expect(prerequisites).toBeHidden();
  await expect(guest.locator(".essay-toolbar")).toBeHidden();
  await menu.click();
  await expect(guest.locator(".essay-toolbar")).toBeVisible();
  await expect(guest.locator(".essay-toolbar a[href$='/edit']")).toBeVisible();
  await expect(guest.locator(".essay-delete")).toHaveCount(0);
  await fits(guest);
  await guest.screenshot({ path: "runtime/xa-actions.png", fullPage: true });
  await expect(prerequisites).toBeVisible();
  await prerequisites.getByRole("link", { name: "entrelacs" }).click();
  await expect(sheet).toContainText("Une réunion");
  await sheet.getByRole("button", { name: "Fermer" }).click();
  await guest.locator(".essay-toolbar").getByRole("link", { name: "Proposer une correction" }).click();
  await expect(guest.locator("input[name=correction]")).toBeChecked();
  await expect(guest.locator(".essay-discussion")).toBeInViewport();
  await menu.click();
  await expect(guest.locator(".essay-toc summary")).toBeVisible();
  await guest.locator(".essay-toc summary").click();
  await guest.locator(".essay-toc a").last().click();
  await expect(guest.locator("#section-les-mouvements")).toHaveCount(1);
  await fits(guest);
  await guest.screenshot({ path: "runtime/xa-mobile.png", fullPage: true });
  await author.evaluate(() => window.scrollTo(0, 0));
  await author.screenshot({ path: "runtime/xa-read.png" });
  await guest.goto("/explorations");
  await expect(guest.locator(".essay-list")).toContainText(title);
  await expect(guest.locator(".forest-page-hero h1")).toHaveText("Explorations");
  await expect(guest.locator('.forest-page-hero a[href="/explorations/new"]')).toHaveAccessibleName("Écrire une exploration");
  await expect(guest.locator(".forest-page-hero-kicker, .essay-row .essay-eyebrow")).toHaveCount(0);
  await expect(guest.locator(".essay-row .concept-ledger-meta")).toContainText("Topologie");
  await fits(guest);
  await expect(guest.locator(".essay-row > p")).toHaveText(summary);
  await expect(guest.locator(".essay-list .concept-status-usable")).toHaveText("Non relu");
  await expect(guest.locator(".essay-list img.essay-thumbnail")).toHaveAttribute("src", firstImage);
  const mobileImage = await guest.locator(".essay-list img.essay-thumbnail").boundingBox();
  assert.ok(mobileImage.width > 90 && mobileImage.y + mobileImage.height <= (await guest.locator(".essay-row-actions").boundingBox()).y);
  await guest.screenshot({ path: "runtime/xa-catalogue.png" });
  await guest.locator(".essay-thumbnail-link").click();
  await expect(guest.locator(".essay-reader .forest-page-title-strip h1")).toHaveText(title);
  await expect(guest.locator('.forest-page-hero-kicker, .forest-page-hero-description a[href="/explorations"]')).toHaveCount(0);
  await expect(guest.locator(".forest-page-title-strip .translation-menu")).toBeVisible();
  console.log("Publication, math, references, problem cards, mobile layout OK");
  await mod.goto(path);
  await mod.getByRole("button", { name: "Non relu", exact: true }).click();
  const confirmReview = mod.getByRole("button", { name: "Marquer cette exploration comme relue" });
  await expect(confirmReview).toBeVisible();
  await mod.screenshot({ path: "runtime/xa-review.png" });
  await confirmReview.click();
  await expect(mod.locator(".forest-page-title-strip .concept-status-reviewed")).toHaveText("Relu");
  await expect(mod.locator(".content-status-panel")).toHaveCount(0);
  for (const name of ["J’aime", "À voir plus tard"]) {
    const button = mod.getByRole("button", { name: new RegExp(name) });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
  await mod.locator("button.essay-likes").click();
  await expect(mod.locator(".essay-likes-dialog a")).toHaveAttribute("href", "/profile/" + admin.profileSlug);
  await mod.keyboard.press("Escape");
  await mod.locator("textarea[name=comment]").fill("Préciser le sens de $x$.");
  await mod.locator("input[name=correction]").check();
  await mod.locator(".essay-discussion button[type=submit]").click();
  await expect(mod.locator(".essay-discussion article")).toContainText("Correction proposée");
  await mod.goto("/explorations?scope=saved");
  await expect(mod.locator(".essay-list")).toContainText(title);
  await expect(mod.locator("img.essay-thumbnail")).toHaveAttribute("src", firstImage);
  await expect(mod.locator(".essay-row > p")).toHaveText(summary);
  await expect(mod.locator(".essay-list .concept-status-reviewed")).toHaveText("Relu");
  const desktopImage = await mod.locator(".essay-list img.essay-thumbnail").boundingBox();
  assert.ok(desktopImage.width > 176 && desktopImage.y + desktopImage.height <= (await mod.locator(".essay-row-actions").boundingBox()).y);
  await mod.screenshot({ path: "runtime/xa-catalogue-wide.png" });
  await mod.setViewportSize({ width: 1024, height: 900 });
  await fits(mod);
  await mod.setViewportSize({ width: 1280, height: 900 });
  await editor(author, path + "/edit");
  await author.locator("[name=title]").fill("Confidentiel " + prefix);
  await imagePicker.setInputFiles("public/art/rye.jpg");
  await submit(author, "draft");
  await expect(author.locator(".essay-actions [role=status]")).toContainText("enregistré");
  const pending = await db.explorationArticle.findUniqueOrThrow({ where: { id: draft.id } });
  assert.equal(pending.thumbnail, firstImage);
  assert.ok(pending.draftThumbnail && pending.draftThumbnail !== firstImage);
  for (const route of [path, path + "/history", "/explorations", "/profile/" + user.profileSlug, "/search?q=Initiation"]) {
    const res = await guest.goto(route);
    const html = await res.text();
    assert.ok(!html.includes("Confidentiel") && !html.includes(pending.draftThumbnail), "pending edits leaked on " + route);
    if (route === "/explorations") {
      await expect(guest.locator("img.essay-thumbnail")).toHaveAttribute("src", firstImage);
    }
    await expect(guest.locator("body")).toContainText(title);
  }
  await guest.goto("/concepts/" + prefix);
  await review.click();
  await expect(guest.locator(".content-status-panel button[type=submit]")).toBeVisible();
  await guest.keyboard.press("Escape");
  await expect(guest.locator('a[href*="' + path + '"]').first()).toBeVisible();
  await guest.goto("/problems/" + prefix);
  await expect(guest.locator('a[href*="' + path + '"]')).toHaveCount(0);
  console.log("Review, likes, bookmarks, corrections, public links and spoiler protection OK");
  await author.locator("[name=title]").fill(title + " II");
  await submit(author, "publish");
  await expect(author.locator(".essay-reader h1")).toContainText(title + " II");
  await expect(author.locator(".forest-page-title-strip .concept-status-reviewed")).toHaveText("Relu");
  await guest.goto(path + "/history");
  await expect(guest.locator(".essay-review-history .concept-status-reviewed")).toHaveText("Relu");
  await expect(guest.locator(".essay-review-history a").first()).toHaveText("v1");
  await guest.goto(path + "/history?version=1");
  await expect(guest.locator(".essay-reader h1")).toHaveText(title);
  await expect(guest.locator(".essay-reader")).not.toContainText(summary);
  await expect(guest.locator(".essay-review-history a")).toHaveAttribute("href", "/profile/" + prefix + "review");
  await guest.getByRole("button", { name: "Prérequis" }).click();
  await expect(prerequisites).toBeVisible();
  await expect(guest.locator(".essay-paper")).not.toContainText("Connaître les");
  await editor(collaborator.page, "/explorations/new?translate=" + draft.slug);
  await expect(collaborator.page.locator(".essay-image-field img")).toHaveAttribute("src", pending.draftThumbnail);
  await collaborator.page.locator(".essay-image-field").getByRole("button", { name: "Retirer" }).click();
  await collaborator.page.locator("input[name=title]").fill("An introduction to knots");
  await submit(collaborator.page, "publish");
  await expect(collaborator.page.locator(".essay-reader h1")).toHaveText("An introduction to knots");
  await guest.goto("/explorations");
  await expect(guest.locator(".essay-row")).toHaveCount(1);
  await expect(guest.locator(".essay-list")).toContainText(title);
  await author.setViewportSize({ width: 375, height: 800 });
  await editor(author, path + "/edit");
  await fits(author);
  console.log("Republishing, retained review, history, translations and narrow editor OK");
  await author.locator(".essay-image-field").scrollIntoViewIfNeeded();
  await author.screenshot({ path: "runtime/xa-image-field.png" });
  await author.locator("input[name=title]").fill("Temporary changes");
  await author.locator(".essay-image-field").getByRole("button", { name: "Retirer" }).click();
  await submit(author, "draft");
  await author.locator(".essay-discard summary").click();
  await author.locator(".essay-discard button").click();
  await expect(author.locator(".essay-list")).toContainText(title + " II");
  const afterDiscard = await db.explorationArticle.findUniqueOrThrow({ where: { id: draft.id } });
  assert.equal(afterDiscard.draft, null);
  assert.equal(afterDiscard.revision, 2);
  assert.equal(afterDiscard.thumbnail, pending.draftThumbnail);
  assert.equal(afterDiscard.draftThumbnail, null);
  await mod.goto(path);
  const change = mod.locator(".concept-status-controls");
  await change.locator("summary").click();
  await expect(change.locator("option")).toHaveText("Non relu");
  const reason = "La preuve doit être précisée.";
  await change.locator("textarea").fill(reason);
  await mod.screenshot({ path: "runtime/xa-downgrade.png", fullPage: true });
  mod.once("dialog", dialog => dialog.accept());
  await change.locator("button[type=submit]").click();
  await expect(mod.locator(".content-status-trigger")).toHaveText("Non relu");
  await guest.goto(path + "/history");
  await expect(guest.locator(".essay-review-history")).toContainText(reason);
  await expect(guest.locator(".essay-review-history .concept-status-usable")).toHaveText("Non relu");
  await guest.goto(path + "/history?version=1");
  await expect(guest.locator(".essay-review-history")).not.toContainText(reason);
  await expect(guest.locator(".essay-review-history .concept-status-reviewed")).toHaveText("Relu");
  await mod.locator(".essay-moderation summary").click();
  await mod.getByRole("button", { name: "Masquer l’exploration" }).click();
  await expect(mod.locator(".essay-list")).toBeVisible();
  for (const route of [path, path + "/history", "/profile/" + user.profileSlug, "/search?q=Initiation"]) {
    const res = await guest.goto(route);
    assert.ok(!(await res.text()).includes(title + " II"), "hidden article on " + route);
  }
  await trusted.goto("/explorations?scope=hidden");
  await expect(trusted.locator(".essay-list")).not.toContainText(title + " II");
  await expect(trusted.getByRole("button", { name: "Rétablir" })).toHaveCount(0);
  await mod.goto("/explorations?scope=hidden");
  await mod.getByRole("button", { name: "Rétablir" }).click();
  await expect(mod.locator(".essay-list")).not.toContainText(title + " II");
  await guest.context().addCookies([{ name: "math-woods-language", value: "en", url: baseURL }]);
  await guest.goto("/explorations");
  await expect(guest.locator(".essay-list")).toContainText("An introduction to knots");
  await expect(guest.locator('.forest-page-hero a[href="/explorations/new"]')).toHaveAccessibleName("Write an exploration");
  await expect(guest.locator(".essay-row")).toHaveCount(1);
  await fits(guest);
  await expect(guest.locator(".essay-thumbnail")).toHaveCount(0);
  await guest.locator(".essay-row h2 a").click();
  await expect(review).toHaveText("Unreviewed");
  await review.click();
  await expect(guest.locator(".content-status-panel")).toContainText("Mark this exploration as reviewed");
  await guest.keyboard.press("Escape");
  await guest.getByRole("button", { name: "Actions and prerequisites" }).click();
  await expect(prerequisites.locator("strong")).toHaveText("Prerequisites");
  await expect(guest.getByRole("button", { name: "Copy link" })).toBeVisible();
  await fits(guest);
  console.log("Discard, moderation, restore and English navigation OK");

  // A non-invited trusted reader edits the published text independently of the private draft.
  const frPath = path + "?viewLanguage=fr";
  const translatedArticle = await db.explorationArticle.findFirstOrThrow({ where: { originalId: draft.id } });
  await editor(author, path + "/edit");
  const confidential = "Privé " + prefix;
  await author.locator("[name=title]").fill(confidential);
  await author.locator(".essay-image-field").getByRole("button", { name: "Retirer" }).click();
  await submit(author, "draft");
  await expect(author.locator(".essay-actions [role=status]")).toContainText("enregistré");
  await mod.goto(frPath);
  await expect(mod.locator(".essay-delete button")).toBeVisible();
  await trusted.goto(frPath);
  await trusted.getByRole("link", { name: "Modifier", exact: true }).click();
  assert.ok(!(await (await trusted.request.get(path + "/edit")).text()).includes(confidential));
  await expect(trusted.locator("input[name=title]")).toHaveValue(title + " II");
  await expect(trusted.locator(".essay-image-field img")).toHaveAttribute("src", pending.draftThumbnail);
  await expect(trusted.locator(".essay-collaborators, .essay-discard, .essay-actions [value=draft], .essay-actions [value=preview]")).toHaveCount(0);
  assert.ok(!(await (await trusted.request.get(path + "/preview")).text()).includes(confidential));
  await trusted.locator("textarea[name=summary]").fill("Résumé revu par un autre utilisateur.");
  await submit(trusted, "publish");
  await expect(trusted.locator(".essay-reader h1")).toHaveText(title + " II");
  await expect(trusted.locator(".essay-delete")).toHaveCount(0);
  const updated = await db.explorationArticle.findUniqueOrThrow({ where: { id: draft.id }, include: { contributors: true, editors: true } });
  assert.equal(updated.authorId, user.id);
  assert.equal(updated.summary, "Résumé revu par un autre utilisateur.");
  assert.equal(updated.revision, 3);
  assert.equal(updated.thumbnail, pending.draftThumbnail);
  assert.equal(updated.draft.title, confidential);
  assert.equal(updated.draftThumbnail, null);
  assert.ok(updated.contributors.some(p => p.id === moderator.user.id));
  assert.ok(updated.editors.some(p => p.id === collaborator.user.id));
  assert.ok(!updated.editors.some(p => p.id === moderator.user.id));
  assert.equal(await db.notification.count({ where: { userId: user.id, actorId: moderator.user.id,
    aggregationKey: "article:" + draft.id + ":edit" } }), 1);
  await author.locator("button[value=publish]").click();
  await expect(author.locator(".essay-actions [role=alert]")).toContainText("changé ailleurs");
  await editor(author, path + "/edit");
  await expect(author.locator("input[name=title]")).toHaveValue(confidential);
  await expect(author.getByText("Consulter la dernière version")).toBeVisible();
  await author.locator("button[value=publish]").click();
  await expect(author.locator(".essay-actions [role=alert]")).toContainText("Vérifiez la version publiée");
  await author.locator("[name=overwrite]").check();
  await author.locator("input[name=title]").fill(title + " III");
  await submit(author, "publish");
  await expect(author.locator(".essay-reader h1")).toHaveText(title + " III");
  console.log("Independent publication, private draft, credit, notification and overwrite protection OK");

  // The stale admin form cannot delete a newer revision.
  mod.once("dialog", dialog => dialog.accept());
  await mod.locator(".essay-delete button").click();
  await expect(mod.locator(".essay-delete [role=alert]")).toContainText("Actualisez");
  await mod.goto(frPath);
  // A button rendered before a role change never grants permission by itself.
  await db.user.update({ where: { id: admin.id }, data: { role: "MODERATOR" } });
  mod.once("dialog", dialog => dialog.accept());
  await mod.locator(".essay-delete button").click();
  await expect(mod.locator(".essay-delete [role=alert]")).toContainText("Actualisez");
  assert.equal(await db.explorationArticle.count({ where: { id: draft.id } }), 1);
  await db.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
  await mod.goto(frPath);
  mod.once("dialog", dialog => dialog.dismiss());
  await mod.locator(".essay-delete button").click();
  await expect(mod.locator(".essay-reader h1")).toHaveText(title + " III");
  mod.once("dialog", dialog => dialog.accept());
  await mod.locator(".essay-delete button").click();
  await expect(mod.locator(".essay-list")).toBeVisible();
  assert.equal(await db.explorationArticle.count({ where: { id: draft.id } }), 0);
  assert.equal(await db.explorationArticleRevision.count({ where: { articleId: draft.id } }), 0);
  assert.equal(await db.explorationComment.count({ where: { articleId: draft.id } }), 0);
  assert.equal(await db.notification.count({ where: { aggregationKey: { startsWith: "article:" + draft.id + ":" } } }), 0);
  const remaining = await db.explorationArticle.findUniqueOrThrow({ where: { id: translatedArticle.id } });
  assert.equal(remaining.originalId, null);
  assert.equal(remaining.authorId, collaborator.user.id);
  const translationAuthor = collaborator.page;
  await translationAuthor.setViewportSize({ width: 375, height: 850 });
  await translationAuthor.context().addCookies([{ name: "math-woods-language", value: "en", url: baseURL }]);
  await translationAuthor.goto("/explorations/" + remaining.slug + "?viewLanguage=en");
  await translationAuthor.getByRole("button", { name: "Actions and prerequisites" }).click();
  await fits(translationAuthor);
  translationAuthor.once("dialog", dialog => dialog.accept());
  await translationAuthor.getByRole("button", { name: "Delete exploration" }).click();
  await expect(translationAuthor.locator(".essay-list")).toBeVisible();
  assert.equal(await db.explorationArticle.count({ where: { id: translatedArticle.id } }), 0);
  console.log("Admin and author deletion, cancellation, stale version, cleanup and translation survival OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  const where = { authorId: { in: ids } };
  await db.explorationArticle.deleteMany({ where: { ...where, originalId: { not: null } } });
  await db.explorationArticle.deleteMany({ where });
  await db.problem.deleteMany({ where: { slug: prefix + "-en" } });
  await db.problem.deleteMany({ where: { slug: { in: [prefix, prefix + "-exercise"] } } });
  await db.concept.deleteMany({ where: { slug: { in: [prefix, prefix + "-two"] } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
