-- Per-reference citation presentation: link prompt, messages and "Who is …?" link.
ALTER TABLE "LibraryReference" ADD COLUMN "askCitationLink" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LibraryReference" ADD COLUMN "aboutUrl" TEXT;
ALTER TABLE "LibraryReferenceTranslation" ADD COLUMN "citationLinkPrompt" TEXT;
ALTER TABLE "LibraryReferenceTranslation" ADD COLUMN "citationLinkLabel" TEXT;
ALTER TABLE "LibraryReferenceTranslation" ADD COLUMN "aboutLabel" TEXT;

-- Phil Caldero's channel: ask for the video and link "Who is Phil Caldero?" to the channel.
UPDATE "LibraryReference"
SET "askCitationLink" = true, "aboutUrl" = "url"
WHERE "slug" = 'phil-caldero' AND "referenceType" = 'CHANNEL' AND "url" IS NOT NULL;
