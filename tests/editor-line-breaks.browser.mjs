// Run against a local Next server with a disposable PostgreSQL database.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chromium, webkit, devices, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const baseURL = process.env.APP_URL;
for (const url of [baseURL, process.env.DATABASE_URL]) {
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname), "Local tests only");
}
assert.ok(process.env.AUTH_SECRET);
const db = new PrismaClient();
const slug = "enter-" + randomUUID().slice(-12);
const token = randomUUID();
const users = [];

async function checkForm(page, selector, key) {
  const form = page.locator(selector);
  const editor = form.locator(".cm-content");
  const source = form.locator('textarea[name="bodyMarkdown"]');
  const keyboard = page.keyboard;
  // Observe chat submissions without sending a message.
  await form.evaluate(el => {
    el.dataset.submits = "0";
    el.addEventListener("submit", event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      el.dataset.submits = String(Number(el.dataset.submits) + 1);
    }, true);
  });
  await editor.click();
  async function replace(text) {
    await keyboard.press("ControlOrMeta+a");
    await keyboard.type(text, { delay: 10 });
    await expect(source).toHaveValue(text);
  }

  // Check the actual form value. The cursor was on line two even with a third, empty line.
  await replace("Alpha");
  await keyboard.press(key);
  await expect(source).toHaveValue("Alpha\n");
  await expect(editor.locator(".cm-line")).toHaveCount(2);
  await keyboard.press(key);
  await expect(source).toHaveValue("Alpha\n\n");
  await keyboard.type("Beta");
  await expect(source).toHaveValue("Alpha\n\nBeta");

  await replace("Soit $x$.");
  await keyboard.press(key);
  await expect(source).toHaveValue("Soit $x$.\n");
  await keyboard.press("ControlOrMeta+z");
  await expect(source).toHaveValue("Soit $x$.");

  await replace("A");
  await keyboard.press(key);
  // Android may apply the key on the next animation frame.
  await expect(source).toHaveValue("A\n");
  await keyboard.type("B");
  await expect(source).toHaveValue("A\nB");
  await keyboard.press("ArrowUp");
  await keyboard.press("End");
  await keyboard.press(key);
  await expect(source).toHaveValue("A\n\nB");

  await replace("AB");
  await keyboard.press("Shift+ArrowLeft", { delay: 75 });
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("B");
  await keyboard.press(key);
  await expect(source).toHaveValue("A\n");

  await replace("Alpha");
  await editor.dispatchEvent("keydown", { key: "Enter", shiftKey: true, isComposing: true });
  await expect(source).toHaveValue("Alpha");
  await expect(form).toHaveAttribute("data-submits", "0");
  if (key === "Shift+Enter") {
    await keyboard.press("Enter");
    await expect(form).toHaveAttribute("data-submits", "1");
    await expect(source).toHaveValue("Alpha");
    return;
  }

  await replace("- Alpha");
  await keyboard.press("Enter");
  await expect(source).toHaveValue("- Alpha\n- ");
  await replace("x");
  await keyboard.press("ControlOrMeta+a");
  await keyboard.press("ControlOrMeta+Shift+a");
  await expect(source).toHaveValue("$$\n\\begin{align*}\nx\n\\end{align*}\n$$");
  await keyboard.press("Shift+Enter");
  await expect(source).toHaveValue("$$\n\\begin{align*}\nx \\\\\n& \n\\end{align*}\n$$");
}

try {
  for (const username of [slug, "friend-" + slug]) {
    users.push(await db.user.create({ data: { username, profileSlug: username, emailVerifiedAt: new Date() } }));
  }
  const [author, friend] = users;
  await db.session.create({ data: {
    userId: author.id, tokenHash: createHmac("sha256", process.env.AUTH_SECRET).update(token).digest("hex"),
    expiresAt: new Date(Date.now() + 3600000)
  } });
  await db.latexPreference.create({ data: { userId: author.id, customCommands: "", shiftEnterLineBreaks: true } });
  await db.friendship.create({ data: { requesterId: author.id, addresseeId: friend.id, status: "ACCEPTED" } });
  await db.problem.create({ data: {
    slug, authorId: author.id, title: "Test", language: "fr", status: "PUBLISHED", listed: true,
    bodyMarkdown: "Test", bodyHtml: "<p>Test</p>", domain: "ALGEBRA", thread: { create: {} }
  } });

  // Android can replay Shift+Enter as a synthetic Enter with no modifiers.
  for (const [engine, device] of [[webkit], [chromium], [chromium, "Pixel 5"]]) {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext({ baseURL, ...devices[device] });
      await context.addCookies([
        { name: "math_woods_session", value: token, url: baseURL },
        { name: "math-woods-language", value: "fr", url: baseURL }
      ]);
      await context.route("**/*", route => new URL(route.request().url()).origin === new URL(baseURL).origin
        ? route.continue() : route.abort());
      const solution = await context.newPage();
      await solution.goto("/problems/" + slug, { timeout: 90000, waitUntil: "networkidle" });
      await solution.locator(".add-proof:has(#write-solution) summary").first().click();
      await checkForm(solution, "#write-solution", "Enter");
      await solution.close();

      const chat = await context.newPage();
      await chat.goto("/chat/" + friend.username, { timeout: 90000, waitUntil: "networkidle" });
      await checkForm(chat, ".chat-message-form", "Shift+Enter");
      console.log(device ?? engine.name(), "solution and chat line breaks OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  await db.problem.deleteMany({ where: { slug, authorId: { in: users.map(user => user.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
  await db.$disconnect();
}
