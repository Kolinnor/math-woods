import { prisma } from "@/lib/db";
import { addDaysToDateKey, dailyProblemDateKey, DAILY_PROBLEM_TIME_ZONE, isDailyProblemDateKey } from "@/lib/daily-problem-schedule";
import { loadDailyPageLoads } from "@/lib/observability-dashboard";

export type ActivityCounts = {
  accounts: number;
  problems: number;
  concepts: number;
  solutions: number;
  hints: number;
  solves: number;
  distinctProblems: number;
  solvers: number;
  likes: number;
  problemLikes: number;
  solutionLikes: number;
  messages: number;
  reports: number;
};

type ActivityRow = ActivityCounts & { day: string | null; start: number; end: number };

export function activityWeek(value: unknown) {
  return typeof value === "string" && /^\d{1,4}$/.test(value) ? Number(value) : 0;
}

// Prisma stores UTC timestamps without a time zone. Compute the local midnights
// in Postgres so a change of clocks also changes the Prometheus window.
async function activityRows(from: string, to: string, now: Date) {
  const zone = DAILY_PROBLEM_TIME_ZONE;
  return prisma.$queryRaw<ActivityRow[]>`
    WITH calendar AS (
      SELECT ${to}::date - n AS day FROM generate_series(0, ${to}::date - ${from}::date) n
    ), days AS (
      SELECT day, day::timestamp AT TIME ZONE ${zone} AS start_time,
             LEAST((day + 1)::timestamp AT TIME ZONE ${zone}, ${now}::timestamptz) AS end_time
      FROM calendar
    ), published AS (
      SELECT id, "translationGroupId", "createdAt", "authorId" FROM "Problem"
      WHERE status = 'PUBLISHED' AND listed
    ), events(stamp, kind, member, family) AS (
      SELECT "createdAt", 'account', NULL::int, NULL::text FROM "User" WHERE "deletedAt" IS NULL
      UNION ALL SELECT min("createdAt"), 'problem', NULL, NULL FROM published GROUP BY "translationGroupId"
      UNION ALL SELECT min("createdAt"), 'concept', NULL, NULL FROM "Concept"
        WHERE status <> 'MISSING' GROUP BY "translationGroupId"
      UNION ALL SELECT min(s."createdAt"), 'solution', NULL, NULL FROM "ProblemProof" s
        JOIN published p ON p.id = s."problemId" GROUP BY s."translationGroupId"
      UNION ALL SELECT min(h."createdAt"), 'hint', NULL, NULL FROM "ProblemHint" h
        JOIN published p ON p.id = h."problemId" GROUP BY h."translationGroupId"
      -- Attempts and favorites are replicated for each translation. Deduplicate
      -- BEFORE filtering dates, including when a later translation copied a like.
      UNION ALL SELECT min(a."solvedAt"), 'solve', a."userId", p."translationGroupId"
        FROM "ProblemAttempt" a JOIN published p ON p.id = a."problemId"
        WHERE a.status = 'SOLVED' AND a."solvedAt" IS NOT NULL
        GROUP BY a."userId", p."translationGroupId"
      UNION ALL SELECT min(f."createdAt"), 'problemLike', NULL, NULL
        FROM "ProblemFavorite" f JOIN published p ON p.id = f."problemId"
        GROUP BY f."userId", p."translationGroupId" HAVING NOT bool_or(f."userId" = p."authorId")
      UNION ALL SELECT "createdAt", CASE WHEN "targetType" = 'PROOF' THEN 'solutionLike' ELSE 'like' END, NULL, NULL
        FROM "Vote" WHERE "voteType" = 'UP' AND "targetType" IN ('PROOF', 'POST', 'PROOF_COMMENT', 'CONCEPT_TALK_POST')
      UNION ALL SELECT "createdAt", 'like', NULL, NULL FROM "AnnouncementLike"
      UNION ALL SELECT "createdAt", 'like', NULL, NULL FROM "AnnouncementCommentLike"
      UNION ALL SELECT "createdAt", 'message', NULL, NULL FROM "DiscussionPost" WHERE "deletedAt" IS NULL
      UNION ALL SELECT "createdAt", 'message', NULL, NULL FROM "ProofComment" WHERE "deletedAt" IS NULL
      UNION ALL SELECT "createdAt", 'message', NULL, NULL FROM "ConceptTalkPost" WHERE "deletedAt" IS NULL
      UNION ALL SELECT "createdAt", 'message', NULL, NULL FROM "AnnouncementComment"
      UNION ALL SELECT "createdAt", 'message', NULL, NULL FROM "ExplorationComment"
      UNION ALL SELECT p."createdAt", 'message', NULL, NULL FROM "ForumPost" p
        JOIN "ForumTopic" t ON p."topicId" = t.id WHERE p."hiddenAt" IS NULL AND t."hiddenAt" IS NULL
      UNION ALL SELECT "createdAt", 'report', NULL, NULL FROM "Report"
      UNION ALL SELECT "createdAt", 'report', NULL, NULL FROM "ForumReport"
    )
    SELECT d.day::text, extract(epoch FROM d.start_time)::float8 AS start, floor(extract(epoch FROM d.end_time))::float8 AS end,
      count(*) FILTER (WHERE kind = 'account')::int AS accounts,
      count(*) FILTER (WHERE kind = 'problem')::int AS problems,
      count(*) FILTER (WHERE kind = 'concept')::int AS concepts,
      count(*) FILTER (WHERE kind = 'solution')::int AS solutions,
      count(*) FILTER (WHERE kind = 'hint')::int AS hints,
      count(*) FILTER (WHERE kind = 'solve')::int AS solves,
      count(DISTINCT family)::int AS "distinctProblems", count(DISTINCT member)::int AS solvers,
      count(*) FILTER (WHERE kind IN ('like', 'problemLike', 'solutionLike'))::int AS likes,
      count(*) FILTER (WHERE kind = 'problemLike')::int AS "problemLikes",
      count(*) FILTER (WHERE kind = 'solutionLike')::int AS "solutionLikes",
      count(*) FILTER (WHERE kind = 'message')::int AS messages,
      count(*) FILTER (WHERE kind = 'report')::int AS reports
    FROM days d LEFT JOIN events e
      ON ((e.stamp AT TIME ZONE 'UTC') AT TIME ZONE ${zone})::date = d.day
      AND e.stamp < ${now}::timestamptz AT TIME ZONE 'UTC'
    GROUP BY GROUPING SETS ((d.day, d.start_time, d.end_time), ())
    ORDER BY d.day DESC NULLS LAST
  `;
}

export type ActivitySelection = {
  week?: number;
  from?: string;
  to?: string;
  period?: string;
  offset?: string;
};

function selectedDates(input: ActivitySelection, earliest: string, today: string) {
  const valid = (value: unknown): value is string =>
    typeof value === "string" && isDailyProblemDateKey(value) && value >= earliest && value <= today;
  if (input.period === "all") return { from: earliest, to: today };
  if (valid(input.from) && valid(input.to) && input.from <= input.to) {
    return { from: input.from, to: input.to };
  }
  const end = addDaysToDateKey(today, -7 * (input.week ?? 0));
  const to = end < earliest ? today : end;
  const start = addDaysToDateKey(to, -6);
  return { from: start < earliest ? earliest : start, to };
}

export async function loadActivity(input: ActivitySelection) {
  const now = new Date();
  const today = dailyProblemDateKey(now);
  const [accounts, traffic] = await Promise.all([
    prisma.user.aggregate({ _min: { createdAt: true } }),
    prisma.dailyPageTraffic.aggregate({ _min: { day: true } })
  ]);
  const firstTraffic = traffic._min.day;
  const earliest = [
    dailyProblemDateKey(accounts._min.createdAt ?? now), firstTraffic ?? today, addDaysToDateKey(today, -27)
  ].sort()[0];
  const { from, to } = selectedDates(input, earliest, today);
  const [rows, archived] = await Promise.all([
    activityRows(from, to, now),
    prisma.dailyPageTraffic.findMany({ where: { day: { gte: from, lte: to } }, select: { day: true, pageLoads: true } })
  ]);
  const total = rows.pop()!;
  const byDay = new Map(archived.map(row => [row.day, row.pageLoads]));
  // The current day is always live. Also fill recent gaps before the first
  // archive run, without asking Prometheus for the entire history.
  const cutoff = addDaysToDateKey(today, -33);
  const recent = rows.filter(row => row.day! >= cutoff && !byDay.has(row.day!));
  const live = await loadDailyPageLoads(recent);
  recent.forEach((row, i) => {
    const count = live[i];
    if (count !== null) byDay.set(row.day!, count);
  });
  const days = rows.map(row => ({ ...row, day: row.day!, views: byDay.get(row.day!) ?? null }));
  return { days, total, earliest, firstTraffic, today, from, to };
}
