-- CreateTable
CREATE TABLE "ExplorationProgress" (
    "userId" INTEGER NOT NULL,
    "articleId" INTEGER NOT NULL,
    "stepId" TEXT,
    "completedStepIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExplorationProgress_pkey" PRIMARY KEY ("userId","articleId")
);

-- CreateIndex
CREATE INDEX "ExplorationProgress_articleId_idx" ON "ExplorationProgress"("articleId");

-- AddForeignKey
ALTER TABLE "ExplorationProgress" ADD CONSTRAINT "ExplorationProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExplorationProgress" ADD CONSTRAINT "ExplorationProgress_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "ExplorationArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
