"use client";

import { useOptimistic, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { ThumbsUp } from "lucide-react";

export function DiscussionVoteButton({ initial, saveAction, fr, labels }: {
  initial: { active: boolean; count: number };
  saveAction: (active: boolean) => Promise<number>;
  fr: boolean;
  labels?: { like: string; unlike: string };
}) {
  const [saved, setSaved] = useState(initial);
  const [vote, optimistic] = useOptimistic(saved);
  const [pending, transition] = useTransition();
  const [failed, setFailed] = useState(false);
  const label = vote.active
    ? labels?.unlike ?? (fr ? "Retirer le vote utile" : "Remove useful vote")
    : labels?.like ?? (fr ? "Marquer comme utile" : "Mark as useful");
  return <>
    <button type="button" className={`discussion-useful-button${vote.active ? " is-active" : ""}`}
      title={label} aria-label={`${label} (${vote.count})`} aria-pressed={vote.active} disabled={pending}
      onClick={() => {
        if (pending) return;
        const active = !vote.active;
        setFailed(false);
        transition(async () => {
          optimistic({ active, count: vote.count + (active ? 1 : -1) });
          try {
            const count = await saveAction(active);
            setSaved({ active, count });
          } catch (error) {
            unstable_rethrow(error);
            setFailed(true);
          }
        });
      }}>
      <ThumbsUp size={16} aria-hidden="true" />
      {vote.count > 0 && <span>{vote.count}</span>}
    </button>
    {failed && <span className="discussion-vote-error" role="alert">
      {fr ? "Vote non enregistré. Réessayez." : "Vote not saved. Please try again."}
    </span>}
  </>;
}
