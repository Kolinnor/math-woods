"use server";

import { ProblemRecommendationDismissalReason } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dailyProblemDateKey } from "@/lib/daily-problem-schedule";
import { RECOMMENDATION_MODEL_VERSION } from "@/lib/recommendations";
import { assertRateLimit } from "@/lib/rate-limit";

async function recommendationProblem(problemId: number) {
  if (!Number.isInteger(problemId) || problemId <= 0) throw new Error("Problem not found.");
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { id: true, language: true, translationGroupId: true }
  });
  if (!problem) throw new Error("Problem not found.");
  return problem;
}

export async function dismissProblemRecommendationAction(problemId: number) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`recommendation-dismiss:${user.id}`, 30, 60_000);
  const problem = await recommendationProblem(problemId);
  const now = new Date();

  await prisma.problemRecommendationExposure.upsert({
    where: {
      userId_translationGroupId: {
        userId: user.id,
        translationGroupId: problem.translationGroupId
      }
    },
    create: {
      userId: user.id,
      problemId: problem.id,
      translationGroupId: problem.translationGroupId,
      exposureCount: 0,
      firstOpenedAt: now,
      lastOpenedAt: now,
      dismissedAt: now
    },
    update: {
      problemId: problem.id,
      dismissedAt: now,
      dismissalReason: null
    }
  });

  revalidatePath("/problems");
  revalidatePath("/");
}

export async function undoProblemRecommendationDismissalAction(
  problemId: number, slot?: { batchId: string; index: number; replacementId: number }
) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`recommendation-dismiss:${user.id}`, 30, 60_000);
  const problem = await recommendationProblem(problemId);

  await prisma.$transaction(async tx => {
    const { count } = await tx.problemRecommendationExposure.updateMany({
      where: { userId: user.id, translationGroupId: problem.translationGroupId, dismissedAt: { not: null } },
      data: { dismissedAt: null, dismissalReason: null }
    });
    // Undo only the replacement still visible in this user's current-day batch.
    if (!count || !slot || typeof slot.batchId !== "string" || !Number.isSafeInteger(slot.index)
      || !Number.isSafeInteger(slot.replacementId)) return;
    const where = {
      id: slot.batchId, userId: user.id, language: problem.language,
      modelVersion: RECOMMENDATION_MODEL_VERSION, dateKey: dailyProblemDateKey()
    };
    const batch = await tx.recommendationBatch.findFirst({ where });
    if (!batch || batch.problemIds.includes(problemId) || batch.problemIds[slot.index] !== slot.replacementId) return;
    const problemIds = [...batch.problemIds];
    problemIds[slot.index] = problemId;
    const selectionReasons = [...batch.selectionReasons];
    selectionReasons[slot.index] = "ranked";
    await tx.recommendationBatch.updateMany({
      where: { ...where, problemIds: { equals: batch.problemIds } }, data: { problemIds, selectionReasons }
    });
  });

  revalidatePath("/problems");
  revalidatePath("/");
}

export async function setDismissedRecommendationReasonAction(
  problemId: number,
  reason: "TOO_HARD" | "TOO_EASY" | "LESS_LIKE_THIS" | "ALREADY_KNOWN" | "NOT_INTERESTED_IN_DOMAIN"
) {
  const user = await requireVerifiedUser();
  await assertRateLimit(`recommendation-reason:${user.id}`, 30, 60_000);
  const problem = await recommendationProblem(problemId);

  if (!Object.values(ProblemRecommendationDismissalReason).includes(reason)) {
    throw new Error("Invalid recommendation reason.");
  }
  const updated = await prisma.problemRecommendationExposure.updateMany({
    where: {
      userId: user.id,
      translationGroupId: problem.translationGroupId,
      dismissedAt: { not: null }
    },
    data: { dismissalReason: reason }
  });
  if (updated.count === 0) throw new Error("Dismissed recommendation not found.");

  revalidatePath("/problems");
  revalidatePath("/");
}
