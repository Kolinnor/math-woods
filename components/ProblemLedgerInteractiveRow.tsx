"use client";

import Link from "next/link";
import { Check, Heart, House, Target } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { ParticleBurstZone } from "@/components/ParticleBurstZone";
import { ProblemLikePromptDialog } from "@/components/ProblemLikePromptDialog";
import { isProblemStatePending, PROBLEM_STATE_CHANGED_EVENT, updateProblemBrowserState, type ProblemStateChange } from "@/lib/problem-state-events";

type BrowserOperation = "solve" | "unsolve" | "attempt" | "unattempt" | "favorite";

type Labels = {
  addFavorite: string;
  attempted: string;
  favoriteProblem: string;
  favorites: string;
  likePromptClose: string;
  likePromptMessage: string;
  likePromptQuestion: string;
  markSolved: string;
  removeFavorite: string;
  startAttempting: string;
  unmarkSolved: string;
  updateFailed: string;
  yourProblem: string;
};

export function ProblemLedgerInteractiveRow({
  author,
  children,
  className,
  favoriteCount: initialFavoriteCount,
  initialAttempted,
  initialFavorite,
  initialSolved,
  isConjecture,
  isOwnProblem,
  labels,
  problemId,
  translationGroupId,
  problemSlug,
  requiresVerification,
  signedIn
}: {
  author: ReactNode;
  children: ReactNode;
  className: string;
  favoriteCount: number;
  initialAttempted: boolean;
  initialFavorite: boolean;
  initialSolved: boolean;
  isConjecture: boolean;
  isOwnProblem: boolean;
  labels: Labels;
  problemId: number;
  translationGroupId: string;
  problemSlug: string;
  requiresVerification: boolean;
  signedIn: boolean;
}) {
  const [solved, setSolved] = useState(initialSolved);
  const [attempted, setAttempted] = useState(initialAttempted);
  const [favorite, setFavorite] = useState(initialFavorite);
  const [favoriteCount, setFavoriteCount] = useState(initialFavoriteCount);
  const [pending, setPending] = useState<BrowserOperation | null>(null);
  const [failed, setFailed] = useState(false);
  const [likePrompt, setLikePrompt] = useState(false);
  const source = useId();
  const [externallyPending, setExternallyPending] = useState(false);
  const busy = pending !== null || externallyPending;

  useEffect(() => {
    setSolved(initialSolved);
    setAttempted(initialAttempted);
    setFavorite(initialFavorite);
    setFavoriteCount(initialFavoriteCount);
  }, [initialSolved, initialAttempted, initialFavorite, initialFavoriteCount]);

  useEffect(() => {
    setExternallyPending(isProblemStatePending(translationGroupId));
    const onChange = (event: Event) => {
      const change = (event as CustomEvent<ProblemStateChange>).detail;
      if (change.translationGroupId !== translationGroupId) return;
      setExternallyPending(change.pending);
      if (!change.state) return;
      setSolved(change.state.solved);
      setAttempted(change.state.attempted);
      setFavorite(change.state.favorite);
      setFavoriteCount(change.state.favoriteCount);
      setFailed(false);
    };
    window.addEventListener(PROBLEM_STATE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(PROBLEM_STATE_CHANGED_EVENT, onChange);
  }, [translationGroupId]);

  async function persist(
    operation: BrowserOperation,
    optimistic: () => void,
    rollback: () => void,
    onSuccess?: (result: { likePrompt?: boolean }) => void
  ) {
    if (pending || isProblemStatePending(translationGroupId)) return;
    setFailed(false);
    setPending(operation);
    try {
      const result = await updateProblemBrowserState({ problemId, translationGroupId, operation, source, optimistic, rollback });
      if (result) onSuccess?.(result);
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
    }
  }

  const stateClass = solved ? " problem-solved" : attempted ? " problem-opened" : "";
  const favoriteClass = !isOwnProblem && favorite ? " problem-favorite" : "";
  const rowTitle = isOwnProblem ? labels.yourProblem : favorite ? labels.favoriteProblem : undefined;
  const solveLabel = solved ? labels.unmarkSolved : labels.markSolved;
  const attemptLabel = attempted ? labels.attempted : labels.startAttempting;
  const signInHref = `/login?returnTo=${encodeURIComponent(`/problems/${problemSlug}`)}`;

  return (
    <div
      className={`${className}${stateClass}${favoriteClass}${failed ? " problem-ledger-action-failed" : ""}`}
      title={failed ? labels.updateFailed : rowTitle}
    >
      <div className="problem-ledger-progress-action">
        {!isConjecture && (!signedIn ? (
          <Link href={signInHref as never} className="problem-ledger-check" title={labels.markSolved} aria-label={labels.markSolved}>
            <Check size={14} strokeWidth={3} />
          </Link>
        ) : !solved && requiresVerification ? (
          <Link
            href={`/problems/${problemSlug}#problem-verification`}
            className="problem-ledger-check"
            title={labels.markSolved}
            aria-label={labels.markSolved}
          >
            <Check size={14} strokeWidth={3} />
          </Link>
        ) : (
          <ParticleBurstZone kind="confetti" active={!solved}>
            <button
              type="button"
              className={`problem-ledger-check${solved ? " is-solved" : ""}`}
              title={solveLabel}
              aria-label={solveLabel}
              aria-pressed={solved}
              disabled={busy}
              onClick={() => {
                const wasSolved = solved;
                const wasAttempted = attempted;
                void persist(
                  solved ? "unsolve" : "solve",
                  () => {
                    setSolved(!wasSolved);
                    if (wasSolved) setAttempted(true);
                  },
                  () => {
                    setSolved(wasSolved);
                    setAttempted(wasAttempted);
                  },
                  (result) => {
                    if (!wasSolved && result.likePrompt) setLikePrompt(true);
                  }
                );
              }}
            >
              <Check size={14} strokeWidth={3} />
            </button>
          </ParticleBurstZone>
        ))}
      </div>

      {children}

      <div className="problem-ledger-side">
        {author}
        {!solved && signedIn && attempted && (
          <button
            type="button"
            className="problem-ledger-attempt is-active"
            title={attemptLabel}
            aria-label={attemptLabel}
            aria-pressed="true"
            disabled={busy}
            onClick={() => {
              const wasAttempted = attempted;
              void persist(
                attempted ? "unattempt" : "attempt",
                () => setAttempted(!wasAttempted),
                () => setAttempted(wasAttempted)
              );
            }}
          >
            <Target size={16} strokeWidth={2.5} />
          </button>
        )}

        {isOwnProblem && (
          <span className="problem-favorite-count problem-own-count" title={labels.yourProblem}>
            <House size={15} />
          </span>
        )}

        {isOwnProblem ? (
          <span className="problem-favorite-count" title={labels.favorites}>
            <Heart size={15} />
            {favoriteCount}
          </span>
        ) : !signedIn ? (
          <Link href={signInHref as never} className="problem-favorite-count" title={labels.addFavorite} aria-label={labels.addFavorite}>
            <Heart size={15} />
            {favoriteCount}
          </Link>
        ) : (
          <ParticleBurstZone kind="heart" active={!favorite}>
            <button
              type="button"
              className={favorite ? "problem-favorite-count problem-favorite-count-own" : "problem-favorite-count"}
              title={favorite ? labels.removeFavorite : labels.addFavorite}
              aria-label={favorite ? labels.removeFavorite : labels.addFavorite}
              aria-pressed={favorite}
              disabled={busy}
              onClick={() => {
                const wasFavorite = favorite;
                const previousCount = favoriteCount;
                void persist(
                  "favorite",
                  () => {
                    setFavorite(!wasFavorite);
                    setFavoriteCount(Math.max(0, previousCount + (wasFavorite ? -1 : 1)));
                  },
                  () => {
                    setFavorite(wasFavorite);
                    setFavoriteCount(previousCount);
                  }
                );
              }}
            >
              <Heart size={15} fill={favorite ? "currentColor" : "none"} />
              {favoriteCount}
            </button>
          </ParticleBurstZone>
        )}
      </div>

      {likePrompt && (
        <ProblemLikePromptDialog
          labels={{ question: labels.likePromptQuestion, message: labels.likePromptMessage, like: labels.addFavorite, close: labels.likePromptClose }}
          onClose={() => setLikePrompt(false)}
          onLike={() => {
            if (favorite) return;
            const previousCount = favoriteCount;
            void persist(
              "favorite",
              () => {
                setFavorite(true);
                setFavoriteCount(previousCount + 1);
              },
              () => {
                setFavorite(false);
                setFavoriteCount(previousCount);
              }
            );
          }}
        />
      )}

      <span className="sr-only" role="status" aria-live="polite">
        {failed ? labels.updateFailed : ""}
      </span>
    </div>
  );
}
