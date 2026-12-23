import { recordRejectedTest } from "@/lib/kofi-test-status";
import { prisma } from "@/lib/db";
import { acceptsToken, parsePayment } from "@/lib/kofi";

export const runtime = "nodejs";

const maxBytes = 64 * 1024;

async function readNotification(request: Request): Promise<Record<string, unknown> | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const data = new URLSearchParams(Buffer.concat(chunks).toString("utf8")).get("data");
  if (!data) return null;
  try {
    const parsed = JSON.parse(data);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    return new Response(null, { status: 415 });
  }
  if (Number(request.headers.get("content-length")) > maxBytes) return new Response(null, { status: 413 });
  const event = await readNotification(request);
  if (!event) return new Response(null, { status: 400 });

  const connection = await prisma.kofiConnection.findUnique({ where: { id: 1 } });
  if (!connection || !acceptsToken(event.verification_token, connection.tokenDigest)) {
    if (connection && !connection.live && !connection.testedAt) {
      await recordRejectedTest(typeof event.verification_token === "string" && !!event.verification_token.trim());
    }
    return new Response(null, { status: 403 });
  }

  // Ko-fi retries deliveries. Acknowledge unrelated events without recording personal data.
  if (!connection.live) {
    await prisma.kofiConnection.updateMany({
      where: { id: 1, live: false, tokenDigest: connection.tokenDigest },
      data: { testedAt: new Date() }
    });
  } else if (event.type === "Donation" || event.type === "Subscription") {
    const payment = parsePayment(event);
    if (!payment) return new Response(null, { status: 400 });
    await prisma.kofiPayment.createMany({ data: [payment], skipDuplicates: true });
  }
  return new Response(null, { status: 200 });
}
