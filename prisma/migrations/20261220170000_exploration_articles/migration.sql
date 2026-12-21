-- CreateTable
CREATE TABLE "ExplorationArticle" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "creationKey" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "translationGroupId" TEXT NOT NULL,
    "originalId" INTEGER,
    "authorId" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "draft" JSONB,
    "draftTitle" TEXT,
    "title" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "bodyMarkdown" TEXT NOT NULL DEFAULT '',
    "prerequisites" TEXT NOT NULL DEFAULT '',
    "citations" JSONB NOT NULL DEFAULT '[]',
    "domainCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "conceptGroups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "problemGroups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "publishedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 0,
    "reviewedById" INTEGER,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExplorationArticle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExplorationArticleRevision" (
    "articleId" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExplorationArticleRevision_pkey" PRIMARY KEY ("articleId","version")
);

-- CreateTable
CREATE TABLE "ExplorationComment" (
    "id" SERIAL NOT NULL,
    "articleId" INTEGER NOT NULL,
    "authorId" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "correction" BOOLEAN NOT NULL DEFAULT false,
    "bodyHtml" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExplorationComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_ArticleEditors" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_ArticleEditors_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_ArticleCredits" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_ArticleCredits_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_LikedArticles" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_LikedArticles_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_SavedArticles" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_SavedArticles_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExplorationArticle_slug_key" ON "ExplorationArticle"("slug");

-- CreateIndex
CREATE INDEX "ExplorationArticle_translationGroupId_language_idx" ON "ExplorationArticle"("translationGroupId", "language");

-- CreateIndex
CREATE INDEX "ExplorationArticle_hiddenAt_publishedAt_idx" ON "ExplorationArticle"("hiddenAt", "publishedAt");

-- CreateIndex
CREATE INDEX "ExplorationArticle_domainCodes_idx" ON "ExplorationArticle" USING GIN ("domainCodes");

-- CreateIndex
CREATE INDEX "ExplorationArticle_conceptGroups_idx" ON "ExplorationArticle" USING GIN ("conceptGroups");

-- CreateIndex
CREATE INDEX "ExplorationArticle_problemGroups_idx" ON "ExplorationArticle" USING GIN ("problemGroups");

-- CreateIndex
CREATE UNIQUE INDEX "ExplorationArticle_authorId_creationKey_key" ON "ExplorationArticle"("authorId", "creationKey");

-- CreateIndex
CREATE INDEX "ExplorationComment_articleId_id_idx" ON "ExplorationComment"("articleId", "id");

-- CreateIndex
CREATE INDEX "ExplorationComment_authorId_idx" ON "ExplorationComment"("authorId");

-- CreateIndex
CREATE INDEX "_ArticleEditors_B_index" ON "_ArticleEditors"("B");

-- CreateIndex
CREATE INDEX "_ArticleCredits_B_index" ON "_ArticleCredits"("B");

-- CreateIndex
CREATE INDEX "_LikedArticles_B_index" ON "_LikedArticles"("B");

-- CreateIndex
CREATE INDEX "_SavedArticles_B_index" ON "_SavedArticles"("B");

-- AddForeignKey
ALTER TABLE "ExplorationArticle" ADD CONSTRAINT "ExplorationArticle_originalId_fkey" FOREIGN KEY ("originalId") REFERENCES "ExplorationArticle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExplorationArticle" ADD CONSTRAINT "ExplorationArticle_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExplorationArticle" ADD CONSTRAINT "ExplorationArticle_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExplorationArticleRevision" ADD CONSTRAINT "ExplorationArticleRevision_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "ExplorationArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExplorationComment" ADD CONSTRAINT "ExplorationComment_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "ExplorationArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExplorationComment" ADD CONSTRAINT "ExplorationComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleEditors" ADD CONSTRAINT "_ArticleEditors_A_fkey" FOREIGN KEY ("A") REFERENCES "ExplorationArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleEditors" ADD CONSTRAINT "_ArticleEditors_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleCredits" ADD CONSTRAINT "_ArticleCredits_A_fkey" FOREIGN KEY ("A") REFERENCES "ExplorationArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleCredits" ADD CONSTRAINT "_ArticleCredits_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_LikedArticles" ADD CONSTRAINT "_LikedArticles_A_fkey" FOREIGN KEY ("A") REFERENCES "ExplorationArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_LikedArticles" ADD CONSTRAINT "_LikedArticles_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_SavedArticles" ADD CONSTRAINT "_SavedArticles_A_fkey" FOREIGN KEY ("A") REFERENCES "ExplorationArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_SavedArticles" ADD CONSTRAINT "_SavedArticles_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- An unfinished translation must not reserve the public language slot.
CREATE UNIQUE INDEX "ExplorationArticle_published_language"
ON "ExplorationArticle" ("translationGroupId", "language") WHERE "publishedAt" IS NOT NULL;
