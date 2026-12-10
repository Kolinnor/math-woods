-- Last signed-in activity, so that users active in the last 24 hours can be counted
-- even after they log out (logging out deletes the session).
ALTER TABLE "User" ADD COLUMN "lastActiveAt" TIMESTAMP(3);
CREATE INDEX "User_lastActiveAt_idx" ON "User"("lastActiveAt");

UPDATE "User" u
SET "lastActiveAt" = s."lastSeenAt"
FROM (SELECT "userId", MAX("lastSeenAt") AS "lastSeenAt" FROM "Session" GROUP BY "userId") s
WHERE s."userId" = u.id;
