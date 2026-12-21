import { Prisma } from "@prisma/client";
import { domainCodeAliases } from "./domains.ts";
import { ACTIVE_CONTENT_LANGUAGES } from "./languages.ts";

type DB = Pick<Prisma.TransactionClient, "$queryRaw">;

// Classification is shared by translations. Never overwrite a specific domain
// on a sibling, including legacy rows with the coarse OTHER enum.
const otherCodes = Prisma.join(domainCodeAliases("other"));
const visible = Prisma.sql`status <> 'MISSING' AND language IN (${Prisma.join(ACTIVE_CONTENT_LANGUAGES.map(item => item.code))})`;
const eligible = Prisma.sql`
  SELECT "translationGroupId" FROM "Concept"
  GROUP BY "translationGroupId"
  HAVING bool_or(${visible})
    AND bool_and("domainCode" IN (${otherCodes}) AND "domainCodes" <@ ARRAY[${otherCodes}]::text[])`;

export async function conceptsToClassifyCount(db: DB) {
  const [result] = await db.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM (${eligible}) groups_to_classify`;
  return result.count;
}

type ClassificationItem = {
  id: number;
  slug: string;
  title: string;
  language: string;
  bodyHtml: string;
  updatedAt: Date;
  incoming: number;
};

export async function conceptsToClassifyPage(db: DB, language: string, requestedPage: number) {
  const size = 20;
  const count = await conceptsToClassifyCount(db);
  const totalPages = Math.max(1, Math.ceil(count / size));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, totalPages) : 1;
  // Rank all translations together, then fetch the excerpt only for the displayed page.
  const items = await db.$queryRaw<ClassificationItem[]>`
    WITH ranked AS (
      SELECT coalesce(min(c.id) FILTER (WHERE c.language = ${language}), min(c.id)) AS id,
             count(l."targetSlug")::int AS incoming
      FROM (${eligible}) families
      JOIN "Concept" c USING ("translationGroupId")
      LEFT JOIN "InternalLink" l ON l."targetSlug" = c.slug AND l."exists" AND l."targetType" = 'CONCEPT'
      WHERE ${visible}
      GROUP BY c."translationGroupId"
      ORDER BY incoming DESC, id
      LIMIT ${size} OFFSET ${(page - 1) * size}
    )
    SELECT c.id, c.slug, c.language, c.title, c."bodyHtml", c."updatedAt", ranked.incoming
    FROM ranked JOIN "Concept" c USING (id)
    ORDER BY ranked.incoming DESC, c.id`;
  return { items, count, page, totalPages };
}
