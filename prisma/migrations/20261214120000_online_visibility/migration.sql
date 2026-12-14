ALTER TABLE "User" ADD COLUMN "hideOnlineFromNonFriends" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Session_lastSeenAt_idx" ON "Session"("lastSeenAt");
