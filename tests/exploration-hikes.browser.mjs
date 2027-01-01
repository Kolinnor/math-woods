// The hikes. Run against a disposable migrated PostgreSQL instance and a local Next server.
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
  const { page: author, user } = await account("author", "ADMIN");
  const { page: guest, user: trusted } = await account("mobile", "MODERATOR", 375);
  const { page: other } = await account("reader", "ADMIN", 1440);
  await db.problem.create({ data: {
    slug: prefix, title: "Une projection de $\\mathbb{R}^2$", language: "fr", bodyMarkdown: "Test $y$", bodyHtml: "Test",
    authorId: user.id, status: "PUBLISHED", difficulty: 15, listed: true
  } });
  await db.concept.create({ data: { slug: prefix, title: "Entrelacs " + prefix, bodyMarkdown: "Une réunion de nœuds.", bodyHtml: "<p>Une réunion de nœuds.</p>",
    status: "USABLE", language: "fr", createdById: user.id } });

  // A trusted user can write an article, but cannot create or convert it into a hike.
  await editor(guest, "/explorations/new");
  const deniedHike = async intent => {
    await expect(guest.locator(".essay-format, .hike-steps")).toHaveCount(0);
    await guest.locator(".essay-form").evaluate(form => {
      form.addEventListener("formdata", ({ formData }) => {
        for (const [key, value] of Object.entries({
          format: "hike", stepId: "first", stepTitle: "Start", stepBody: "Walk",
          stepParent: "", stepJoins: "", "stepDifficulty-first": "EASY", domains: "other"
        })) formData.set(key, value);
      }, { once: true });
    });
    await guest.locator('.essay-actions [value="' + intent + '"]').click();
    await expect(guest.locator(".essay-actions [role=alert]")).toContainText("Seuls les administrateurs");
  };
  await guest.locator("input[name=title]").fill("Article");
  await guest.locator("textarea[name=summary]").fill("Summary");
  await deniedHike("draft");
  assert.equal(await db.explorationArticle.count({ where: { authorId: trusted.id } }), 0);
  await submit(guest, "draft");
  const plainDraft = await db.explorationArticle.findFirstOrThrow({ where: { authorId: trusted.id } });
  await deniedHike("preview");
  await deniedHike("publish");
  assert.equal((await db.explorationArticle.findUniqueOrThrow({ where: { id: plainDraft.id } })).version, plainDraft.version);
  await db.explorationArticle.delete({ where: { id: plainDraft.id } });

  // An article becomes a hike and back, with its text.
  await editor(author, "/explorations/new");
  await author.locator(".cm-content").first().click();
  await author.keyboard.insertText("## Un\n\nPremier.\n\n## Deux\n\nSecond.");
  const form = name => author.locator(".essay-format label", { hasText: name });
  await form("Randonnée").click();
  await expect(author.locator("input[name=stepTitle]")).toHaveCount(2);
  await expect(author.locator(".essay-pagination:visible")).toHaveCount(0);
  await expect(author.locator("input[name=stepTitle]").nth(1)).toHaveValue("Deux");
  await author.screenshot({ path: "runtime/xh-format.png", fullPage: true });
  await form("Article").click();
  await expect(author.locator(".essay-composer .cm-content").first()).toContainText("Premier.");
  await form("Randonnée").click();
  await submit(author, "draft");
  const switched = await db.explorationArticle.findFirstOrThrow({ where: { authorId: user.id } });
  assert.deepEqual(switched.draft.steps.map(s => [s.title, s.bodyMarkdown]), [["Un", "Premier."], ["Deux", "Second."]]);
  await expect(author.locator("input[name=format][value=hike]")).toBeChecked();
  await author.locator(".essay-format label", { hasText: "Article" }).click();
  await expect(author.locator(".essay-pagination:visible")).toHaveCount(2);
  await author.getByLabel("Page à modifier").selectOption("1");
  await submit(author, "draft");
  const back = await db.explorationArticle.findUniqueOrThrow({ where: { id: switched.id } });
  // Forms send CRLF line breaks.
  const plain = text => text.replaceAll("\r\n", "\n");
  assert.deepEqual([plain(back.draft.bodyMarkdown), back.draft.additionalPages.map(plain), back.draft.steps], ["## Un\n\nPremier.", ["## Deux\n\nSecond."], []]);
  await db.explorationArticle.delete({ where: { id: switched.id } });
  console.log("Switching between an article and a hike OK");

  await editor(author, "/explorations/new");
  await form("Randonnée").click();
  await author.locator("input[name=title]").fill("Initiation à la théorie des nœuds");
  await author.locator("textarea[name=summary]").fill("Peut-on défaire un nœud sans couper la corde ?");
  await author.locator(".hike-steps .cm-content").first().click();
  await author.keyboard.insertText("Considérons $x^2$.\n\n[Exercice](/problems/" + prefix + ")");
  await author.locator(".hike-steps .essay-map-insert > button:visible").click();
  await author.locator(".hike-steps dialog[open]").getByRole("button", { name: "Insérer" }).click();
  await author.getByLabel("Titre de l’étape 1", { exact: true }).fill("Le diagramme");
  await author.getByRole("button", { name: "Ajouter une suite à l’étape 1" }).click();
  await author.getByLabel("Titre de l’étape 2", { exact: true }).fill("Les mouvements");
  await author.locator(".hike-steps .cm-content").nth(1).click();
  await author.keyboard.insertText("Pour aller plus loin.");
  const outline = author.locator(".hike-outline > ol > li");
  await outline.nth(0).getByText("Difficile", { exact: true }).click();
  await outline.nth(1).getByText("Facile", { exact: true }).click();
  await author.getByRole("button", { name: "Ajouter une suite à l’étape 1" }).click();
  await author.getByLabel("Titre de l’étape 3", { exact: true }).fill("Fausse piste");
  await author.locator(".hike-steps .cm-content").nth(2).click();
  await author.keyboard.insertText("Rien par ici.");
  // Moving a step must carry its text and difficulty along.
  await author.getByRole("button", { name: "Monter l’étape 3" }).click();
  await expect(author.locator("input[name=stepTitle]").nth(1)).toHaveValue("Fausse piste");
  await author.getByRole("button", { name: "Descendre l’étape 2" }).click();
  // A step can be attached elsewhere and back.
  const after = author.locator(".hike-step-links select");
  await after.nth(1).selectOption({ label: "2. Les mouvements" });
  await expect(outline.nth(1).locator("select")).toHaveCount(0);
  await after.nth(1).selectOption({ label: "1. Le diagramme" });
  // Paths are joined on the tree itself, with the button or by dragging.
  const graph = author.locator(".hike-sheet li"), joins = author.locator("input[name=stepJoins]"), tools = author.locator(".hike-tools");
  await graph.nth(1).locator("button").click();
  await tools.getByRole("button", { name: "Relier à une étape" }).click();
  await expect(graph.nth(0).locator("button")).toBeDisabled();
  await graph.nth(2).locator("button").click();
  await expect(joins.nth(2)).not.toHaveValue("");
  await expect(author.locator(".hike-sheet .hike-path")).toHaveCount(3);
  await tools.getByRole("button", { name: "Supprimer le chemin depuis l’étape 2" }).click();
  await expect(joins.nth(2)).toHaveValue("");
  await graph.nth(1).locator(".hike-handle").scrollIntoViewIfNeeded();
  const start = await graph.nth(1).locator(".hike-handle").boundingBox(), end = await graph.nth(2).locator(".hike-point").boundingBox();
  await author.mouse.move(start.x + 10, start.y + 10);
  await author.mouse.down();
  await author.mouse.move(end.x + 15, end.y + 15, { steps: 5 });
  await author.mouse.up();
  await expect(joins.nth(2)).not.toHaveValue("");
  await tools.getByRole("button", { name: "Supprimer le chemin depuis l’étape 2" }).click();
  await expect(author.locator(".hike-sheet .hike-path")).toHaveCount(2);
  await author.locator("button.domain-picker-tile").filter({ hasText: /^Topologie$/ }).click();
  await author.locator(".essay-form summary").filter({ hasText: "Prérequis" }).click();
  await author.locator("textarea[name=prerequisites]").fill("Connaître les [entrelacs](/concepts/" + prefix + ") dans $S^3$.");
  await submit(author, "draft");
  await submit(author, "preview");
  await expect(author.locator(".hike-lead")).toContainText("couper la corde");
  const draft = await db.explorationArticle.findFirstOrThrow({ where: { authorId: user.id } });
  assert.deepEqual(draft.draft.steps.map(s => [s.title, s.difficulty]), [["Le diagramme", "HARD"], ["Les mouvements", "EASY"], ["Fausse piste", "MEDIUM"]]);
  await editor(author, "/explorations/" + draft.slug + "/edit");
  await submit(author, "publish");
  const path = "/explorations/" + draft.slug;
  await editor(guest, path + "/edit");
  await expect(guest.locator(".hike-steps .cm-content").first()).toBeVisible();
  await guest.goto(path);
  await expect(guest.locator('a[href*="/explorations/new?translate="]')).toHaveCount(0);
  const reader = guest.locator(".hike"), points = guest.locator(".hike-canvas li button"), saved = guest.locator(".hike-status [role=status]");
  const title2 = guest.locator(".hike-step h2");
  // The first page has the summary and the prerequisites.
  await expect(title2).toHaveText("Avant de partir");
  await expect(guest.locator(".hike-lead")).toContainText("sans couper la corde");
  await expect(guest.locator(".hike-prerequisites .katex")).toBeVisible();
  await expect(guest.locator(".essay-toc, .essay-toc-mobile, .essay-rail .essay-pre")).toHaveCount(0);
  await expect(guest.locator(".hike-status")).toContainText("0 étape sur 3");
  await expect(points).toHaveCount(4);
  await fits(guest);
  await guest.screenshot({ path: "runtime/xh-start-mobile.png", fullPage: true });
  await guest.locator(".hike-ways button", { hasText: "Le diagramme" }).click();
  await expect(title2).toHaveText("Le diagramme");
  await expect(guest.locator(".hike-prerequisites")).toHaveCount(0);
  await expect(guest.locator("svg.hike-land")).toBeVisible();
  await expect(guest.locator("svg.hike-marker")).toBeVisible();
  await expect(guest.locator(".hike-path.is-done")).toHaveCount(1);
  await expect(points.nth(2)).toBeDisabled();
  await guest.locator(".hike-ways button", { hasText: "Fausse piste" }).click();
  await expect(guest.locator(".hike-end")).toContainText("demi-tour");
  await expect(saved).toHaveText("Progression enregistrée");
  await guest.goto("/explorations");
  await expect(guest.locator(".hike-resume")).toContainText("1/3");
  await guest.goto(path);
  await expect(title2).toHaveText("Fausse piste");
  await expect(saved).toContainText("Reprise");
  await reader.getByRole("button", { name: "Revenir au dernier croisement : Le diagramme" }).click();
  await expect(title2).toHaveText("Le diagramme");
  await expect(points).toHaveCount(4);
  await expect(points.nth(3)).toContainText("fin d’un chemin");
  await expect(guest.locator(".hike-canvas .lucide-check")).toHaveCount(3);
  await points.nth(2).click();
  await expect(title2).toHaveText("Les mouvements");
  await reader.getByRole("button", { name: "Terminer l’aventure ici" }).click();
  await expect(guest.locator(".hike-end")).toContainText("toutes les étapes");
  await expect(saved).toHaveText("Progression enregistrée");
  await guest.goto("/explorations");
  await expect(guest.locator(".hike-resume")).toContainText("terminée");
  await guest.goto(path);
  // The next adventure leaves from the start, and the checks stay.
  await expect(title2).toHaveText("Avant de partir");
  await expect(saved).toContainText("Nouvelle aventure");
  await expect(points).toHaveCount(4);
  await guest.getByRole("button", { name: "Voir tout l’arbre" }).click();
  await expect(guest.locator(".hike-sheet .lucide-check")).toHaveCount(4);
  await fits(guest);
  await guest.getByRole("button", { name: "Revenir au paysage" }).click();
  await expect(guest.locator(".hike-canvas .lucide-check")).toHaveCount(4);
  await reader.getByRole("button", { name: "Recommencer l’aventure" }).click();
  await reader.getByRole("button", { name: "Oui, recommencer" }).click();
  await expect(points.nth(1)).toBeDisabled();
  await expect.poll(() => db.explorationProgress.count({ where: { articleId: draft.id } })).toBe(0);
  console.log("Hike progress: crossroads, turning back, resume, end of the adventure and restart OK");

  // Actions, previews and a discussion for each step on the side.
  await other.goto(path);
  const step = other.locator(".hike-step h2"), talk = other.locator(".essay-discussion"), rail = other.locator(".essay-rail");
  await other.locator(".hike-prerequisites a").click();
  await expect(other.locator(".essay-concept-preview")).toContainText("Une réunion");
  await other.keyboard.press("Escape");
  await expect(rail.locator('a[href$="/history"]')).toBeVisible();
  await other.screenshot({ path: "runtime/xh-start.png", fullPage: true });
  await other.locator(".hike-ways button").first().click();
  await expect(step).toHaveText("Le diagramme");
  await expect(other.locator("#carte-propositions > summary")).toHaveText("Carte des propositions");
  await other.locator(".essay-problem").click();
  await expect(other.locator(".essay-statement")).toContainText("Test");
  await other.locator("textarea[name=comment]").fill("Remarque sur le diagramme.");
  await talk.locator("button[type=submit]").first().click();
  await expect(talk.locator("article:visible")).toContainText("Étape 1 · Le diagramme");
  await other.screenshot({ path: "runtime/xh-step.png", fullPage: true });
  await other.locator(".hike-ways button", { hasText: "Fausse piste" }).click();
  await expect(step).toHaveText("Fausse piste");
  await expect(talk.locator("article:visible")).toHaveCount(0);
  await expect(talk).toContainText("Aucun commentaire sur cette étape");
  await talk.getByRole("button", { name: "Toute la randonnée (1)" }).click();
  await expect(talk.locator("article:visible")).toContainText("Remarque sur le diagramme");
  const comment = await db.explorationComment.findFirstOrThrow({ where: { articleId: draft.id } });
  assert.equal(comment.stepId, draft.draft.steps[0].id);
  await author.goto(path + "#comment-" + comment.id);
  await expect(author.locator("#comment-" + comment.id)).toBeInViewport();
  await author.goto(path + "/history?version=1");
  await expect(author.locator(".hike-lead")).toBeVisible();
  console.log("Side actions, previews, step discussions and history OK");
  // A hundred steps, whose paths part and meet again every four steps.
  const steps = Array.from({ length: 100 }, (_, i) => {
    const block = Math.floor(i / 4) * 4, part = i % 4, id = n => "s" + n;
    return { id: id(i), parentId: i === 0 ? null : id(part === 0 ? i - 1 : part === 3 ? block + 1 : block), joins: part === 3 ? [id(block + 2)] : [],
      title: "Halte " + (i + 1), bodyMarkdown: "Texte " + (i + 1) + ". " + ("Le nœud $x_{" + i + "}$ se dénoue. ").repeat(40), difficulty: ["EASY", "HARD", "MEDIUM", "MEDIUM"][part] };
  });
  const snapshot = { title: "Longue marche", summary: "Cent étapes.", prerequisites: "", domainCodes: ["TOPOLOGY"], topics: [], citations: [], steps,
    bodyMarkdown: steps.map(step => "## " + step.title + "\n\n" + step.bodyMarkdown).join("\n\n") };
  const long = await db.explorationArticle.create({ data: { slug: prefix + "-long", creationKey: prefix + "-long", language: "fr", authorId: user.id, title: snapshot.title,
    summary: snapshot.summary, bodyMarkdown: snapshot.bodyMarkdown, domainCodes: snapshot.domainCodes, publishedAt: new Date(), revision: 1, revisions: { create: { version: 1, snapshot } } } });
  await author.setViewportSize({ width: 1440, height: 950 });
  let time = Date.now();
  await author.goto("/explorations/" + long.slug);
  const near = author.locator(".hike-canvas li"), heading = author.locator(".hike-step h2"), painted = author.locator(".hike-land");
  await expect(near).toHaveCount(101);
  const tall = page => page.locator(".hike-scroll").evaluate(box => box.scrollHeight - box.clientHeight);
  assert.equal(await tall(author), 0);
  await expect(painted).toBeVisible();
  console.log("  first landscape after", Date.now() - time, "ms");
  await author.locator(".hike-ways button", { hasText: "Halte 1" }).click();
  await author.locator(".hike-ways button", { hasText: "Halte 3" }).click();
  await author.locator(".hike-ways button", { hasText: "Halte 4" }).click();
  await expect(heading).toHaveText("Halte 4");
  // The whole hike is there, and slides sideways.
  const scroll = author.locator(".hike-scroll"), left = () => scroll.evaluate(box => box.scrollLeft), last = near.filter({ hasText: "Halte 100" });
  await expect(near.filter({ hasText: /Halte 4(?!\d)/ })).toBeInViewport();
  await expect(last).not.toBeInViewport();
  const begin = await left(), frame = await scroll.boundingBox();
  await author.mouse.move(frame.x + 700, frame.y + 30);
  await author.mouse.down();
  await author.mouse.move(frame.x + 300, frame.y + 30, { steps: 5 });
  await author.mouse.up();
  assert.ok(Math.abs(await left() - begin - 400) < 3, "the mouse pulls the landscape");
  await author.getByRole("button", { name: "Voir plus à droite" }).click();
  await expect.poll(left).toBeGreaterThan(begin + 900);
  await author.getByRole("button", { name: "Revenir au randonneur" }).click();
  await expect(near.filter({ hasText: /Halte 4(?!\d)/ })).toBeInViewport();
  await expect(heading).toHaveText("Halte 4");
  await scroll.evaluate(box => { box.scrollLeft = box.scrollWidth; });
  await expect(last).toBeInViewport();
  await expect(painted).toBeVisible();
  await author.locator(".hike-map").screenshot({ path: "runtime/xa-long-end.png" });
  await author.getByRole("button", { name: "Revenir au randonneur" }).click();
  await expect(near.filter({ hasText: /Halte 4(?!\d)/ })).toBeInViewport();
  await expect(painted).toBeVisible();
  await author.locator(".hike-map").screenshot({ path: "runtime/xa-long.png" });
  await author.getByRole("button", { name: "Étape précédente" }).click();
  await expect(heading).toHaveText("Halte 3");
  await author.getByRole("button", { name: "Voir tout l’arbre" }).click();
  await expect(author.locator(".hike-sheet li")).toHaveCount(101);
  await author.locator(".hike-map").screenshot({ path: "runtime/xa-long-tree.png" });
  await author.locator(".hike-sheet button:not(:disabled)", { hasText: "Halte 2" }).click();
  await expect(heading).toHaveText("Halte 2");
  time = Date.now();
  // Many steps side by side: everything fits in the height, and the titles stay apart.
  for (const count of [5, 6, 12, 15]) {
    const fan = Array.from({ length: count + 1 }, (_, i) => ({ id: "f" + i, parentId: i ? "f0" : null, joins: [], title: i ? "Une étape au titre assez long, numéro " + i : "Départ", bodyMarkdown: "Texte.",
      difficulty: count >= 12 ? ["EASY", "MEDIUM", "HARD"][i % 3] : "MEDIUM" }));
    const made = await db.explorationArticle.create({ data: { slug: prefix + "-fan" + count, creationKey: prefix + "-fan" + count, language: "fr", authorId: user.id, title: "Éventail " + count, summary: "Éventail.", bodyMarkdown: "Texte.",
      domainCodes: snapshot.domainCodes, publishedAt: new Date(), revision: 1, revisions: { create: { version: 1, snapshot: { ...snapshot, title: "Éventail " + count, steps: fan } } } } });
    await author.goto("/explorations/" + made.slug);
    await expect(near).toHaveCount(count + 2);
    await expect(painted).toBeVisible();
    assert.equal(await tall(author), 0, count + " steps side by side fit");
    const boxes = await author.locator(".hike-canvas li button").evaluateAll(list => list.map(item => item.getBoundingClientRect()).map(({ x, y, height }) => ({ x, y, height })).sort((a, b) => a.x - b.x || a.y - b.y));
    assert.ok(boxes.every((one, i) => !i || Math.abs(boxes[i - 1].x - one.x) > 1 || boxes[i - 1].y + boxes[i - 1].height <= one.y + 1), count + " steps side by side do not overlap");
    // Each step stands at the end of its path, in one column.
    const dots = await author.locator(".hike-canvas .hike-point").evaluateAll(list => list.map(item => { const { x, width } = item.getBoundingClientRect(), sheet = item.closest(".hike-canvas").getBoundingClientRect(); return [x + width / 2 - sheet.x, sheet.width]; }));
    const [first, sheet] = dots[0], last2 = dots.at(-1)[0];
    assert.ok(Math.abs(first + last2 - sheet) < 2 && Math.abs(dots[1][0] - (first + last2) / 2) < 2, count + " steps: the points are on the paths");
    await author.waitForTimeout(500);
    await author.locator(".hike-map").screenshot({ path: "runtime/xa-fan" + count + ".png" });
    await db.explorationArticle.delete({ where: { id: made.id } });
  }
  time = Date.now();
  await editor(author, "/explorations/" + long.slug + "/edit");
  console.log("  editor of 100 steps after", Date.now() - time, "ms");
  await expect(author.locator(".cm-editor")).toHaveCount(1);
  await author.locator(".hike-sheet li").nth(6).locator("button").click();
  await author.locator(".hike-outline .hike-map").screenshot({ path: "runtime/xa-long-editor.png" });
  await author.locator(".hike-tools").getByRole("button", { name: "Relier à une étape" }).click();
  await author.locator(".hike-sheet li").nth(9).locator("button").click();
  await submit(author, "draft");
  const { draft: kept } = await db.explorationArticle.findUniqueOrThrow({ where: { id: long.id } });
  // Saving may sort the steps along the paths.
  const byId = list => Object.fromEntries(list.map(step => [step.id, step]));
  assert.equal(kept.steps.length, 100);
  assert.deepEqual(byId(kept.steps), byId(steps.map((step, i) => i === 9 ? { ...step, joins: ["s6"] } : step).map(step => ({ ...step, bodyMarkdown: step.bodyMarkdown.trim() }))));
  console.log("Joined paths and a hike of 100 steps OK");

  // The list tells an article from a hike, with their length and prerequisites.
  const pages = { ...snapshot, title: "Article en deux pages", bodyMarkdown: "Un.", additionalPages: ["Deux."], steps: [], prerequisites: "Savoir que $1+1=2$." };
  await db.explorationArticle.create({ data: { slug: prefix + "-pages", creationKey: prefix + "-pages", language: "fr", authorId: user.id, title: pages.title,
    summary: pages.summary, bodyMarkdown: pages.bodyMarkdown, prerequisites: pages.prerequisites, publishedAt: new Date(), revision: 1, revisions: { create: { version: 1, snapshot: pages } } } });
  await other.goto("/explorations");
  const facts = title => other.locator(".essay-row", { hasText: title });
  await expect(facts("Article en deux pages")).toHaveAttribute("data-form", "article");
  await expect(facts("Article en deux pages").locator(".essay-facts")).toContainText(/Article.*2 pages.*Prérequis/s);
  const box = facts("Article en deux pages").locator(".essay-facts details");
  await expect(box.locator(".katex")).toBeHidden();
  await box.locator("summary").click();
  await expect(box).toContainText("Savoir que");
  await expect(box.locator(".katex")).toBeVisible();
  await expect(facts("Initiation à la théorie des nœuds")).toHaveAttribute("data-form", "hike");
  await expect(facts("Initiation à la théorie des nœuds").locator(".essay-facts")).toContainText(/Randonnée.*3 étapes.*Prérequis.*Connaître les entrelacs/s);
  await expect(facts(long.title).locator(".essay-facts")).toContainText(/100 étapes.*Prérequis : aucun/s);
  const amber = await other.evaluate(() => { const probe = document.body.appendChild(document.createElement("i")); probe.style.background = "var(--notice-amber-bg)"; const color = getComputedStyle(probe).backgroundColor; probe.remove(); return color; });
  await expect(facts(long.title).locator(".concept-status-usable")).toHaveCSS("background-color", amber);
  await other.screenshot({ path: "runtime/xh-list.png", fullPage: true });
  await guest.goto("/explorations");
  await fits(guest);
  await guest.screenshot({ path: "runtime/xh-list-mobile.png", fullPage: true });
  console.log("Forms, lengths and prerequisites in the list OK");

  // Like, keep for later and discuss without leaving the list.
  const hikeRow = facts("Initiation à la théorie des nœuds"), like = hikeRow.getByRole("button", { name: "J’aime" }), later = hikeRow.getByRole("button", { name: "À voir plus tard" });
  const talkButton = hikeRow.getByRole("button", { name: /^Discussion/ }), tint = () => hikeRow.evaluate(row => getComputedStyle(row).backgroundColor), untinted = await tint();
  // On the line of the author and the date.
  const middle = async item => { const box = await item.boundingBox(); return box.y + box.height / 2; };
  assert.ok(Math.abs(await middle(hikeRow.locator("time").first()) - await middle(like)) < 8);
  await like.click();
  await expect(other.locator(".mw-particle-heart").first()).toBeAttached();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(hikeRow.locator("button.essay-likes")).toHaveText("1");
  await hikeRow.locator("button.essay-likes").click();
  await expect(other.locator(".essay-likes-dialog a")).toHaveCount(1);
  await other.keyboard.press("Escape");
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(later).toBeEnabled();
  await later.click();
  await expect(later).toHaveAttribute("aria-pressed", "true");
  await expect.poll(tint).not.toBe(untinted);
  await expect.poll(() => db.explorationArticle.count({ where: { id: draft.id, likedBy: { some: {} }, savedBy: { some: {} } } })).toBe(1);
  await expect(talkButton).toContainText("(1)");
  await talkButton.click();
  await expect(hikeRow.getByRole("link", { name: "Commentaires sur les étapes (1)" })).toBeVisible();
  await expect(hikeRow.locator(".essay-discussion article")).toHaveCount(0);
  await hikeRow.locator("textarea[name=comment]").fill("Une belle randonnée.");
  await hikeRow.getByRole("button", { name: "Envoyer" }).click();
  await expect(hikeRow.locator(".essay-discussion article")).toContainText("Une belle randonnée.");
  await expect(talkButton).toContainText("(2)");
  assert.equal(await db.explorationComment.count({ where: { articleId: draft.id, stepId: null } }), 1);
  await other.screenshot({ path: "runtime/xh-list-talk.png", fullPage: true });
  await other.goto("/explorations?scope=saved");
  await expect(other.locator(".essay-row")).toHaveCount(1);
  await expect(later).toHaveAttribute("aria-pressed", "true");
  await later.click();
  await expect(other.locator(".essay-row")).toHaveCount(0);
  await author.goto("/explorations");
  await expect(author.locator(".essay-row", { hasText: "Initiation à la théorie des nœuds" }).getByRole("button", { name: "J’aime", exact: true })).toHaveCount(0);
  await author.locator("button.essay-likes").click();
  await expect(author.locator(".essay-likes-dialog a")).toHaveCount(1);
  await author.keyboard.press("Escape");
  await author.screenshot({ path: "runtime/xh-list-own.png", fullPage: true });
  await guest.reload();
  await fits(guest);
  console.log("Likes, exploration list for later and general discussion from the list OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await db.explorationArticle.deleteMany({ where: { authorId: { in: ids } } });
  await db.problem.deleteMany({ where: { slug: prefix } });
  await db.concept.deleteMany({ where: { slug: prefix } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
