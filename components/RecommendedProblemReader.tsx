"use client";

import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, EllipsisVertical, EyeOff, Flag, RefreshCw, RotateCcw } from "lucide-react";
import { AutoClosingDetails } from "@/components/AutoClosingDetails";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  dismissProblemRecommendationAction,
  setDismissedRecommendationReasonAction,
  undoProblemRecommendationDismissalAction
} from "@/lib/actions/problem-recommendation-actions";
import { DifficultyBandHelp } from "@/components/Difficulty";
import { problemDifficultyTone } from "@/lib/problem-difficulty";
import { displayTypography } from "@/lib/display-typography";

import { useRecommendationImpression } from "@/components/useRecommendationImpression";
import type { recommendationRotationCopy, RecommendedProblemItem } from "@/lib/recommendation-view-types";
import type { RecommendationDifficultyChange } from "@/lib/recommendations";
export type { RecommendedProblemItem } from "@/lib/recommendation-view-types";

type DismissedSuggestion = { item: RecommendedProblemItem; index: number; previousIds: number[] };

export function RecommendedProblemReader({
  items,
  batchId,
  renewal,
  labels
}: {
  items: RecommendedProblemItem[];
  batchId?: string;
  renewal?: {
    pending: boolean; message: string; customDifficulty: boolean;
    copy: ReturnType<typeof recommendationRotationCopy>;
    refresh: (change?: RecommendationDifficultyChange) => void;
  };
  labels: {
    open: string;
    previous: string;
    next: string;
    menu: string;
    notInterested: string;
    report: string;
    hidden: string;
    undo: string;
    tellUsWhy: string;
    whyTitle: string;
    tooHard: string;
    tooEasy: string;
    alreadyKnown: string;
    notInterestedInDomain: string;
    fewerLikeThis: string;
    thanks: string;
    updateFailed: string;
  };
}) {
  const router = useRouter();
  const [visibleItems, setVisibleItems] = useState(items);
  const [selectedIndex, setSelectedIndex] = useState(() => Math.floor(items.length / 2));
  const listRef = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dismissed, setDismissed] = useState<DismissedSuggestion | null>(null);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reasonSaved, setReasonSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const statementRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selected = visibleItems[selectedIndex];
  const headingRef = useRef<HTMLElement>(null);
  useRecommendationImpression(headingRef, batchId, selected?.id);
  useEffect(() => {
    // Incoming server data may remove a newly solved/dismissed problem from the same batch.
    const next = items.filter(item => item.id !== dismissed?.item.id);
    setVisibleItems(next);
    let savedId = selected?.id;
    try {
      const stored = batchId ? sessionStorage.getItem(`math-woods:recommendation-selected:${batchId}`) : null;
      if (stored) savedId = Number(stored);
    } catch { /* Navigation does not depend on storage. */ }
    const restored = next.findIndex(item => item.id === savedId);
    setSelectedIndex(restored >= 0 ? restored : Math.floor(next.length / 2));
  }, [batchId, items]);
  useEffect(() => {
    const list = listRef.current;
    const button = list?.querySelector("button.selected");
    if (!list || !button || list.scrollWidth <= list.clientWidth) return;
    const row = list.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    if (box.left < row.left || box.right > row.right) {
      list.scrollLeft += box.left - row.left + (box.width - row.width) / 2;
    }
  }, [selected?.id]);
  function chooseItem(index: number) {
    setSelectedIndex(index);
    if (batchId && visibleItems[index]) {
      try { sessionStorage.setItem(`math-woods:recommendation-selected:${batchId}`, String(visibleItems[index].id)); } catch {}
    }
  }

  useEffect(() => {
    const element = statementRef.current;
    if (!element) return;
    const check = () => {
      if (element.isConnected) setOverflows(element.scrollHeight > element.clientHeight + 2);
    };
    check();
    void document.fonts?.ready.then(check);
    const observer = new ResizeObserver(check);
    observer.observe(element);
    const images = [...element.querySelectorAll("img")];
    images.forEach((image) => image.addEventListener("load", check));
    return () => {
      observer.disconnect();
      images.forEach((image) => image.removeEventListener("load", check));
    };
  }, [selected?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  if (!selected && !dismissed && !renewal) return null;

  function cycle(direction: number) {
    chooseItem((selectedIndex + direction + visibleItems.length) % visibleItems.length);
    setMenuOpen(false);
  }

  function restoreDismissed(entry: DismissedSuggestion, replacementId?: number) {
    setVisibleItems((current) => {
      if (current.some((item) => item.id === entry.item.id)) return current;
      const restored = [...current];
      const replace = replacementId !== undefined && restored[entry.index]?.id === replacementId;
      restored.splice(Math.min(entry.index, restored.length), replace ? 1 : 0, entry.item);
      return restored;
    });
    setSelectedIndex(Math.min(entry.index, visibleItems.length));
  }

  function dismissSelected() {
    if (!selected) return;
    const entry = { item: selected, index: selectedIndex, previousIds: visibleItems.map(item => item.id) };
    setVisibleItems((current) => current.filter((item) => item.id !== selected.id));
    setSelectedIndex((current) => Math.min(current, Math.max(0, visibleItems.length - 2)));
    setDismissed(entry);
    setMenuOpen(false);
    setReasonOpen(false);
    setReasonSaved(false);
    setError(null);
    startTransition(async () => {
      try {
        await dismissProblemRecommendationAction(selected.id);
      } catch {
        restoreDismissed(entry);
        setDismissed(null);
        setError(labels.updateFailed);
      }
    });
  }

  function undoDismissal() {
    if (!dismissed) return;
    const entry = dismissed;
    const candidate = visibleItems[entry.index];
    const replacementId = candidate && !entry.previousIds.includes(candidate.id) ? candidate.id : undefined;
    restoreDismissed(entry, replacementId);
    setDismissed(null);
    setReasonOpen(false);
    setReasonSaved(false);
    setError(null);
    startTransition(async () => {
      try {
        await undoProblemRecommendationDismissalAction(entry.item.id, batchId && replacementId
          ? { batchId, index: entry.index, replacementId } : undefined);
      } catch {
        setVisibleItems(visibleItems);
        setSelectedIndex(Math.min(entry.index, Math.max(0, visibleItems.length - 1)));
        setDismissed(entry);
        setError(labels.updateFailed);
      }
    });
  }

  function saveReason(
    reason: "TOO_HARD" | "TOO_EASY" | "LESS_LIKE_THIS" | "ALREADY_KNOWN" | "NOT_INTERESTED_IN_DOMAIN"
  ) {
    if (!dismissed) return;
    setError(null);
    startTransition(async () => {
      try {
        await setDismissedRecommendationReasonAction(dismissed.item.id, reason);
        setReasonSaved(true);
        setReasonOpen(false);
      } catch {
        setError(labels.updateFailed);
      }
    });
  }

  return (
    <section className="recommendation-reader" aria-busy={renewal?.pending}>
      <div className="recommendation-reader-list" ref={listRef}>
        {visibleItems.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className={index === selectedIndex ? "selected" : undefined}
            onClick={() => chooseItem(index)}
          >
            <span style={{ color: problemDifficultyTone(item.difficulty) }}>
              {item.difficulty ?? "--"}
            </span>
            <span>
              <strong dangerouslySetInnerHTML={{ __html: displayTypography(item.titleHtml) }} />
            </span>
          </button>
        ))}
      </div>
      <div className="recommendation-reader-panel">
        {selected ? (
          <>
            <header ref={headingRef}>
              <div>
                <p>
                  {selected.domain}
                  {selected.difficulty !== null && <>{selected.domain ? " · " : ""}<DifficultyBandHelp value={selected.difficulty} /></>}
                </p>
                <h3 dangerouslySetInnerHTML={{ __html: displayTypography(selected.titleHtml) }} />
              </div>
              {visibleItems.length > 1 && (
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
                router.push(`/problems/${selected.slug}?recommended=1`);
              }}
              onKeyDown={(event) => {
                if ((event.target as HTMLElement).closest("a")) return;
                if (event.key === "Enter") router.push(`/problems/${selected.slug}?recommended=1`);
              }}
            >
              <div className="prose-math" dangerouslySetInnerHTML={{ __html: displayTypography(selected.bodyHtml) }} />
              {overflows && <span className="recommendation-statement-fade" aria-hidden="true" />}
            </div>
          </>
        ) : (
          <div className="recommendation-reader-empty" aria-hidden="true" />
        )}
        {dismissed && (
          <div className="recommendation-dismissal-feedback" role="status">
            <div className="recommendation-dismissal-summary">
              <span>{reasonSaved ? labels.thanks : labels.hidden}</span>
              <button type="button" onClick={undoDismissal} disabled={isPending}>{labels.undo}</button>
              {!reasonSaved && (
                <button type="button" onClick={() => setReasonOpen((open) => !open)} aria-expanded={reasonOpen}>
                  {labels.tellUsWhy}
                </button>
              )}
            </div>
            {reasonOpen && (
              <div className="recommendation-dismissal-reasons">
                <strong>{labels.whyTitle}</strong>
                <button type="button" onClick={() => saveReason("ALREADY_KNOWN")} disabled={isPending}>{labels.alreadyKnown}</button>
                <button type="button" onClick={() => saveReason("NOT_INTERESTED_IN_DOMAIN")} disabled={isPending}>{labels.notInterestedInDomain}</button>
                <button type="button" onClick={() => saveReason("TOO_HARD")} disabled={isPending}>{labels.tooHard}</button>
                <button type="button" onClick={() => saveReason("TOO_EASY")} disabled={isPending}>{labels.tooEasy}</button>
                <button type="button" onClick={() => saveReason("LESS_LIKE_THIS")} disabled={isPending}>{labels.fewerLikeThis}</button>
              </div>
            )}
          </div>
        )}
        {error && <p className="recommendation-reader-error" role="alert">{error}</p>}
        {renewal && (renewal.message || (!selected && !dismissed)) && (
          <p className="recommendation-renew-status" role="status">{renewal.message || renewal.copy.exhausted}</p>
        )}
        <footer>
          {renewal && (
            <div className="recommendation-renewal">
              <button type="button" className="recommendation-renew" onClick={() => renewal.refresh()} disabled={renewal.pending || isPending}>
                <RefreshCw size={15} aria-hidden="true"/>{renewal.pending ? renewal.copy.refreshing : renewal.copy.refresh}
              </button>
              <AutoClosingDetails className="recommendation-difficulty">
                <summary aria-label={renewal.copy.difficulty} title={renewal.copy.difficulty} data-custom={renewal.customDifficulty}>
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className="recommendation-reader-menu" onKeyDown={event => {
                  if (event.key === "Escape") event.currentTarget.closest("details")?.querySelector("summary")?.focus();
                }}>
                  {(["easier", "harder", "automatic"] as const).map(change => {
                    const Icon = change === "easier" ? ArrowDown : change === "harder" ? ArrowUp : RotateCcw;
                    return <button key={change} type="button" data-close-details
                      disabled={renewal.pending || isPending || (change === "automatic" && !renewal.customDifficulty)}
                      onClick={() => renewal.refresh(change)}>
                      <Icon size={15} aria-hidden="true" />{renewal.copy[change]}
                    </button>;
                  })}
                </div>
              </AutoClosingDetails>
            </div>
          )}
          {selected && (
            <Link href={`/problems/${selected.slug}?recommended=1`} className="mw-primary-button">
              {labels.open}
            </Link>
          )}
        </footer>
        {selected && (
          <div className="recommendation-reader-more" ref={menuRef}>
            <button
              type="button"
              className="recommendation-reader-more-trigger"
              aria-label={labels.menu}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              disabled={isPending}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <EllipsisVertical size={20} />
            </button>
            {menuOpen && (
              <div className="recommendation-reader-menu" role="menu">
                <button type="button" role="menuitem" onClick={dismissSelected}>
                  <EyeOff size={16} aria-hidden="true" />
                  {labels.notInterested}
                </button>
                <Link href={`/problems/${selected.slug}#report`} role="menuitem">
                  <Flag size={16} aria-hidden="true" />
                  {labels.report}
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
