import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { isVerifiedContributor } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { assertRateLimit } from "@/lib/rate-limit";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { referenceMatchSql } from "@/lib/reference-search";
import { citationSources, matchingResource } from "@/lib/citation-resources-db";
import { KNOWN_REFERENCE_SLUGS, type CatalogueResult } from "@/lib/citation-resources";
import { MAX_PROBLEM_CITATIONS } from "@/lib/problem-citations";

async function checkContributor() {
  const user = await getCurrentUser();
  if (!user || !isVerifiedContributor(user)) return NextResponse.json({ error: "Sign in to search references." }, { status: 403 });
  try { await assertRateLimit(`reference-search:${user.id}`, 90, 60_000); }
  catch { return NextResponse.json({ error: "Too many searches. Please try again shortly." }, { status: 429 }); }
}

// Keep pasted URLs out of request paths. Never fetch the URL or expose draft catalogue records.
export async function POST(request: Request) {
  const error = await checkContributor();
  if (error) return error;
  const body = await request.json().catch(() => null);
  const headers = { "Cache-Control": "private, no-store" };
  if (Array.isArray(body?.ids) && body.ids.length <= MAX_PROBLEM_CITATIONS &&
    body.ids.every((id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647)) {
    return NextResponse.json(await citationSources(prisma, body.ids), { headers });
  }
  if (typeof body?.url === "string" && body.url.length <= 2000) {
    const match = await matchingResource(prisma, body.url, await getInterfaceLocale());
    return NextResponse.json({ match }, { headers });
  }
  return NextResponse.json({ error: "Invalid reference search." }, { status: 400 });
}

export async function GET(request: Request) {
  const error = await checkContributor();
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 120);
  const workId = params.has("workId") ? Number(params.get("workId")) : null;
  const worksOnly = params.get("worksOnly") === "1";
  const known = params.get("known") === "1";
  if (workId !== null && (!Number.isSafeInteger(workId) || workId < 1)) return NextResponse.json({ error: "Invalid work." }, { status: 400 });
  if (workId === null && !known && query.length < 2) return NextResponse.json({ references: [], more: false });
  if (workId !== null && !await prisma.libraryReference.findFirst({ where: { id: workId, status: "PUBLISHED", searchable: true, mergedIntoId: null }, select: { id: true } })) return NextResponse.json({ references: [], more: false });
  const offset = Math.min(1000, Math.max(0, Number.parseInt(params.get("offset") ?? "0", 10) || 0));
  const match = known ? Prisma.sql`r.slug IN (${Prisma.join(KNOWN_REFERENCE_SLUGS)})` : workId ? Prisma.sql`TRUE` : referenceMatchSql(query, { includeEditions: true });
  const locale = await getInterfaceLocale();
  const references = await prisma.$queryRaw<CatalogueResult[]>(Prisma.sql`
    SELECT r.id, r."referenceType", COALESCE((SELECT NULLIF(t."displayTitle", '') FROM "LibraryReferenceTranslation" t WHERE t."referenceId" = r.id AND t.language = ${locale} LIMIT 1), r."canonicalTitle") AS title, r.authors, r.publisher, r.year, r.url, r.edition, r.volume, r.translator,
      (SELECT c."canonicalTitle" FROM "LibraryReference" c WHERE c.id = r."containerId"
        AND c.status = 'PUBLISHED' AND c.searchable AND c."mergedIntoId" IS NULL) AS "containerTitle",
      (SELECT count(*)::int FROM "LibraryReference" e WHERE e."workId" = r.id AND e.status = 'PUBLISHED' AND e.searchable AND e."mergedIntoId" IS NULL) AS "editionCount"
    FROM "LibraryReference" r
    WHERE r.status = 'PUBLISHED' AND r.searchable AND r."mergedIntoId" IS NULL
      AND ${workId ? Prisma.sql`r."workId" = ${workId}` : worksOnly ? Prisma.sql`r."workId" IS NULL AND r."referenceType" = 'BOOK'` : Prisma.sql`(r."workId" IS NULL OR NOT EXISTS (SELECT 1 FROM "LibraryReference" p WHERE p.id = r."workId" AND p.status = 'PUBLISHED' AND p.searchable AND p."mergedIntoId" IS NULL))`}
      AND ${match}
    ORDER BY CASE WHEN lower(r."canonicalTitle") = lower(${query}) THEN 0 ELSE 1 END, r."canonicalTitle", r.id
    LIMIT 11 OFFSET ${offset}`);
  return NextResponse.json({ references: references.slice(0, 10), more: references.length > 10 }, { headers: { "Cache-Control": "private, no-store" } });
}
