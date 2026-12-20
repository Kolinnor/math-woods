ALTER TABLE "User"
  ADD COLUMN "recommendationDifficultyOffset" INTEGER NOT NULL DEFAULT 0
    CHECK ("recommendationDifficultyOffset" BETWEEN -10 AND 10),
  ADD COLUMN "recommendationPreferenceVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "RecommendationBatch"
  ADD COLUMN "preferenceVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "difficultyBoost" INTEGER NOT NULL DEFAULT 0
    CHECK ("difficultyBoost" IN (-10, 0, 10));
