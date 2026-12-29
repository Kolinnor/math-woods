import { prisma } from "@/lib/db";
import { acquireTransactionLock } from "@/lib/transaction-lock";
import { dailyProblemDateKey } from "@/lib/daily-problem-schedule";

const displayFields = {
  text: true, language: true, attribution: true, attributedTo: true,
  provenance: true, passage: true, dateLabel: true,
  mathematician: { select: { slug: true, status: true, portraitUrl: true, portraitCrop: true } }
} as const;

// Pick on the first visit of the Paris day. A withdrawal takes effect immediately,
// even on a previously scheduled day. No edits to the quote itself are needed.
export async function dailyQuote(language: string, today = dailyProblemDateKey()) {
  const key = { language_dateKey: { language, dateKey: today } };
  const eligible = { language, archivedAt: null, homeEligible: true };
  const current = await prisma.quoteDay.findFirst({
    where: { language, dateKey: today, quote: eligible },
    select: { quote: { select: displayFields } }
  });
  if (current) return current.quote;
  if (!await prisma.quote.findFirst({ where: eligible, select: { id: true } })) return null;
  return prisma.$transaction(async tx => {
    await acquireTransactionLock(tx, "daily-quote:" + language);
    // Recheck after acquiring the lock: concurrent visitors must agree on the pick.
    const existing = await tx.quoteDay.findFirst({
      where: { language, dateKey: today, quote: eligible },
      select: { quote: { select: displayFields } }
    });
    if (existing) return existing.quote;
    const [next] = await tx.$queryRaw<{ id: number }[]>`
      SELECT q.id FROM "Quote" q
      WHERE q."homeEligible" AND q."archivedAt" IS NULL AND q.language = ${language}
      ORDER BY (SELECT MAX(d."dateKey") FROM "QuoteDay" d WHERE d."quoteId" = q.id) ASC NULLS FIRST,
               q."createdAt", q.id
      LIMIT 1 FOR UPDATE OF q`;
    if (!next) return null;
    const day = await tx.quoteDay.upsert({
      where: key,
      create: { dateKey: today, language, quoteId: next.id },
      update: { quoteId: next.id },
      select: { quote: { select: displayFields } }
    });
    return day.quote;
  });
}
