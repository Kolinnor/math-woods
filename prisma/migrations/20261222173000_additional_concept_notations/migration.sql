-- Optional inline LaTeX for a page's own links, keyed by concept slug.
ALTER TABLE "Problem" ADD COLUMN "additionalConceptNotations" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Concept" ADD COLUMN "additionalConceptNotations" JSONB NOT NULL DEFAULT '{}';
