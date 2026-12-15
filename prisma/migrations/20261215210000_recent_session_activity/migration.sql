-- Session.lastSeenAt already covers active and expired sessions. On logout or
-- revocation, preserve only the latest activity per visible account for the
-- rolling count, without copying credentials or writing on every page view.
CREATE TABLE "RecentSessionActivity" (
  "userId" INTEGER PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "lastSeenAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "RecentSessionActivity_lastSeenAt_idx" ON "RecentSessionActivity"("lastSeenAt");

CREATE FUNCTION remember_recent_session_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cutoff TIMESTAMP := (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '24 hours';
BEGIN
  DELETE FROM "RecentSessionActivity" WHERE "lastSeenAt" < cutoff;

  INSERT INTO "RecentSessionActivity" ("userId", "lastSeenAt")
  SELECT s."userId", MAX(s."lastSeenAt")
  FROM removed_sessions s JOIN "User" u ON u.id = s."userId"
  WHERE s."lastSeenAt" >= cutoff AND u."deletedAt" IS NULL AND NOT u."hideOnlineFromNonFriends"
  GROUP BY s."userId"
  ON CONFLICT ("userId") DO UPDATE SET "lastSeenAt" = EXCLUDED."lastSeenAt"
    WHERE "RecentSessionActivity"."lastSeenAt" < EXCLUDED."lastSeenAt";
  RETURN NULL;
END;
$$;

CREATE TRIGGER remember_recent_session_activity
AFTER DELETE ON "Session"
REFERENCING OLD TABLE AS removed_sessions
FOR EACH STATEMENT EXECUTE FUNCTION remember_recent_session_activity();
