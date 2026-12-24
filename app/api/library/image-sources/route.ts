import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { pageSources, publishedCitationPages } from "@/lib/citation-pages-db";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { canUseModerationTools } from "@/lib/permissions";
import { assertRateLimit } from "@/lib/rate-limit";
import { referenceMatchSql } from "@/lib/reference-search";

const headers = { "Cache-Control": "private, no-store" };
const published = { status: "PUBLISHED", searchable: true, mergedIntoId: null } as const;

// Markdown only stores opaque identifiers. Resolve them for each reader, even
// when the surrounding HTML is cached or the source was later unpublished.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || !canUseModerationTools(user)) return Response.json({ allowed: false }, { headers });
  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim().slice(0, 100) ?? "";
  if (!params.has("id") && query.length < 2) return Response.json({ allowed: true }, { headers });
  try { await assertRateLimit("image-source:" + user.id, 100, 60_000); }
  catch { return new Response(null, { status: 429, headers }); }

  const lang = await getInterfaceLocale();
  if (params.has("id")) {
    const id = Number(params.get("id"));
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) return new Response(null, { status: 400, headers });
    const ref = await prisma.libraryReference.findFirst({
      where: { id, ...published },
      select: { id: true, workId: true, containerId: true, canonicalTitle: true, slug: true,
        translations: { where: { language: lang }, select: { displayTitle: true }, take: 1 } }
    });
    if (!ref) return Response.json({ allowed: true }, { headers });
    const pages = await publishedCitationPages(prisma, pageSources(ref));
    return Response.json({ allowed: true, book: {
      id, title: ref.translations[0]?.displayTitle || ref.canonicalTitle,
      href: "/library/references/" + ref.slug,
      pages: pages.flatMap(page => {
        const t = page.translations.find(item => item.language === lang) ?? page.translations[0];
        return t ? [{ id: page.id, title: t.title,
          href: "/library/references/" + page.reference.slug + "?" + new URLSearchParams({ lang: t.language, part: page.key })
        }] : [];
      })
    } }, { headers });
  }

  const results = await prisma.$queryRaw(Prisma.sql`
    SELECT r.id, COALESCE(NULLIF(t."displayTitle", ''), r."canonicalTitle") AS title,
      concat_ws(' · ', r.authors, r.edition, r.year::text) AS info
    FROM "LibraryReference" r
    LEFT JOIN "LibraryReferenceTranslation" t ON r.id = t."referenceId" AND t.language = ${lang}
    WHERE r.status = 'PUBLISHED' AND r.searchable AND r."mergedIntoId" IS NULL AND ${referenceMatchSql(query)}
    ORDER BY lower(r."canonicalTitle") = lower(${query}) DESC, title, r.id LIMIT 12`);
  return Response.json({ allowed: true, results }, { headers });
}
