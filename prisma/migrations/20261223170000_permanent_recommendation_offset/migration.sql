-- Keep existing account preferences. A click now stores the entire shift on the account.
ALTER TABLE "User"
  DROP CONSTRAINT "User_recommendationDifficultyOffset_check",
  ADD CONSTRAINT "User_recommendationDifficultyOffset_check"
    CHECK ("recommendationDifficultyOffset" BETWEEN -88 AND 88);
