import { prisma } from "@/lib/db";
import { dailyProblemDateKey, DAILY_PROBLEM_TIME_ZONE } from "@/lib/daily-problem-schedule";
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
  return value === "1" || value === "2" || value === "3" ? Number(value) : 0;
}

// Prisma stores UTC timestamps without a time zone. Compute the local midnights
// in Postgres so a change of clocks also changes the Prometheus window.
async function activityRows(week: number, now: Date) {
  const zone = DAILY_PROBLEM_TIME_ZONE;
  const today = dailyProblemDateKey(now);
  return prisma.$queryRaw<ActivityRow[]>`
    WITH calendar AS (
      SELECT ${today}::date - ${week * 7}::int - n AS day FROM generate_series(0, 6) n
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
    SELECT d.day::text, extract(epoch FROM d.start_time)::int AS start, floor(extract(epoch FROM d.end_time))::int AS end,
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
    FROM days d LEFT JOIN events e ON e.stamp >= d.start_time AT TIME ZONE 'UTC'
                                AND e.stamp < d.end_time AT TIME ZONE 'UTC'
    GROUP BY GROUPING SETS ((d.day, d.start_time, d.end_time), ())
    ORDER BY d.day DESC NULLS LAST
  `;
}

export async function loadActivity(week: number) {
  const rows = await activityRows(week, new Date());
  const total = rows.pop()!;
  const views = await loadDailyPageLoads(rows);
  return { days: rows.map((row, i) => ({ ...row, day: row.day!, views: views[i] })), total };
}
