import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canUseModerationTools } from "@/lib/permissions";
import { assertRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { pageSources, publishedCitationPages } from "@/lib/citation-pages-db";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || !canUseModerationTools(user)) return new Response(null, { status: 403 });
  const lang = await getInterfaceLocale();
  const ids = [...new Set((new URL(request.url).searchParams.get("ids") ?? "").split(",").map(Number))];
  if (ids.length > 20 || ids.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)) return new Response(null, { status: 400 });
  try { await assertRateLimit(`reference-pages:${user.id}`, 90, 60_000); }
  catch { return new Response(null, { status: 429 }); }
  const sources = await prisma.libraryReference.findMany({
    where: { id: { in: ids }, status: "PUBLISHED", searchable: true, mergedIntoId: null },
    select: { id: true, workId: true, containerId: true }
  });
  const pages = await publishedCitationPages(prisma, [...new Set(sources.flatMap(pageSources))]);
  const options = Object.fromEntries(sources.map(source => [source.id, pages.flatMap(page => {
    if (!pageSources(source).includes(page.referenceId)) return [];
    const t = page.translations.find(item => item.language === lang) ?? page.translations[0];
    const parent = source.id === page.referenceId ? "" : page.reference.canonicalTitle + " · ";
    return t ? [{ id: page.id, title: parent + t.title + (t.language === lang ? "" : " (" + t.language.toUpperCase() + ")") }] : [];
  })]));
  return NextResponse.json(options, { headers: { "Cache-Control": "private, no-store" } });
}
