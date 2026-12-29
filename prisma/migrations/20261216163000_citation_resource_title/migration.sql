-- A contributor can identify a video or page even before it has a catalogue entry.
ALTER TABLE "ProblemLibraryReference" ADD COLUMN "resourceTitle" TEXT;
ALTER TABLE "ConceptLibraryReference" ADD COLUMN "resourceTitle" TEXT;
