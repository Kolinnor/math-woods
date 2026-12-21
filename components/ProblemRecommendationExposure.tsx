"use client";

import { useEffect } from "react";

/** Records that the reader opened the problem; "recommended" also counts it for the recommendation model. */
export function ProblemRecommendationExposure({ problemId, recommended = false }: { problemId: number; recommended?: boolean }) {
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/problems/${problemId}/recommendation-exposure${recommended ? "?recommended=1" : ""}`, {
      method: "POST",
      signal: controller.signal
    }).catch(() => undefined);
    return () => controller.abort();
  }, [problemId, recommended]);

  return null;
}
