-- Project the two small WebP thumbnails alongside the corresponding titles.
ALTER TABLE "ExplorationArticle"
    ADD COLUMN "draftThumbnail" TEXT,
    ADD COLUMN "thumbnail" TEXT;
