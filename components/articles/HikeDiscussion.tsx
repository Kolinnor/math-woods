"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// The step on screen, and whether the comments of the other ones are shown too.
export const HikeStepContext = createContext("");
const AllContext = createContext(false);

export function HikeStepField() {
  return <input type="hidden" name="stepId" value={useContext(HikeStepContext)} />;
}

export function HikeComments({ steps, fr, children }: { steps: (string | null)[]; fr: boolean; children: ReactNode }) {
  const step = useContext(HikeStepContext), [all, setAll] = useState(false);
  const here = steps.filter(id => id === step).length;
  // A notification may lead to a comment about another step.
  useEffect(() => {
    if (/^#comment-\d+$/.test(location.hash)) setAll(true);
  }, []);
  useEffect(() => {
    if (all && /^#comment-\d+$/.test(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [all]);
  return <AllContext.Provider value={all}>
    <div className="hike-comments" role="group" aria-label={fr ? "Commentaires à afficher" : "Comments to show"}>
      <button type="button" className="secondary" aria-pressed={!all} onClick={() => setAll(false)}>{fr ? "Cette étape" : "This step"} ({here})</button>
      <button type="button" className="secondary" aria-pressed={all} onClick={() => setAll(true)}>{fr ? "Toute la randonnée" : "The whole hike"} ({steps.length})</button>
    </div>
    {!(all ? steps.length : here) && <p className="muted">{all ? (fr ? "Aucun commentaire pour le moment." : "No comments yet.")
      : (fr ? "Aucun commentaire sur cette étape." : "No comments on this step.")}</p>}
    {children}
  </AllContext.Provider>;
}

export function HikeComment({ id, step, children }: { id: string; step: string | null; children: ReactNode }) {
  const here = useContext(HikeStepContext) === step, all = useContext(AllContext);
  return <article id={id} hidden={!all && !here}>{children}</article>;
}
