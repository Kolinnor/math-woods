import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import nextEnv from "@next/env";
import { dailyProblemDateKey, addDaysToDateKey } from "../lib/daily-problem-schedule.ts";
import { PrismaClient } from "@prisma/client";
import { chromium, webkit, expect } from "@playwright/test";

nextEnv.loadEnvConfig(process.cwd(), true);
const baseURL = process.env.MW_TEST_URL ?? "http://127.0.0.1:3000";
for (const url of [baseURL, process.env.DATABASE_URL])
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(url).hostname), "Local tests only");

const db = new PrismaClient(), prefix = "look-" + randomUUID().slice(-10), token = randomUUID();
const dir = "runtime/design-checks";
mkdirSync(dir, { recursive: true });
const failures = [];
let author, contest, sourceId;
try {
  author = await db.user.create({ data: {
    username: prefix, profileSlug: prefix, displayName: "Ada Lovelace", role: "MODERATOR",
    emailVerifiedAt: new Date(), conceptGuideAcknowledgedAt: new Date(), bio: "Algèbre, analyse et théorie des nombres.",
    sessions: { create: { expiresAt: new Date(Date.now() + 3600000),
      tokenHash: createHmac("sha256", process.env.AUTH_SECRET?.trim() || "development-only-change-me").update(token).digest("hex") } }
  } });
  const titles = ["La somme des premiers entiers", "Un polynôme à coefficients réels", "Une projection de $\\mathbb{R}^2$", "Sur les permutations", "Triangle et cercle inscrit"];
  const items = Array.from({ length: 26 }, (_, i) => ({
    slug: prefix + "-" + i, language: "fr", title: i < 5 ? titles[i] : "Une suite convergente · " + i,
    bodyMarkdown: "On considère une suite de nombres réels.\n\n1) Montrer qu’elle est bornée.\n2) En déduire le résultat.",
    bodyHtml: "", createdAt: new Date(Date.now() - 60000 * (i + 1))
  }));
  items[0].bodyMarkdown = "Soit $n$ un entier positif.\n\nCalculer la somme suivante.\n\n$$\n1 + 2 + \\ldots + n\n$$\n\nJustifier le résultat.";
  await db.problem.createMany({ data: items.map((item, i) => ({
    ...item, authorId: author.id, status: "PUBLISHED", difficulty: 16 + i, qualityStatus: "REVIEWED"
  })) });
  const first = await db.problem.findUniqueOrThrow({ where: { slug: prefix + "-0" } });
  await db.problemAttempt.create({ data: {
    userId: author.id, problemId: first.id, status: "SOLVED", solvedAt: new Date(), discussionUnlockAt: new Date()
  } });
  await db.problem.create({ data: { ...items[0], slug: prefix + "-en", title: "Sum of consecutive integers", language: "en",
    status: "PUBLISHED", authorId: author.id, translationGroupId: first.translationGroupId, translatedFromProblemId: first.id } });
  await db.concept.createMany({ data: items.slice(0, 5).map((item, i) => ({
    ...item, title: ["Fonction", "Suite réelle", "Projection", "Groupe", "Triangle"][i],
    status: "USABLE", domainCode: "analysis", createdById: author.id, canAppearInConceptBrowser: true
  })) });
  const source = await db.concept.findUniqueOrThrow({ where: { slug: prefix + "-2" } });
  await db.concept.create({ data: {
    ...items[2], slug: prefix + "-en", title: "Projection", language: "en", status: "USABLE",
    translatedFromConceptId: source.id, translationGroupId: source.translationGroupId,
    domainCode: "analysis", createdById: author.id, canAppearInConceptBrowser: true
  } });
  sourceId = first.id;
  await db.internalLink.createMany({ data: [
    { sourceType: "PROBLEM", sourceId, targetSlug: prefix + "-raw", label: "https://mathwoods.org/concepts/union?missingTitle=union|union]]" },
    { sourceType: "PROBLEM", sourceId, targetSlug: prefix + "-long", label: "Hyper" + "long".repeat(22) }
  ] });
  // Both notification markers are set before rendering the local contest.
  const today = dailyProblemDateKey();
  const taken = await db.problemContest.findMany({ select: { startDateKey: true } });
  const start = Array.from({ length: 7 }, (_, i) => addDaysToDateKey(today, -i))
    .find(key => !taken.some(c => c.startDateKey === key));
  assert.ok(start);
  contest = await db.problemContest.create({ data: {
    createdById: author.id, slug: prefix, startDateKey: start, endDateKey: addDaysToDateKey(start, 6),
    publishedAt: new Date(), launchNotificationSentAt: new Date(), deadlineReminderSentAt: new Date(),
    titleFr: "Les symétries", titleEn: "Symmetries", summaryFr: "Géométrie", summaryEn: "Geometry",
    bodyFr: "Proposez un problème qui se résout à l’aide d’une symétrie.",
    bodyEn: "Write a problem that can be solved using symmetry.",
    criteriaFr: "Clarté et originalité.", criteriaEn: "Clarity and originality.",
    rulesFr: "Un problème par personne.", rulesEn: "One problem per person."
  } });
  await db.pageRevision.createMany({ data: items.slice(0, 3).map((item, i) => ({
    pageType: "PROBLEM", pageId: first.id, markdown: item.bodyMarkdown, editSummary: "Version " + i, editedById: author.id
  })) });

  for (const [engine, locale] of [[chromium, "fr"], [webkit, "en"]]) {
    if (process.env.MW_LOCALE && process.env.MW_LOCALE !== locale) continue;
    const browser = await engine.launch({ headless: true });
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.addCookies([{ name: "math-woods-language", value: locale, url: baseURL }]);
    let page;
    const check = async (name, href, verify, widths = [390]) => {
      if (process.env.MW_CHECKS && !process.env.MW_CHECKS.split(",").includes(name)) return;
      if (page) await page.close();
      page = await ctx.newPage();
      page.setDefaultTimeout(13000);
      try {
        const res = await page.goto(href, { timeout: 120000, waitUntil: "domcontentloaded" });
        assert.ok(res.ok(), href + " " + res.status());
        await page.waitForLoadState("load", { timeout: 12000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
        for (const width of widths) {
          await page.setViewportSize({ width, height: width > 800 ? 960 : 844 });
          // Let the initial camera animation finish before recording the graph.
          await page.waitForTimeout(name === "map" && width === 390 ? 1600 : 300);
          if (name === "books") {
            await expect(page.locator(".library-nav-link[aria-current=page]")).toBeInViewport({ ratio: .99, timeout: 13000 });
            await expect.poll(() => page.locator(".forest-page-hero > img").evaluate(image => image.naturalWidth), { timeout: 15000 }).toBeGreaterThan(0);
          }
          const stats = await page.evaluate(() => {
            const rect = s => document.querySelector(s)?.getBoundingClientRect();
            const btn = rect(".problem-ledger-row,.concept-ledger-row,.problem-statement,.markdown-editor-toolbar");
            const logo = document.querySelector(".site-brand > span");
            return [document.documentElement.scrollWidth, rect("h1")?.y, rect(".site-brand")?.bottom, Math.round(btn?.y ?? 0),
              logo && logo.clientWidth && logo.scrollWidth - logo.clientWidth];
          });
          console.log(locale, name, width, stats.join(","));
          await page.screenshot({ path: dir + "/" + locale + "-" + name + "-" + width + ".jpg", type: "jpeg", quality: 90, caret:"initial" });
          assert.ok(stats[0] <= width + 1, "horizontal overflow");
          if (name === "solution" && width >= 1024) {
            const heights = await page.locator(".problem-primary-actions .problem-action-tile")
              .evaluateAll(tiles => tiles.map(tile => tile.offsetHeight));
            assert.equal(new Set(heights).size, 1, "problem actions should fill the same row");
          }
          assert.ok(stats[1] >= stats[2] - 1, "heading overlaps navigation");
          assert.ok(stats[4] <= 1, "truncated brand");
          if (width > 960) await expect(page.locator(".browse-tools button[aria-controls]:visible")).toHaveCount(0);
          if (name === "users" && width === 1024) assert.ok(await page.locator(".users-main").first().evaluate(node => node.clientWidth > 140));
          if (name === "create") assert.ok(stats[3] > 100 && stats[3] < 820, "editor toolbar");
          if (name === "problems") {
            const titles = page.locator(".problem-ledger-main h3");
            await expect(titles.first()).toBeVisible();
            assert.ok(await titles.evaluateAll(nodes => nodes.every(node => node.clientHeight > 14)), "clipped title");
          }
          if (width <= 430 && ["problems","list"].includes(name) && locale === "fr") assert.ok(stats[3] > 0 && stats[3] < 650);
        }
        await page.setViewportSize({width:390,height:844});
        if (verify) await verify(page.locator.bind(page));
      } catch (error) {
        console.error("FAIL", name, error.message.slice(0, 480));
        failures.push(locale + " " + name);
      }
    };
    const widths = locale === "fr" ? [390,320,375,430,800,1024,1280] : [390];
    try {
      await check("support", "/support", async l => {
        const title = locale === "fr" ? "Soutenir Math Woods" : "Support Math Woods";
        await expect(l(".forest-page-hero h1")).toHaveText(title);
        await expect(l(".nav-menu a[href='/support']")).toHaveText(title);
        await expect(l(".site-footer a[href='/support']")).toHaveText(title);
        const donate = l(".forest-page-primary a.button");
        await expect(donate).toHaveAttribute("href", "https://ko-fi.com/mathwoods");
        await expect(donate).toHaveAttribute("rel", /noreferrer/);
        await expect(l("script[src*='ko-fi.com'], iframe[src*='ko-fi.com']")).toHaveCount(0);
      }, widths);
      await check("problems", "/problems", async l => {
        await l(".browse-domains").click();
        await expect(l("#browse-by-domain")).toBeVisible();
        const end = await l(".problem-domain-visibility-toggle").boundingBox();
        assert.ok(end.x + end.width <= 390);
        await page.screenshot({path: dir + "/" + locale + "-domains-390.jpg"});
        await l(".browse-tools button[aria-controls]").last().click();
        await expect(l("#browse-by-domain")).not.toBeVisible();
        await expect(l("input[name=author]")).toBeVisible();
        await l(".browse-contribute").click();
        await l(".contribution-request-button").click();
        await expect(l("dialog[open]")).toBeVisible();
        await page.keyboard.press("Escape");
        await l(".browse-domains").click();
        await l(".problem-domain-tile").first().click();
        await expect(l(".browse-domains")).toHaveAttribute("aria-expanded", "false", { timeout: 15000 });
        await expect(l(".browse-active")).toBeVisible();
        const selected = await l("input[name=domain]").inputValue();
        await l("input[name=q]").fill("projection");
        await page.waitForURL(url => url.searchParams.get("q") === "projection" && url.searchParams.get("domain") === selected);
        await expect(l(".browse-active")).toBeVisible();
      }, widths);
      await check("map", "/concepts?view=map", async l => {
        await l(".browse-contribute").click();
        await expect(l(".browse-actions a")).toBeVisible();
        await expect(l(".concept-map-search input")).toBeVisible();
        await expect(l(".concept-map-reset")).toHaveAccessibleName(/.+/);
      }, widths);
      await check("home", "/", async l => {
        const tabs = l(".home-editorial-tabs:visible");
        if (await tabs.count()) {
          await tabs.locator("[id$='-problem-tab']").click();
          await expect(l(".home-editorial-visibility:visible")).toHaveCount(0);
          await tabs.locator("[id$='-contest-tab']").click();
          await expect(l(".home-editorial-visibility:visible")).toHaveCount(1);
        }
        await l(".nav-menu > summary").click();
        await expect(l(".nav-menu a[href='/search']")).toBeVisible();
      }, widths);
      await check("list", "/concepts?view=list", async l => {
        await expect(l(".missing-concept-main").filter({hasText:"https://mathwoods.org/concepts/union"})).toHaveCount(0);
        if (locale === "fr") await expect(l(".missing-concept-main").filter({hasText:"Hyperlong"}).first()).toBeVisible();
        await l(".browse-tools button").click();
        await expect(l("select[name=domain]")).toBeVisible();
      }, widths);
      await check("users", "/users?sort=problems&q=" + prefix, async l => {
        await expect(l(".users-row .users-stat:visible")).toHaveCount(1);
        await expect(l(".users-stat[data-ranked=true] strong")).toHaveText("26");
        await l(".users-sort-form select").selectOption({ label: locale === "fr" ? "Résolutions" : "Solves" });
        await expect(l(".users-stat[data-ranked=true] strong")).toHaveText("0", { timeout: 16000 });
        await l(".ranking-help summary").click();
        await expect(l(".ranking-help p")).toContainText(locale === "fr" ? "d’autres membres" : "other members");
        await page.screenshot({ path: dir + "/" + locale + "-solves-390.jpg", type: "jpeg", quality: 90 });
        await l(".users-sort-form select").selectOption("reputation");
        await expect(l(".users-stat[data-ranked=true] strong")).not.toHaveText("26", { timeout: 16000 });
        await expect(l(".users-profile-link")).toHaveAttribute("href", "/profile/" + prefix);
      }, widths);
      const profile = "/profile/" + prefix;
      await check("profile", profile, async l => {
        await expect(l(".profile-stats strong").first()).toHaveText("26");
        await expect(l(".profile-main a[href^='/problems/']")).toHaveCount(3);
        await expect(l(".profile-main a[href^='/concepts/']")).toHaveCount(3);
      }, widths);
      if (locale === "fr") {
        await check("page", profile + "?view=problems&page=2", async l => {
          await expect(l(".profile-main a[href^='/problems/']")).toHaveCount(2);
        });
        await check("recent", "/recent-changes", async l => {
          await l(".recent-edits summary").first().click();
          await expect(l(".recent-edits[open] li")).toHaveCount(3);
        });
        await check("roles", "/roles", async l => {
          assert.ok((await l(".roles-markdown-frame").innerText()).trim());
        });
      }
      await check("contest", "/contest?week=" + start, async l => {
        await expect(l(".contest-tabs")).toHaveCount(0);
        await expect(l(".contest-participate a")).toBeVisible();
        await expect(l(".contest-information-grid details[open]")).toHaveCount(0);
        await l(".contest-information-grid summary").first().click();
        await expect(l(".contest-information-grid details[open]")).toHaveCount(1);
      });
      await check("login", "/login", async l => {
        await l(".auth-jumps a[href='#register']").click();
        await expect(l("#register h2")).toBeInViewport();
      });
      await check("search", "/search?q=projection", async l => {
        await expect(l("#results-quotes")).toHaveCount(0);
        await expect(l("#results-concepts")).toBeVisible();
      });
      await check("detail", "/problems/" + prefix + "-2?viewLanguage=fr", async l => {
        await expect(l(".add-proof")).toHaveCount(0);
      }, widths);
      if (!process.env.MW_CHECKS || process.env.MW_CHECKS.split(",").includes("language")) {
        await ctx.clearCookies({ name: "math-woods-language" });
        await check("language", "/concepts/" + prefix + "-en", async l => {
          const selector = l(".language-selector select");
          const problems = l(".primary-nav > a[href='/problems']");
          await page.waitForURL(/viewLanguage=en/);
          await expect(problems).toHaveText("Problems");
          await selector.selectOption("fr");
          await expect(page).toHaveURL(new RegExp("/concepts/" + source.slug + "[?]viewLanguage=fr"), { timeout: 15000 });
          await expect(problems).toHaveText("Problèmes");
          await expect(l("html")).toHaveAttribute("lang", "fr");
          await expect(l(".community-menu summary")).toHaveText("Communauté");
          await l(".translation-menu-button").first().click();
          await l(".translation-menu-link").filter({ hasText: "English" }).click();
          await expect(problems).toHaveText("Problems");
          await expect(l("html")).toHaveAttribute("lang", "en");
          await expect(selector).toHaveValue("en");
        });
        await ctx.addCookies([{ name: "math-woods-language", value: locale, url: baseURL }]);
      }
      const checkCommunity = async (l, member) => {
        await expect(l(".primary-nav > a[href='/contest']")).toHaveCount(0);
        for (const [width, menu] of [[320, ".nav-menu"], [1024, ".community-menu"]]) {
          await page.setViewportSize({ width, height: 800 });
          await l(menu + " > summary").click();
          await expect(l(menu + ' a[href="/announcements"], ' + menu + ' a[href="/recent-changes"]')).toHaveCount(0);
          for (const href of ["/users", "/contest", "/contributing/tasks"]) {
            await expect(l(`.site-nav a[href="${href}"]:visible`)).toHaveCount(1);
          }
          for (const href of ["/forum", "/friends", "/library"]) {
            await expect(l(`.site-nav a[href="${href}"]:visible`)).toHaveCount(member ? 1 : 0);
          }
          const box = await l(menu + " .nav-menu-popover").boundingBox();
          assert.ok(box.x >= 0 && box.x + box.width <= width, "community links clipped");
          await page.keyboard.press("Escape");
          await expect(l(menu + " .nav-menu-popover")).toBeHidden();
        }
      };
      await check("community", "/concepts/" + source.slug, l => checkCommunity(l, false));
      await ctx.addCookies([{name:"math_woods_session", value:token, url:baseURL}]);
      await check("community-member", "/concepts/" + source.slug, l => checkCommunity(l, true));
      const checkReading = async prose => {
        const [leading, ...gaps] = await prose.evaluate(node => {
          const style = getComputedStyle(node);
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          return [parseFloat(style.lineHeight) / parseFloat(style.fontSize),
            ...Array.from(node.querySelectorAll(":scope > p"), p => parseFloat(getComputedStyle(p).marginBottom) / rem)];
        });
        assert.ok(Math.abs(leading - 1.6) < 0.001);
        assert.deepEqual(gaps.map(gap => Math.round(gap * 100) / 100), [0.8, 1, 1, 0],
          "only tighten adjacent text paragraphs, preserve equation spacing");
      };
      await check("concept-reading", "/concepts/" + first.slug + "?viewLanguage=fr", async l => {
        await checkReading(l(".concept-reading-surface > .prose-math"));
      });
      await check("solution", "/problems/" + first.slug + "?viewLanguage=fr", async l => {
        await checkReading(l(".problem-statement > .prose-math"));
        const toggle = l(".add-proof > summary");
        const publish = l("#write-solution button[type=submit]");
        await expect(toggle).toHaveCSS("background-color", "rgb(34, 106, 70)");
        await expect(publish).toBeHidden();
        await l('a[href="#write-solution"]').click();
        await expect(publish).toBeVisible();
        await expect(publish).toHaveCSS("background-color", "rgb(34, 106, 70)");
        await toggle.press("Enter");
        await expect(publish).toBeHidden();
        await toggle.press("Space");
        await expect(publish).toBeVisible();
        await expect(toggle).toHaveCSS("background-color", /rgb\((34, 106, 70|24, 86, 56)\)/);
      }, widths);
      await check("create", "/concepts/new", async l => {
        await expect(l(".cm-editor").first()).toBeVisible();
        await l(".cm-content").last().focus();
        await expect(l(".floating-friends-menu")).not.toBeVisible();
        await expect(l(".domain-picker-grid")).toBeVisible();
        await expect(l(".domain-picker input[name=domains]")).toHaveCount(0);
        const title = l(".live-markdown-title-field .cm-content");
        await title.fill("Test " + prefix);
        await l(".content-editor-actions button[type=submit]").last().click();
        await expect(l(".domain-picker [role=alert]")).toBeFocused();
        await expect(l(".domain-picker [role=alert]")).toHaveText(
          locale === "fr" ? "Choisissez au moins un domaine." : "Choose at least one domain."
        );
        await expect(title).toHaveText("Test " + prefix);
        await expect(l(".domain-picker-toggle")).toBeHidden();
        await expect(l(".domain-picker-primary-selection")).toBeHidden();
        await l(".domain-picker").screenshot({ path: dir + "/" + locale + "-create-domains.png" });
        await l(".domain-picker-expand").first().click();
        await l(".domain-picker-subdomain-menu button").first().click();
        await expect(l(".domain-picker [role=alert]")).toHaveCount(0);
        await expect(l(".domain-picker-tile.has-selected-child")).toHaveCount(1);
        await l(".domain-picker-tile").nth(1).click();
        const fields = l(".domain-picker input[name=domains]");
        await expect(l(".domain-picker-primary-selection button")).toHaveCount(2);
        const second = await fields.nth(1).inputValue();
        await l(".domain-picker-primary-selection button").nth(1).click();
        await l(".domain-picker-toggle").click();
        await expect(l(".domain-picker-grid")).toBeHidden();
        await expect(fields).toHaveCount(2);
        assert.equal(await fields.first().inputValue(), second);
        assert.notEqual(second, "other");
        await l(".concept-alias-field summary").click();
        await expect(l("textarea[name=aliases]")).toBeVisible();
      }, widths);
      await check("edit-concept", "/concepts/" + first.slug + "/edit", async l => {
        const toggle = l(".domain-picker-toggle");
        const grid = l(".domain-picker-grid");
        const domain = l(".domain-picker input[name=domains]");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect(grid).toBeVisible();
        const initial = await domain.inputValue();
        await toggle.click();
        await expect(grid).toBeHidden();
        await expect(domain).toHaveValue(initial);
        await toggle.click();
        await expect(grid).toBeVisible();
      }, widths);
      await check("translate-concept", "/concepts/new?translateOf=" + first.slug + "&language=en", async l => {
        await expect(l(".cm-editor").first()).toBeVisible();
        await expect(l(".domain-picker-toggle")).toHaveAttribute("aria-expanded", "false");
        await expect(l(".domain-picker-grid")).toBeHidden();
        await l(".domain-picker-toggle").click();
        await expect(l(".domain-picker-grid")).toBeVisible();
      });
      await check("books", "/library/references", async l => {
        const box = await l(".library-nav-link[aria-current=page]").boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= 390);
      });
      if (locale === "fr") {
        await check("forum", "/forum");
        await check("studio", "/jsxgraph-studio");
        await check("member", "/problems", null, [390,800,1024,1280]);
      }
    } finally { await browser.close(); }
  }
} finally {
  if (author) {
    if (contest) await db.problemContest.delete({ where: { id: contest.id } });
    if (sourceId) await db.internalLink.deleteMany({ where: { sourceType:"PROBLEM", sourceId } });
    await db.pageRevision.deleteMany({ where: { editedById: author.id } });
    await db.problem.deleteMany({ where: { authorId: author.id } });
    await db.concept.deleteMany({ where: { createdById: author.id } });
    await db.user.delete({ where: { id: author.id } });
  }
  await db.$disconnect();
}
assert.deepEqual(failures, []);
