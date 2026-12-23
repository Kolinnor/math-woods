-- Guided exercises: a problem's proof split into intermediate questions.
ALTER TABLE "Problem" ADD COLUMN "hasGuidedExercise" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "GuidedExercise" (
    "id" SERIAL NOT NULL,
    "problemId" INTEGER NOT NULL,
    "authorId" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    "introMarkdown" TEXT,
    "introHtml" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuidedExercise_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GuidedExerciseQuestion" (
    "id" SERIAL NOT NULL,
    "exerciseId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "promptMarkdown" TEXT NOT NULL,
    "promptHtml" TEXT NOT NULL,
    "hintMarkdown" TEXT,
    "hintHtml" TEXT,
    "answerMarkdown" TEXT,
    "answerHtml" TEXT,

    CONSTRAINT "GuidedExerciseQuestion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GuidedExercise_problemId_position_idx" ON "GuidedExercise"("problemId", "position");
CREATE INDEX "GuidedExercise_authorId_idx" ON "GuidedExercise"("authorId");
CREATE INDEX "GuidedExerciseQuestion_exerciseId_position_idx" ON "GuidedExerciseQuestion"("exerciseId", "position");

ALTER TABLE "GuidedExercise" ADD CONSTRAINT "GuidedExercise_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GuidedExercise" ADD CONSTRAINT "GuidedExercise_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "GuidedExerciseQuestion" ADD CONSTRAINT "GuidedExerciseQuestion_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "GuidedExercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;
