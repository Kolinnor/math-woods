import { Prisma } from "@prisma/client";
import { CONTRIBUTION_TASK_KEYS, type ContributionTaskKey } from "./contribution-tasks.ts";

type DB = Pick<Prisma.TransactionClient, "$queryRaw" | "concept" | "problem">;
const sql = Prisma.sql;
const concepts = sql`SELECT * FROM "Concept" WHERE status <> 'MISSING'`;
const problems = sql`SELECT * FROM "Problem" WHERE listed AND status = 'PUBLISHED'`;
const exercises = sql`${problems} AND "isExercise"`;

// Only static SQL fragments are composed here. The dashboard, list, random page and
// daily progress all use the same eligibility rules, including translation groups.
const definitions = {
  "stub-concepts": [concepts, sql`status = 'STUB'`],
  "usable-concepts": [concepts, sql`status = 'USABLE'`],
  "edited-concepts": [concepts, sql`"needsReviewAfterEdit"`],
  "concepts-without-examples": [concepts, sql`"bodyMarkdown" !~* ${"(^|\\n)#{1,6}[ \\t]+(examples?|exemples?)([[:space:]]|$)"}`],
  "concepts-without-exercises": [concepts, sql`NOT EXISTS (SELECT 1 FROM "ConceptExercise" WHERE "conceptId" = p.id)`],
  "concepts-without-references": [concepts, sql`NOT EXISTS (SELECT 1 FROM "ConceptReference" WHERE "conceptId" = p.id)`],
  "unreviewed-problems": [problems, sql`"qualityStatus" = 'UNREVIEWED'`],
  "needs-work-problems": [problems, sql`"qualityStatus" = 'NEEDS_WORK'`],
  "exercises-without-concepts": [exercises, sql`NOT EXISTS (SELECT 1 FROM "ConceptExercise" WHERE "problemId" = p.id)`],
  "problems-missing-fr": [problems, "fr"],
  "problems-missing-en": [problems, "en"],
  "concepts-missing-fr": [concepts, "fr"],
  "concepts-missing-en": [concepts, "en"]
} as const satisfies Record<ContributionTaskKey, readonly [Prisma.Sql, Prisma.Sql | "fr" | "en"]>;

function candidates(task: ContributionTaskKey) {
  const [scope, filter] = definitions[task];
  if (typeof filter !== "string") {
    return sql`SELECT id, slug, title, id::text AS key FROM (${scope}) p WHERE ${filter}`;
  }
  // Prefer the other interface language as the source, with one row per untranslated group.
  return sql`SELECT DISTINCT ON (p."translationGroupId") p.id, p.slug, p.title, p."translationGroupId" AS key
    FROM (${scope}) p
    WHERE NOT EXISTS (SELECT 1 FROM (${scope}) translated
      WHERE translated."translationGroupId" = p."translationGroupId" AND translated.language = ${filter})
    ORDER BY p."translationGroupId", (p.language = ${filter === "fr" ? "en" : "fr"}) DESC, p.id`;
}

export function contributionItemHref(task: ContributionTaskKey, slug: string) {
  const [scope, filter] = definitions[task];
  const base = `/${scope === concepts ? "concepts" : "problems"}/${slug}`;
  return typeof filter === "string" ? `${base}/translate?language=${filter}&task=${task}` : base;
}

export async function contributionTaskCounts(db: DB) {
  const queries = CONTRIBUTION_TASK_KEYS.map(task => {
    const [scope, filter] = definitions[task];
    const total = typeof filter === "string" ? sql`count(DISTINCT "translationGroupId")` : sql`count(*)`;
    const remaining = typeof filter === "string"
      ? sql`${total} - count(DISTINCT "translationGroupId") FILTER (WHERE language = ${filter})`
      : sql`count(*) FILTER (WHERE ${filter})`;
    return sql`SELECT ${task}::text AS task, ${total}::int AS total, (${remaining})::int AS remaining FROM (${scope}) p`;
  });
  const rows = await db.$queryRaw<{ task: ContributionTaskKey; total: number; remaining: number }[]>(
    Prisma.join(queries, " UNION ALL ")
  );
  return new Map(rows.map(row => [row.task, row]));
}

export async function contributionTaskKeys(db: DB, task: ContributionTaskKey) {
  const rows = await db.$queryRaw<{ key: string }[]>`SELECT key FROM (${candidates(task)}) eligible`;
  return rows.map(row => row.key);
}

// Count the intersection in PostgreSQL so the public contribution pages never
// need to load the full starting set or the current queue into application memory.
export async function contributionTaskProgress(db: DB, dateKey: string, task: ContributionTaskKey) {
  const [row] = await db.$queryRaw<{ total: number; remaining: number }[]>`
    SELECT cardinality(d."initialItems") AS total, (
      SELECT count(*)::int FROM (
        SELECT unnest(d."initialItems")
        INTERSECT
        SELECT key FROM (${candidates(task)}) eligible
      ) pending
    ) AS remaining
    FROM "DailyContentTask" d WHERE d."dateKey" = ${dateKey}`;
  return row?.total ? { task, total: row.total, done: row.total - row.remaining } : null;
}

export async function randomContributionItem(db: DB, task: ContributionTaskKey, previousSlug?: string) {
  const [item] = await db.$queryRaw<{ slug: string }[]>`
    SELECT slug FROM (${candidates(task)}) eligible
    ORDER BY (slug = ${previousSlug ?? ""}), random() LIMIT 1`;
  return item && { slug: item.slug, href: contributionItemHref(task, item.slug) };
}

const PAGE_SIZE = 12;
const owner = { select: { username: true, displayName: true, avatarUrl: true, avatarBackground: true } };
const preview = { id: true, title: true, language: true, slug: true, bodyHtml: true } as const;

export async function contributionTaskPage(db: DB, task: ContributionTaskKey, requestedPage: number) {
  const eligible = candidates(task);
  const [{ count }] = await db.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count FROM (${eligible}) p`;
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(totalPages, Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1);
  // Sort just the matching IDs. Only the displayed page loads statements and authors.
  const window = await db.$queryRaw<{ id: number }[]>`
    SELECT id FROM (${eligible}) p ORDER BY title, id LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
  const id = { in: window.map(item => item.id) };
  const rows = definitions[task][0] === concepts
    ? (await db.concept.findMany({ where: { id, status: { not: "MISSING" } }, select: { ...preview, createdBy: owner } }))
      .map(row => ({ ...row, owner: row.createdBy }))
    : (await db.problem.findMany({ where: { id, listed: true, status: "PUBLISHED" }, select: { ...preview, author: owner } }))
      .map(row => ({ ...row, owner: row.author }));
  const items = window.flatMap(({ id }) => {
    const row = rows.find(item => item.id === id);
    return row ? [{ ...row, href: contributionItemHref(task, row.slug) }] : [];
  });
  return { items, count, page, totalPages };
}
