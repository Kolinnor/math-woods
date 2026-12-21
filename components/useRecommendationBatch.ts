"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadRecommendationBatchAction } from "@/lib/actions/recommendation-batch-actions";
import type { RecommendationDifficultyChange } from "@/lib/recommendations";
import { recommendationRotationCopy, type RecommendationBatchView, type RecommendationViewMode } from "@/lib/recommendation-view-types";

const PARAM = "recommendationSet";
function rememberBatch(id: string) {
  const url = new URL(location.href);
  if (url.searchParams.get(PARAM) === id) return;
  url.searchParams.set(PARAM, id);
  try { history.replaceState(history.state, "", url); } catch { /* Keep renewal usable if history writes are restricted. */ }
}

export function useRecommendationBatch(initial: RecommendationBatchView, mode: RecommendationViewMode, locale: string) {
  const [batch, setBatch] = useState(initial);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const current = useRef(initial), request = useRef(0), mounted = useRef(false), busy = useRef(false);
  const copy = recommendationRotationCopy(locale);
  const load = useCallback(async (refresh: boolean, batchId?: string, change?: RecommendationDifficultyChange) => {
    if (busy.current) return;
    busy.current = true; setPending(true); setMessage("");
    const serial = ++request.current;
    try {
      const next = await loadRecommendationBatchAction({ language: initial.language, mode, batchId, change,
        ...(refresh ? { refreshKey: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}` } : {}) });
      if (!mounted.current || request.current !== serial || !next) return;
      if (refresh && (next.id === current.current.id || !next.items.length)) setMessage(copy.exhausted);
      current.current = next; setBatch(next); rememberBatch(next.id);
    } catch { if (mounted.current && request.current === serial) setMessage(copy.failed); }
    finally { if (mounted.current && request.current === serial) { busy.current = false; setPending(false); } }
  }, [initial.language, mode, copy.exhausted, copy.failed]);
  useEffect(() => {
    mounted.current = true; busy.current = false;
    const requested = new URL(location.href).searchParams.get(PARAM);
    if (requested && requested !== initial.id && /^[a-zA-Z0-9_-]{1,100}$/.test(requested)) {
      void load(false, requested);
    } else {
      current.current = initial; setBatch(initial); setPending(false); setMessage(""); rememberBatch(initial.id);
    }
    // Expiration alone should never replace a statement someone is reading.
    const renewIfExpired = () => {
      if (document.visibilityState === "visible" && Date.now() >= current.current.expiresAt) void load(false);
    };
    document.addEventListener("visibilitychange", renewIfExpired);
    window.addEventListener("pageshow", renewIfExpired);
    renewIfExpired();
    return () => {
      mounted.current = false;
      ++request.current;
      document.removeEventListener("visibilitychange", renewIfExpired);
      window.removeEventListener("pageshow", renewIfExpired);
    };
  }, [initial, load]);
  return { batch, pending, message, refresh: (change?: RecommendationDifficultyChange) => load(true, current.current.id, change), copy };
}
