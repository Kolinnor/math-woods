CREATE TABLE "GlossaryEntry" (
    "id" SERIAL NOT NULL,
    "latex" TEXT NOT NULL,
    "meaningFr" TEXT NOT NULL,
    "meaningEn" TEXT NOT NULL DEFAULT '',
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GlossaryEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GlossaryEntry_latex_key" ON "GlossaryEntry"("latex");
