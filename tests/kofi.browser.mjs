import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { chromium, expect } from "@playwright/test";

// Only run against an isolated, empty local test database and its matching app.
const baseURL = process.env.MW_TEST_URL;
for (const url of [baseURL, process.env.DATABASE_URL]) {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(url).hostname));
}
assert.match(new URL(process.env.DATABASE_URL).pathname, /_(test|release)$/);
const db = new PrismaClient();
assert.equal(await db.kofiConnection.count(), 0);
assert.equal(await db.kofiPayment.count(), 0);
assert.equal(await db.supportCredit.count(), 0);
const prefix = "kofi-" + randomUUID().slice(-9);
const secret = randomUUID();
const sent = new Set();
const digest = value => createHash("sha256").update(value).digest("hex");
const browser = await chromium.launch();
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Europe/Paris", year: "numeric" }).format(new Date()));
const event = {
  verification_token: secret, message_id: randomUUID(), kofi_transaction_id: randomUUID(),
  timestamp: year + "-01-01T10:00:00Z", type: "Donation", currency: "EUR", amount: "12.35",
  from_name: "Not A Public Name", is_public: false, message: "Personal information",
  email: prefix.toUpperCase() + "@EXAMPLE.ORG"
};

async function visit(displayName, role = "USER", verified = true) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 960 } });
  await ctx.addCookies([{ name: "math-woods-language", value: "fr", url: baseURL }]);
  if (displayName) {
    const username = prefix + displayName.toLowerCase();
    const token = randomUUID();
    await db.user.create({ data: {
      username, displayName, profileSlug: username, role,
      email: displayName === "Zeta" ? prefix + "@example.org" : username + "@example.org",
      emailVerifiedAt: verified ? new Date() : null,
      sessions: { create: {
        expiresAt: new Date(Date.now() + 3600000),
        tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex")
      } }
    } });
    await ctx.addCookies([{ name: "math_woods_session", value: token, url: baseURL }]);
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto("/support", { timeout: 100000 });
  await expect(page.locator("main .forest-page-hero h1")).toHaveText("Soutenir Math Woods");
  return page;
}

try {
  const owner = await visit("Founder", "OWNER");
  const guest = await visit(null);
  const post = async (changes = {}, status = 200) => {
    sent.add(digest(changes.kofi_transaction_id ?? event.kofi_transaction_id));
    const res = await guest.request.post("/api/kofi", { form: { data: JSON.stringify({ ...event, ...changes }) } });
    assert.equal(res.status(), status);
  };
  const payment = changes => post({ message_id: randomUUID(), kofi_transaction_id: randomUUID(), ...changes });
  await expect(guest.locator("#kofi, #support-total")).toHaveCount(0);
  await expect(guest.getByRole("heading", { name: /À quoi servent les dons/ })).toHaveCount(0);
  const family = guest.getByRole("img", { name: /quatre ours bruns/ });
  await family.scrollIntoViewIfNeeded();
  await expect.poll(() => family.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await post({}, 403);
  await owner.locator("input[name=token]").fill(secret);
  await owner.locator("button[value=configure]").click();
  await expect(owner.locator("#kofi")).toContainText("Mode test");
  await post({ verification_token: null }, 403);
  if (process.env.RATE_LIMIT_REDIS_URL?.trim()) {
    await owner.reload();
    await expect(owner.locator("#kofi [role=alert]")).toContainText("ne contenait pas de jeton");
  }
  await post({ verification_token: "bad" }, 403);
  if (process.env.RATE_LIMIT_REDIS_URL?.trim()) {
    await owner.reload();
    await expect(owner.locator("#kofi [role=alert]")).toContainText("jeton diffère");
    await guest.reload();
    await expect(guest.locator("#kofi")).toHaveCount(0);
    await owner.locator("input[name=token]").fill(secret);
    await owner.locator("button[value=configure]").click();
    await expect(owner.locator("#kofi")).toContainText("Mode test");
    await post({ verification_token: "bad" }, 403);
  }
  await post();
  assert.equal(await db.kofiPayment.count(), 0);
  await owner.reload();
  await owner.locator("button[value=activate]").click();
  await expect(owner.locator("#kofi")).toContainText("Suivi actif");
  await post({ amount: "-5.00" }, 400);
  await post({ verification_token: "wrong" }, 403);
  await post({ type: "Shop Order" });
  assert.equal(await db.kofiPayment.count(), 0);
  await Promise.all([post(), post(), post({ message_id: randomUUID() })]);
  assert.equal(await db.kofiPayment.count(), 1);
  await payment({ type: "Subscription", amount: "17.55", timestamp: (year - 1) + "-12-31T23:15:00Z" });
  await payment({ amount: "19.00", timestamp: (year - 1) + "-12-30T12:00:00Z" });
  await payment({ amount: "30.00", currency: "USD" });
  const saved = JSON.stringify(await db.kofiPayment.findMany());
  for (const raw of [event.email, event.email.toLowerCase(), event.from_name, event.message, secret]) {
    assert.ok(!saved.includes(raw));
  }
  await guest.reload();
  await expect(guest.locator("#support-total")).toHaveText(/48[,.]90?.*(25\/12|25 December)/);
  await expect(guest.locator("#supporters li")).toHaveCount(0);
  assert.ok(!(await guest.content()).includes(event.from_name));
  const zeta = await visit("Zeta");
  await expect(zeta.locator("#kofi")).toHaveCount(0);
  await zeta.locator("button[value=name]").click();
  await expect(zeta.locator("#supporters li")).toHaveText("Zeta");
  await expect(zeta.locator("#supporters li a")).toHaveCount(0);
  await zeta.locator("button[value=profile]").click();
  await expect(zeta.locator("#supporters li a")).toHaveAttribute("href", "/profile/" + prefix + "zeta");
  const alpha = await visit("Alpha", "USER", false);
  await payment({ email: prefix + "alpha@example.org", amount: "120.10" });
  await alpha.reload();
  await expect(alpha.locator("button[name=visibility]")).toHaveCount(0);
  await db.user.update({ where: { username: prefix + "alpha" }, data: { emailVerifiedAt: new Date() } });
  await alpha.reload();
  await alpha.locator("button[value=name]").click();
  await expect(alpha.locator("#supporters li")).toHaveText(["Alpha", "Zeta"]);
  await guest.reload();
  await expect(guest.locator("#supporters li")).toHaveText(["Alpha", "Zeta"]);
  await expect(guest.locator("#support-total")).toContainText("169");
  mkdirSync("runtime/kofi", { recursive: true });
  for (const width of [1280, 375, 320]) {
    await guest.setViewportSize({ width, height: 850 });
    await guest.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await guest.evaluate(() => document.fonts.ready);
    assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await guest.screenshot({ path: "runtime/kofi/" + width + ".png", fullPage: true });
  }
  await zeta.locator("button[value=hidden]").click();
  await expect(zeta.locator("#supporters li")).toHaveText(["Alpha"]);
  await payment({ amount: "550" });
  await guest.reload();
  await expect(guest.locator("#support-total")).toContainText("719");
  await expect(guest.locator("#supporters li")).toHaveText(["Alpha"]);
  console.log("Ko-fi webhook, consent, profile, withdrawal, cumulative donations, duplicates and total OK");
} finally {
  await browser.close();
  await db.user.deleteMany({ where: { username: { startsWith: prefix } } });
  await db.kofiPayment.deleteMany({ where: { transactionKey: { in: [...sent] } } });
  await db.kofiConnection.deleteMany({ where: { tokenDigest: digest(secret) } });
  await db.$disconnect();
}
