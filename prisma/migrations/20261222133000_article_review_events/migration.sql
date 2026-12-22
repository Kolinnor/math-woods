-- Status changes belong to a publication and do not renumber it or its comments.
CREATE TABLE "ExplorationArticleReviewEvent" (
    "id" SERIAL PRIMARY KEY,
    "articleId" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" INTEGER REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "reviewed" BOOLEAN NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("articleId", "version") REFERENCES "ExplorationArticleRevision"("articleId", "version")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ExplorationArticleReviewEvent_articleId_version_id_idx"
    ON "ExplorationArticleReviewEvent"("articleId", "version", "id");

-- Existing reviews were reset at each publication. Their date was never stored.
INSERT INTO "ExplorationArticleReviewEvent" ("articleId", "version", "actorId", "reviewed", "createdAt")
SELECT "id", "revision", "reviewedById", true, NULL
FROM "ExplorationArticle"
WHERE "reviewedById" IS NOT NULL AND "publishedAt" IS NOT NULL;
