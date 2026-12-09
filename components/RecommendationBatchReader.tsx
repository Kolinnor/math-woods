"use client";
import { RecommendedProblemReader } from "@/components/RecommendedProblemReader";
import { useRecommendationBatch } from "@/components/useRecommendationBatch";
import type { ComponentProps } from "react";
import type { RecommendationBatchView } from "@/lib/recommendation-view-types";

export function RecommendationBatchReader({ initial, locale, labels }: {
  initial: RecommendationBatchView; locale: string; labels: ComponentProps<typeof RecommendedProblemReader>["labels"];
}) {
  const {batch, pending, message, refresh, copy} = useRecommendationBatch(initial, "reader", locale);
  return <RecommendedProblemReader key={batch.id} batchId={batch.id} items={batch.items} labels={labels}
    renewal={{ pending, message, refresh, label: pending ? copy.refreshing : copy.refresh }} />;
}
