-- No text, attribution, link or historical snapshot is rewritten.
BEGIN;
ALTER TABLE "LibraryReference"
  ADD COLUMN "collectionTitle" TEXT,
  ADD COLUMN "containerId" INTEGER REFERENCES "LibraryReference"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "LibraryReference_containerId_idx" ON "LibraryReference"("containerId");
CREATE INDEX "LibraryReference_collectionTitle_idx" ON "LibraryReference"("collectionTitle");

CREATE TABLE "LibraryReferencePage" (
  "id" SERIAL PRIMARY KEY,
  "referenceId" INTEGER NOT NULL REFERENCES "LibraryReference"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "key" TEXT NOT NULL
);
CREATE UNIQUE INDEX "LibraryReferencePage_referenceId_key_key" ON "LibraryReferencePage"("referenceId", "key");

CREATE TABLE "LibraryReferencePageTranslation" (
  "pageId" INTEGER NOT NULL REFERENCES "LibraryReferencePage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "language" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "markdown" TEXT NOT NULL,
  "html" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY ("pageId", "language")
);
ALTER TABLE "LibraryReferencePresentationRevision"
  ADD COLUMN "pageId" INTEGER REFERENCES "LibraryReferencePage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD COLUMN "title" TEXT, ADD COLUMN "previousTitle" TEXT;
CREATE INDEX "LibraryReferencePresentationRevision_pageId_language_id_idx"
  ON "LibraryReferencePresentationRevision"("pageId", "language", "id");

-- Identity remains (problemId or conceptId, citationKey), including for multiple passages.
ALTER TABLE "ProblemLibraryReference"
  ADD COLUMN "pageId" INTEGER REFERENCES "LibraryReferencePage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ProblemLibraryReference_pageId_idx" ON "ProblemLibraryReference"("pageId");
DROP INDEX "ProblemLibraryReference_problemId_referenceId_key";
ALTER TABLE "ConceptLibraryReference"
  ADD COLUMN "pageId" INTEGER REFERENCES "LibraryReferencePage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ConceptLibraryReference_pageId_idx" ON "ConceptLibraryReference"("pageId");
DROP INDEX "ConceptLibraryReference_conceptId_referenceId_key";
COMMIT;
