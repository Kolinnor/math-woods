import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canUseModerationTools } from "@/lib/permissions";
import { quoteHref } from "@/lib/quote-links";

// Keep bookmarks working without maintaining a separate reading page.
export default async function QuotePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [user, quote] = await Promise.all([
    getCurrentUser(),
    prisma.quote.findUnique({ where: { slug, archivedAt: null }, select: { slug: true } })
  ]);
  if (!quote) notFound();
  redirect(quoteHref(quote.slug, Boolean(user && canUseModerationTools(user))));
}
