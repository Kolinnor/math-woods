CREATE TABLE "DailyPageTraffic" (
  "day" TEXT NOT NULL,
  "pageLoads" INTEGER NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DailyPageTraffic_pkey" PRIMARY KEY ("day"),
  CONSTRAINT "DailyPageTraffic_count" CHECK ("pageLoads" >= 0)
);
