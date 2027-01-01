"use client";

import { Lightbulb } from "lucide-react";
import { useState } from "react";
import { MarkdownBlock } from "@/components/MarkdownBlock";

type ProblemHintItem = {
  id: number;
  html: string;
  label: string;
  fallbackLabel: string | null;
  translatorLabel: string | null;
  translateHref: string | null;
};

type ProblemHintsProps = {
  hints: ProblemHintItem[];
  trackLabel?: string;
  labels: {
    showFirst: string;
    showNext: string;
    guidance: string;
    translate: string;
  };
};

export function ProblemHints({ hints, labels, trackLabel }: ProblemHintsProps) {
  const [revealedCount, setRevealedCount] = useState(0);
  const nextHint = hints[revealedCount] ?? null;
  const title = (hint: ProblemHintItem) => {
    if (!trackLabel) return hint.label;
    return hints.length === 1 ? trackLabel : `${trackLabel} · ${hint.label}`;
  };
  const button = revealedCount === 0 ? labels.showFirst : labels.showNext;

  return (
    <div className="problem-hints" role="group" aria-label={trackLabel} aria-live="polite">
      {hints.slice(0, revealedCount).map((hint) => (
        <article key={hint.id} className="hint-revealed problem-hint-revealed">
          <div className="problem-hint-heading">
            <p className="meta">{title(hint)}</p>
            {hint.fallbackLabel && (
              <span className="problem-hint-language">
                {hint.fallbackLabel}
              </span>
            )}
            {hint.translatorLabel && <span className="problem-hint-language">{hint.translatorLabel}</span>}
          </div>
          <MarkdownBlock html={hint.html} />
          {hint.translateHref && (
            <a className="problem-hint-translate" href={hint.translateHref}>
              {labels.translate}
            </a>
          )}
        </article>
      ))}

      {nextHint && (
        <div className="hint-guard problem-hint-guard">
          <div className="hint-confirmation">
            <div>
              <h3>
                <Lightbulb size={18} aria-hidden="true" />
                {trackLabel && revealedCount === 0 ? trackLabel : title(nextHint)}
              </h3>
              {(!trackLabel || revealedCount === 0) && <p>{labels.guidance}</p>}
              {nextHint.fallbackLabel && (
                <p className="problem-hint-fallback">
                  {nextHint.fallbackLabel}
                </p>
              )}
            </div>
            <button
              type="button"
              className="secondary"
              aria-label={trackLabel ? `${button} · ${title(nextHint)}` : undefined}
              onClick={() => setRevealedCount((count) => Math.min(count + 1, hints.length))}
            >
              {button}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
