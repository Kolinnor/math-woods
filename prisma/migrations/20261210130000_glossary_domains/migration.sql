-- A notation can have one meaning per subdomain.
ALTER TABLE "GlossaryEntry" ADD COLUMN "domainCode" TEXT NOT NULL DEFAULT 'other';
DROP INDEX "GlossaryEntry_latex_key";
CREATE UNIQUE INDEX "GlossaryEntry_latex_domainCode_key" ON "GlossaryEntry"("latex", "domainCode");
