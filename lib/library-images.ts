import "server-only";
import { prisma } from "@/lib/db";

export type CatalogueImage = {
  kind: "mathematicians" | "references" | "history";
  slug: string;
  title: string;
  src: string;
  details: string | null;
  imageAlt: string | null;
  imageCredit: string | null;
  imageCreditUrl: string | null;
  imageLicense: string | null;
};

// Select only editorial images of published library entries. Never enumerate
// storage objects: the bucket also contains private attachments and drafts.
export async function libraryImages(locale: "fr" | "en", kind: string, search: string, page: number) {
  const size = IMAGES_PER_PAGE;
  return prisma.$queryRaw<(CatalogueImage & { total: number })[]>`
    WITH images AS (
      SELECT 'mathematicians' AS kind, m.slug, m."portraitUrl" AS src,
        COALESCE(t."displayName", m.name) AS title, m."portraitDetails" AS details,
        m."imageAlt", CASE WHEN m."portraitDetails" IS NULL THEN m."imageCredit" END AS "imageCredit",
        CASE WHEN m."portraitDetails" IS NULL THEN m."imageCreditUrl" END AS "imageCreditUrl",
        CASE WHEN m."portraitDetails" IS NULL THEN m."imageLicense" END AS "imageLicense", m.name AS original
      FROM "Mathematician" m
      LEFT JOIN "MathematicianTranslation" t ON t."mathematicianId" = m.id AND t.language = ${locale}
      WHERE m.status = 'PUBLISHED' AND m."portraitUrl" IS NOT NULL
      UNION ALL
      SELECT 'references', r.slug, r."iconUrl", COALESCE(t."displayTitle", r."canonicalTitle"), NULL,
        r."imageAlt", r."imageCredit", r."imageCreditUrl", r."imageLicense", r."canonicalTitle"
      FROM "LibraryReference" r
      LEFT JOIN "LibraryReferenceTranslation" t ON t."referenceId" = r.id AND t.language = ${locale}
      WHERE r.status = 'PUBLISHED' AND r.searchable AND r."mergedIntoId" IS NULL AND r."iconUrl" IS NOT NULL
      UNION ALL
      SELECT 'history', h.slug, h."imageUrl", t.title, NULL,
        h."imageAlt", h."imageCredit", h."imageCreditUrl", h."imageLicense", NULL
      FROM "HistoryMilestone" h
      JOIN LATERAL (
        SELECT title FROM "HistoryMilestoneTranslation"
        WHERE "milestoneId" = h.id ORDER BY (language = ${locale}) DESC, id LIMIT 1
      ) t ON true
      WHERE h.status = 'PUBLISHED' AND h."imageUrl" IS NOT NULL
    )
    SELECT kind, slug, src, title, details, "imageAlt", "imageCredit", "imageCreditUrl", "imageLicense",
      (COUNT(*) OVER())::int AS total FROM images
    WHERE src ~* '^https?://' AND (${kind} = '' OR kind = ${kind})
      AND strpos(lower(concat_ws(' ', title, original, "imageAlt", "imageCredit", details, "imageLicense")), lower(${search})) > 0
    ORDER BY lower(title), kind, slug LIMIT ${size} OFFSET ${(page - 1) * size}
  `;
}

export const IMAGES_PER_PAGE = 18;
