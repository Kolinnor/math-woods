CREATE TYPE "QuoteAttribution" AS ENUM ('ATTESTED', 'ATTRIBUTED', 'UNCERTAIN', 'ANONYMOUS');

ALTER TABLE "Quote"
  ADD COLUMN "attribution" "QuoteAttribution" NOT NULL DEFAULT 'ATTRIBUTED',
  ADD COLUMN "dateLabel" TEXT,
  ADD COLUMN "passage" TEXT,
  ADD COLUMN "mathematicianId" INTEGER REFERENCES "Mathematician"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "referenceId" INTEGER REFERENCES "LibraryReference"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "homeEligible" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Quote_language_homeEligible_archivedAt_idx" ON "Quote"("language","homeEligible","archivedAt");
CREATE INDEX "Quote_mathematicianId_idx" ON "Quote"("mathematicianId");
CREATE INDEX "Quote_referenceId_idx" ON "Quote"("referenceId");

CREATE TABLE "QuoteDay" (
  "language" TEXT NOT NULL,
  "dateKey" TEXT NOT NULL,
  "quoteId" INTEGER NOT NULL REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "QuoteDay_pkey" PRIMARY KEY ("language", "dateKey")
);
CREATE INDEX "QuoteDay_quoteId_dateKey_idx" ON "QuoteDay"("quoteId","dateKey");
