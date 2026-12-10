ALTER TYPE "RecommendationEventType" ADD VALUE IF NOT EXISTS 'SHOWN';

CREATE TABLE "RecommendationBatch" (
  "id" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "userId" INTEGER NOT NULL,
  "language" TEXT NOT NULL,
  "dateKey" VARCHAR(10) NOT NULL,
  "modelVersion" INTEGER NOT NULL,
  "problemIds" INTEGER[] NOT NULL,
  "selectionReasons" TEXT[] NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecommendationBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RecommendationBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RecommendationBatch_requestKey_key" ON "RecommendationBatch"("requestKey");
CREATE INDEX "RecommendationBatch_userId_language_dateKey_createdAt_idx" ON "RecommendationBatch"("userId", "language", "dateKey", "createdAt");
