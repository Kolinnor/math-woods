ALTER TABLE "ProblemHint" ADD COLUMN "solutionGroupId" TEXT;

-- The original sliding-window hint was posted on the problem itself.
-- Limit the correction to the reviewed example, without inferring other links by author.
UPDATE "ProblemHint" AS h
SET "solutionGroupId" = s."translationGroupId"
FROM "Problem" AS p
JOIN "ProblemProof" AS s ON s."problemId" = p.id
WHERE p.slug = 'poteaux-pourris' AND h."problemId" = p.id
  AND h.id = 140 AND s.id = 245 AND h."proofId" IS NULL
  AND h."authorId" = s."authorId"
  AND h."bodyMarkdown" LIKE '%glisser%' AND s."bodyMarkdown" LIKE '%I_m%';
