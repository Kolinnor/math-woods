"use server";

import { getCurrentUser, requireUser } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import type { RecommendationDifficultyChange } from "@/lib/recommendations";
import { prisma } from "@/lib/db";
import { assertRateLimit } from "@/lib/rate-limit";
import { recommendationsForUser } from "@/lib/recommendation-engine";
import { recommendationBatchView } from "@/lib/recommendation-presentation";
import { recordRecommendationEvent } from "@/lib/recommendation-events";
import { RECOMMENDABLE_PROBLEM_WHERE } from "@/lib/problem-recommendation-eligibility";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { isActiveContentLanguage } from "@/lib/languages";
import type { RecommendationViewMode } from "@/lib/recommendation-view-types";

export async function loadRecommendationBatchAction(input: {
  language: string; batchId?: string; refreshKey?: string; mode: RecommendationViewMode; change?: RecommendationDifficultyChange;
}) {
  const user = await requireUser();
  if (!input || typeof input.language !== "string" || !isActiveContentLanguage(input.language) || !["reader", "cards"].includes(input.mode)
    || (input.change !== undefined && (input.mode !== "reader" || !input.batchId || !input.refreshKey
      || !["easier", "harder", "automatic"].includes(input.change)))
    || (input.batchId !== undefined && (typeof input.batchId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(input.batchId)))
    || (input.refreshKey !== undefined && (typeof input.refreshKey !== "string" || !/^[a-zA-Z0-9_-]{16,100}$/.test(input.refreshKey)))) throw new Error("Invalid selection.");
  await assertRateLimit(`recommendation-batch:${user.id}`, 30, 60_000);
  if (input.refreshKey) await assertRateLimit(`recommendation-refresh:${user.id}`, 12, 60_000);
  const { language, batchId, refreshKey, mode, change } = input;
  const data = await recommendationsForUser(user.id, 5, language, { batchId, refreshKey, change });
  if (change) revalidatePath("/");
  return recommendationBatchView(data, await getInterfaceLocale(), mode);
}

export async function markRecommendationShownAction(batchId: string, problemId: number) {
  const user = await getCurrentUser();
  if (!user || !Number.isSafeInteger(problemId) || problemId <= 0 || typeof batchId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(batchId)) return;
  await assertRateLimit(`recommendation-shown:${user.id}`, 120, 60_000);
  const batch = await prisma.recommendationBatch.findFirst({
    where: { id: batchId, userId: user.id }, select: { problemIds: true }
  });
  if (!batch?.problemIds.includes(problemId)) return;
  const problem = await prisma.problem.findFirst({
    where: { id: problemId, status: "PUBLISHED", listed: true, authorId: { not: user.id }, ...RECOMMENDABLE_PROBLEM_WHERE },
    select: { id: true, translationGroupId: true }
  });
  if (problem) await recordRecommendationEvent({ userId: user.id, eventType: "SHOWN", problem });
}
