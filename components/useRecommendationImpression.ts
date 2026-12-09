"use client";
import { useEffect, type RefObject } from "react";
import { markRecommendationShownAction } from "@/lib/actions/recommendation-batch-actions";

/** Count a visible suggestion once, never a hidden tab or a prefetched result. */
export function useRecommendationImpression(ref: RefObject<HTMLElement | null>, batchId?: string, problemId?: number) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !batchId || !problemId || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined, visible = false, sent = false;
    const update = () => {
      if (timer) clearTimeout(timer);
      if (!visible || document.visibilityState !== "visible" || sent) return;
      timer = setTimeout(() => {
        sent = true;
        void markRecommendationShownAction(batchId, problemId).catch(() => { sent = false; });
      }, 1000);
    };
    const observer = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.5); update();
    }, { threshold: [0, 0.5] });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    return () => { observer.disconnect(); if (timer) clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
  }, [ref, batchId, problemId]);
}
