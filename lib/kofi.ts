import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { normalizeEmailAddress } from "./email-address.ts";

export function tokenDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function acceptsToken(value: unknown, digest: string) {
  if (typeof value !== "string" || !value || !/^[a-f0-9]{64}$/.test(digest)) return false;
  return timingSafeEqual(Buffer.from(tokenDigest(value), "hex"), Buffer.from(digest, "hex"));
}

export function donorKey(value: unknown) {
  const email = normalizeEmailAddress(value);
  if (!email) return null;
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error("AUTH_SECRET is required for Ko-fi.");
  return createHmac("sha256", secret).update("kofi:email:" + email).digest("hex");
}

const calendar = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Europe/Paris" });

export function supportYear(at = new Date()) {
  return Number(calendar.format(at));
}

function identifier(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 200) return null;
  return createHash("sha256").update(value.trim()).digest("hex");
}

export function parsePayment(event: Record<string, unknown>) {
  const messageKey = identifier(event.message_id);
  const transactionKey = identifier(event.kofi_transaction_id);
  const date = typeof event.timestamp === "string" ? new Date(event.timestamp) : null;
  if (!messageKey || !transactionKey || !date || !Number.isFinite(date.getTime())) return null;
  if (typeof event.currency !== "string" || !/^[A-Z]{3}$/.test(event.currency)) return null;
  if (typeof event.amount !== "string" && typeof event.amount !== "number") return null;
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(String(event.amount));
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (cents <= 0 || cents > 2147483647) return null;
  return {
    messageKey,
    transactionKey,
    donorKey: donorKey(event.email),
    year: supportYear(date),
    euroCents: event.currency === "EUR" ? cents : null
  };
}
