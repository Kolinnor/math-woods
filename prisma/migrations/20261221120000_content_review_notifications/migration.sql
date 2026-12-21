ALTER TYPE "NotificationType" ADD VALUE 'CONTENT_REVIEWED';

ALTER TABLE "Problem" ADD COLUMN "reviewedAt" TIMESTAMP(3);

-- Existing reviewed problems: use their first "Problem reviewed" revision,
-- falling back to the creation date when no such revision exists.
UPDATE "Problem" AS p
SET "reviewedAt" = COALESCE(
  (
    SELECT MIN(r."createdAt")
    FROM "PageRevision" AS r
    WHERE r."pageType" = 'PROBLEM'
      AND r."pageId" = p."id"
      AND r."editSummary" = 'Problem reviewed'
  ),
  p."createdAt"
)
WHERE p."qualityStatus" = 'REVIEWED';

CREATE INDEX "Problem_status_reviewedAt_idx" ON "Problem"("status", "reviewedAt");
