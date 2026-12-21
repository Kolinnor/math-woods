ALTER TYPE "NotificationType" ADD VALUE 'CONCEPT_REVIEWED';

ALTER TABLE "Problem" ADD COLUMN "reviewedAt" TIMESTAMP(3);

-- Use the first review in the current run of reviewed revisions. Reviewing
-- an edit should not push the same problem back to the top of the list.
UPDATE "Problem" AS p
SET "reviewedAt" = COALESCE(
  (
    SELECT MIN(r."createdAt")
    FROM "PageRevision" AS r
    WHERE r."pageType" = 'PROBLEM'
      AND r."pageId" = p."id"
      AND r."editSummary" = 'Problem reviewed'
      AND r."id" > COALESCE((
        SELECT MAX(d."id")
        FROM "PageRevision" AS d
        WHERE d."pageType" = 'PROBLEM'
          AND d."pageId" = p."id"
          AND d."problemSnapshot"->>'qualityStatus' IN ('UNREVIEWED', 'NEEDS_WORK')
      ), 0)
  ),
  p."createdAt"
)
WHERE p."qualityStatus" = 'REVIEWED';

CREATE INDEX "Problem_status_reviewedAt_idx" ON "Problem"("status", "reviewedAt");
