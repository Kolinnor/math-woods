import type { Prisma } from "@prisma/client";

export function quoteSearch(q: string, ids: number[] = []): Prisma.QuoteWhereInput {
  const contains = { contains: q, mode: "insensitive" as const };
  return { OR: [
    { id: { in: ids } }, { text: contains }, { attributedTo: contains },
    { provenance: contains }, { passage: contains }, { provenanceDetails: contains }, { dateLabel: contains }
  ] };
}
