"use client";

import { Check, ChevronLeft, ChevronRight, Heart, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DifficultyBandHelp } from "@/components/Difficulty";
import { ParticleBurstZone } from "@/components/ParticleBurstZone";
import { ProblemLikePromptDialog } from "@/components/ProblemLikePromptDialog";
import { displayTypography } from "@/lib/display-typography";
import type { InProgressProblemItem, InProgressProblemPage } from "@/lib/in-progress-problems";
import { problemDifficultyTone } from "@/lib/problem-difficulty";
import type { ProblemBrowserOperation } from "@/lib/problem-browser-state";
import { PROBLEM_STATE_CHANGED_EVENT, updateProblemBrowserState, type ProblemStateChange } from "@/lib/problem-state-events";

type Mark = "solved" | "removed";
type Labels = {
  open: string; previous: string; next: string; empty: string;
  like: string; unlike: string; markSolved: string; unmarkSolved: string;
  verifyToSolve: string; remove: string; restore: string; loadingMore: string;
  updateFailed: string; retry: string;
  likePromptQuestion: string; likePromptMessage: string; likePromptClose: string;
};
const PAGE_SIZE = 10;

/** Thomas Lejeune's PR #32: a reader with reversible like, solve and remove controls. */
export function InProgressProblemReader({ initialTotal, active, labels, onTotalChange }: {
  initialTotal: number;
  active: boolean;
  labels: Labels;
  onTotalChange?: (total: number) => void;
}) {
  const router = useRouter();
  const source = useId();
  const [items, setItems] = useState<InProgressProblemItem[]>([]);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [total, setTotal] = useState(initialTotal);
  const [hasMore, setHasMore] = useState(false);
  const [serverOffset, setServerOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [likePromptItem, setLikePromptItem] = useState<InProgressProblemItem | null>(null);
  const [overflows, setOverflows] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const statementRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const marksRef = useRef(marks);
  marksRef.current = marks;
  const activeRef = useRef(active);
  activeRef.current = active;
  const pendingRef = useRef(false);
  const mutationsRef = useRef(new Set<string>());
  const loadingRef = useRef(false);
  const requestVersion = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const dirtyRef = useRef(true);
  const selectedIndex = Math.max(0, items.findIndex(item => item.translationGroupId === selectedGroup));
  const selected = items[selectedIndex] ?? null;
  const selectedMark = selected ? marks[selected.translationGroupId] : undefined;

  useEffect(() => { onTotalChange?.(total); }, [onTotalChange, total]);
  useEffect(() => { setTotal(initialTotal); }, [initialTotal]);

  const invalidateRequest = useCallback(() => {
    requestVersion.current++;
    controllerRef.current?.abort();
    loadingRef.current = false;
    setLoading(false);
  }, []);

  const applyFreshPage = useCallback((page: InProgressProblemPage) => {
    setItems(current => {
      const next = [...page.items];
      const known = new Set(next.map(item => item.translationGroupId));
      // Keep actions performed here available for undo until an actual page reload.
      current.forEach((item, index) => {
        if (marksRef.current[item.translationGroupId] && !known.has(item.translationGroupId)) {
          next.splice(Math.min(index, next.length), 0, item);
        }
      });
      return next;
    });
    setServerOffset(page.items.length);
    setHasMore(page.hasMore);
    setTotal(page.total);
    setLoaded(true);
  }, []);

  const refresh = useCallback(async () => {
    dirtyRef.current = true;
    if (mutationsRef.current.size) return;
    invalidateRequest();
    const version = requestVersion.current;
    const controller = new AbortController();
    controllerRef.current = controller;
    const showItems = activeRef.current;
    loadingRef.current = true;
    setLoading(showItems);
    try {
      if (!showItems) {
        const response = await fetch("/api/problems/in-progress?countOnly=1", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Could not load the count.");
        const page = await response.json() as { total: number };
        if (version === requestVersion.current) setTotal(page.total);
        return;
      }
      // Refresh the entire loaded prefix, including lists longer than one API page.
      const target = Math.max(PAGE_SIZE, itemsRef.current.filter(item => !marksRef.current[item.translationGroupId]).length);
      const fresh: InProgressProblemPage = { items: [], total: 0, hasMore: true };
      do {
        const limit = Math.min(50, target - fresh.items.length);
        const response = await fetch("/api/problems/in-progress?offset=" + fresh.items.length + "&limit=" + limit,
          { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Could not load problems in progress.");
        const page = await response.json() as InProgressProblemPage;
        fresh.items.push(...page.items);
        fresh.total = page.total;
        fresh.hasMore = page.hasMore && page.items.length > 0;
      } while (fresh.hasMore && fresh.items.length < target);
      if (version !== requestVersion.current) return;
      applyFreshPage(fresh);
      dirtyRef.current = false;
      setLoadError(null);
    } catch {
      if (!controller.signal.aborted && version === requestVersion.current && showItems) setLoadError(labels.updateFailed);
    } finally {
      if (version === requestVersion.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [applyFreshPage, invalidateRequest, labels.updateFailed]);

  useEffect(() => {
    if (active) void refresh();
    else invalidateRequest();
  }, [active, invalidateRequest, refresh]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) void refresh(); };
    const onStateChanged = (event: Event) => {
      const change = (event as CustomEvent<ProblemStateChange>).detail;
      const groupId = change.translationGroupId;
      if (change.pending) {
        mutationsRef.current.add(groupId);
        if (loadingRef.current || change.operation !== "favorite") dirtyRef.current = true;
        invalidateRequest();
      } else {
        mutationsRef.current.delete(groupId);
        if (change.state) {
          const state = change.state;
          setItems(current => current.map(item => item.translationGroupId === groupId ? { ...item, favorite: state.favorite } : item));
          if (change.operation !== "favorite") {
            const next = { ...marksRef.current };
            if (change.source === source && !state.attempted) next[groupId] = state.solved ? "solved" : "removed";
            else delete next[groupId];
            marksRef.current = next;
            setMarks(next);
          }
        }
      }
      pendingRef.current = mutationsRef.current.size > 0;
      setPending(pendingRef.current);
      if (!change.pending && dirtyRef.current && !pendingRef.current) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener(PROBLEM_STATE_CHANGED_EVENT, onStateChanged);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener(PROBLEM_STATE_CHANGED_EVENT, onStateChanged);
      requestVersion.current++;
      controllerRef.current?.abort();
    };
  }, [invalidateRequest, refresh, source]);

  const loadMore = useCallback(async () => {
    if (!activeRef.current || loadingRef.current || pendingRef.current || !hasMore || loadError) return;
    const version = requestVersion.current;
    const controller = new AbortController();
    controllerRef.current = controller;
    loadingRef.current = true;
    setLoading(true);
    try {
      const response = await fetch("/api/problems/in-progress?offset=" + serverOffset,
        { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Could not load problems in progress.");
      const page = await response.json() as InProgressProblemPage;
      if (version !== requestVersion.current) return;
      setItems(current => {
        const known = new Set(current.map(item => item.translationGroupId));
        return [...current, ...page.items.filter(item => !known.has(item.translationGroupId))];
      });
      setServerOffset(offset => offset + page.items.length);
      setHasMore(page.hasMore && page.items.length > 0);
      setTotal(page.total);
    } catch {
      if (!controller.signal.aborted && version === requestVersion.current) setLoadError(labels.updateFailed);
    } finally {
      if (version === requestVersion.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [hasMore, labels.updateFailed, loadError, serverOffset]);

  useEffect(() => {
    const root = listRef.current, sentinel = sentinelRef.current;
    if (!active || !root || !sentinel || !hasMore || loadError) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMore();
    }, { root, rootMargin: "120px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [active, hasMore, items.length, loadMore, loadError]);

  useEffect(() => {
    const element = statementRef.current;
    if (!element || !active) return;
    const check = () => { if (element.isConnected) setOverflows(element.scrollHeight > element.clientHeight + 2); };
    check();
    void document.fonts?.ready.then(check);
    const observer = new ResizeObserver(check);
    observer.observe(element);
    const images = [...element.querySelectorAll("img")];
    images.forEach(image => image.addEventListener("load", check));
    return () => { observer.disconnect(); images.forEach(image => image.removeEventListener("load", check)); };
  }, [active, selected?.id, selected?.bodyHtml]);

  function select(index: number) {
    const item = items[index];
    if (!item) return;
    setSelectedGroup(item.translationGroupId);
    listRef.current?.querySelectorAll<HTMLElement>("[data-in-progress-item]")[index]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function cycle(direction: number) { if (items.length) select((selectedIndex + direction + items.length) % items.length); }
  async function run(action: () => Promise<void>) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    try { await action(); } catch { setError(labels.updateFailed); }
    finally { pendingRef.current = mutationsRef.current.size > 0; setPending(pendingRef.current); }
  }
  function setMark(groupId: string, mark: Mark | undefined) {
    const next = { ...marksRef.current };
    if (mark) next[groupId] = mark; else delete next[groupId];
    marksRef.current = next;
    setMarks(next);
  }
  async function changeMark(item: InProgressProblemItem, next: Mark | undefined, operation: ProblemBrowserOperation) {
    const groupId = item.translationGroupId, previous = marksRef.current[groupId];
    const delta = (previous ? 1 : 0) - (next ? 1 : 0);
    return updateProblemBrowserState({ problemId: item.id, translationGroupId: groupId, operation, source,
      optimistic: () => { setMark(groupId, next); setTotal(count => Math.max(0, count + delta)); },
      rollback: () => { setMark(groupId, previous); setTotal(count => Math.max(0, count - delta)); }
    });
  }
  function toggleSolved(item: InProgressProblemItem) {
    const solved = marksRef.current[item.translationGroupId] === "solved";
    void run(async () => {
      const result = await changeMark(item, solved ? undefined : "solved", solved ? "unsolve" : "solve");
      if (!solved && result?.likePrompt && !result.state.favorite) setLikePromptItem(item);
    });
  }
  function toggleRemoved(item: InProgressProblemItem) {
    const removed = marksRef.current[item.translationGroupId] === "removed";
    void run(async () => { await changeMark(item, removed ? undefined : "removed", removed ? "attempt" : "unattempt"); });
  }
  function setFavorite(groupId: string, favorite: boolean) {
    setItems(current => current.map(item => item.translationGroupId === groupId ? { ...item, favorite } : item));
  }
  function toggleLike(item: InProgressProblemItem) {
    void run(async () => {
      await updateProblemBrowserState({ problemId: item.id, translationGroupId: item.translationGroupId, operation: "favorite", source,
        optimistic: () => setFavorite(item.translationGroupId, !item.favorite),
        rollback: () => setFavorite(item.translationGroupId, item.favorite)
      });
    });
  }
  function likeFromPrompt(item: InProgressProblemItem) {
    const current = itemsRef.current.find(entry => entry.translationGroupId === item.translationGroupId);
    if (current && !current.favorite) toggleLike(current);
  }


  const openHref = selected ? `/problems/${selected.slug}` : null;

  return (
    <section className="recommendation-reader in-progress-reader" aria-busy={loading}>
      <div className="recommendation-reader-list in-progress-reader-list" ref={listRef}>
        {items.map((item, index) => {
          const mark = marks[item.translationGroupId];
          return (
            <button
              key={item.translationGroupId}
              type="button"
              data-in-progress-item
              className={[item === selected ? "selected" : "", mark ? `is-${mark}` : ""].filter(Boolean).join(" ") || undefined}
              onClick={() => select(index)}
            >
              <span style={{ color: problemDifficultyTone(item.difficulty) }}>{item.difficulty ?? "--"}</span>
              <span>
                <strong dangerouslySetInnerHTML={{ __html: displayTypography(item.titleHtml) }} />
              </span>
            </button>
          );
        })}
        {hasMore && (
          <div ref={sentinelRef} className="in-progress-reader-sentinel" aria-live="polite">
            {loading ? labels.loadingMore : ""}
          </div>
        )}
      </div>
      <div className="recommendation-reader-panel">
        {selected ? (
          <>
            <header>
              <div>
                <p>
                  {selected.domain}
                  {selected.difficulty !== null && <>{selected.domain ? " · " : ""}<DifficultyBandHelp value={selected.difficulty} /></>}
                </p>
                <h3 dangerouslySetInnerHTML={{ __html: displayTypography(selected.titleHtml) }} />
              </div>
              {items.length > 1 && (
                <div className="recommendation-reader-arrows">
                  <button type="button" onClick={() => cycle(-1)} aria-label={labels.previous}>
                    <ChevronLeft size={18} />
                  </button>
                  <button type="button" onClick={() => cycle(1)} aria-label={labels.next}>
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </header>
            <div
              className="recommendation-statement"
              ref={statementRef}
              role="link"
              tabIndex={0}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("a")) return;
                router.push(openHref as never);
              }}
              onKeyDown={(event) => {
                if ((event.target as HTMLElement).closest("a")) return;
                if (event.key === "Enter") router.push(openHref as never);
              }}
            >
              <div className="prose-math" dangerouslySetInnerHTML={{ __html: displayTypography(selected.bodyHtml) }} />
              {overflows && <span className="recommendation-statement-fade" aria-hidden="true" />}
            </div>
          </>
        ) : (
          <p className="in-progress-reader-empty">{loading || (!loaded && !loadError) ? labels.loadingMore : loadError ? "" : labels.empty}</p>
        )}
        {(error || loadError) && <p className="recommendation-reader-error" role="alert">{error || loadError}</p>}
        {loadError && <button type="button" onClick={() => void refresh()} disabled={loading}>{labels.retry}</button>}
        <footer>
          {openHref && (
            <Link href={openHref as never} className="mw-primary-button">
              {labels.open}
            </Link>
          )}
        </footer>
        {selected && (
          <div className="in-progress-reader-actions">
            {!selected.isOwnProblem && (
              <ParticleBurstZone kind="heart" active={!selected.favorite}>
                <button
                  type="button"
                  className={`in-progress-action is-like${selected.favorite ? " is-active" : ""}`}
                  title={selected.favorite ? labels.unlike : labels.like}
                  aria-label={selected.favorite ? labels.unlike : labels.like}
                  aria-pressed={selected.favorite}
                  disabled={pending}
                  onClick={() => toggleLike(selected)}
                >
                  <Heart size={17} fill={selected.favorite ? "currentColor" : "none"} />
                </button>
              </ParticleBurstZone>
            )}
            {!selected.isConjecture && (selected.requiresVerification && selectedMark !== "solved" ? (
              <Link
                href={`/problems/${selected.slug}#problem-verification` as never}
                className="in-progress-action is-solve"
                title={labels.verifyToSolve}
                aria-label={labels.verifyToSolve}
              >
                <Check size={17} strokeWidth={3} />
              </Link>
            ) : (
              <ParticleBurstZone kind="confetti" active={selectedMark !== "solved"}>
                <button
                  type="button"
                  className={`in-progress-action is-solve${selectedMark === "solved" ? " is-active" : ""}`}
                  title={selectedMark === "solved" ? labels.unmarkSolved : labels.markSolved}
                  aria-label={selectedMark === "solved" ? labels.unmarkSolved : labels.markSolved}
                  aria-pressed={selectedMark === "solved"}
                  disabled={pending}
                  onClick={() => toggleSolved(selected)}
                >
                  <Check size={17} strokeWidth={3} />
                </button>
              </ParticleBurstZone>
            ))}
            {/* A solved problem is no longer in progress, so there is nothing left to remove. */}
            {selectedMark !== "solved" && (
              <button
                type="button"
                className={`in-progress-action is-remove${selectedMark === "removed" ? " is-active" : ""}`}
                title={selectedMark === "removed" ? labels.restore : labels.remove}
                aria-label={selectedMark === "removed" ? labels.restore : labels.remove}
                aria-pressed={selectedMark === "removed"}
                disabled={pending}
                onClick={() => toggleRemoved(selected)}
              >
                <X size={17} strokeWidth={2.6} />
              </button>
            )}
          </div>
        )}
      </div>
      {likePromptItem && (
        <ProblemLikePromptDialog
          labels={{
            question: labels.likePromptQuestion,
            message: labels.likePromptMessage,
            like: labels.like,
            close: labels.likePromptClose
          }}
          onClose={() => setLikePromptItem(null)}
          onLike={() => likeFromPrompt(likePromptItem)}
        />
      )}
    </section>
  );
}
