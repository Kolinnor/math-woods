-- Keep problem posts, solution comments and concept posts in separate vote/report namespaces.
ALTER TYPE "TargetType" ADD VALUE 'PROOF_COMMENT';
ALTER TYPE "TargetType" ADD VALUE 'CONCEPT_TALK_POST';

-- Old messages have no token. A retry of the same submission cannot create another row.
ALTER TABLE "DiscussionPost" ADD COLUMN "submissionKey" TEXT;
CREATE UNIQUE INDEX "DiscussionPost_submissionKey_key" ON "DiscussionPost"("submissionKey");
ALTER TABLE "ProofComment" ADD COLUMN "submissionKey" TEXT;
CREATE UNIQUE INDEX "ProofComment_submissionKey_key" ON "ProofComment"("submissionKey");
ALTER TABLE "ConceptTalkPost" ADD COLUMN "submissionKey" TEXT;
CREATE UNIQUE INDEX "ConceptTalkPost_submissionKey_key" ON "ConceptTalkPost"("submissionKey");
