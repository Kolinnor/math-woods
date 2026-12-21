ALTER TYPE "NotificationType" ADD VALUE 'DAILY_CONTENT_TASK';

CREATE TABLE "DailyContentTask" (
    "dateKey" TEXT PRIMARY KEY,
    "task" TEXT NOT NULL,
    "initialItems" TEXT[] NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
