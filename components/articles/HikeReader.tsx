"use client";

import { ArrowLeft, ArrowRight, Check, Flag, RotateCcw, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { restartHike, saveHikeProgress } from "@/lib/actions/article-actions";
import { HIKE_START, hikeChildren, hikeCrossroads, hikeDifficultyLabel, hikeNumber, hikeParents, hikeState, isHikeOpen, type HikeProgress } from "@/lib/hike";
import { ArticlePreviews } from "./ArticlePreviews";
import { HikeStepContext } from "./HikeDiscussion";
import { HikeTree, type TreeStep } from "./HikeTree";

type Props = {
  // Without an id (preview, history), the hiker can move but nothing is saved.
  articleId: number | null;
  steps: (TreeStep & { content: ReactNode })[];
  progress: HikeProgress | null;
  language: string;
  fr: boolean;
  rail: ReactNode;
  discussion?: ReactNode;
  children: ReactNode;
};

export function HikeReader({ articleId, steps, progress, language, fr, rail, discussion, children }: Props) {
  const [walk, setWalk] = useState(() => hikeState(steps, progress));
  const [resumed, setResumed] = useState(Boolean(progress?.completedStepIds.length));
  // The adventure ends when the reader says so, at the end of any path.
  const [ended, setEnded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const { completed } = walk;
  // The author may publish a new version while the page is open.
  const step = steps.find(item => item.id === walk.current) ?? steps[0];
  const next = hikeChildren(steps, step.id), done = completed.includes(step.id);
  // Several paths may lead here: go back along the one the reader took last.
  const before = hikeParents(step).filter(id => completed.includes(id)).sort((a, b) => completed.indexOf(b) - completed.indexOf(a))[0] ?? step.parentId;
  const parent = steps.find(item => item.id === before);
  const crossroads = steps.find(item => item.id === hikeCrossroads(steps, step.id, completed)?.id);
  const others = steps.filter(item => item.id !== step.id && !completed.includes(item.id) && isHikeOpen(item, completed));

  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: "start" });
  }, [step.id]);

  function store(save: () => Promise<void>) {
    if (articleId === null) return;
    setFailed(false);
    start(async () => {
      try { await save(); } catch { setFailed(true); }
    });
  }
  function go(id: string, finish: boolean) {
    const target = steps.find(item => item.id === id)!;
    // Moving on to a following step completes the current one.
    const after = (finish || hikeParents(target).includes(step.id)) && !done ? [...completed, step.id] : completed;
    moved.current = true;
    setResumed(false);
    setEnded(false);
    setConfirming(false);
    setWalk({ current: id, completed: after });
    store(() => saveHikeProgress(articleId!, id, after));
  }
  function end() {
    const after = done ? completed : [...completed, step.id];
    setResumed(false);
    setConfirming(false);
    setEnded(true);
    setWalk({ current: step.id, completed: after });
    // The next visit leaves from the start, with the checks.
    store(() => saveHikeProgress(articleId!, null, after));
  }
  function restart() {
    moved.current = true;
    setResumed(false);
    setEnded(false);
    setConfirming(false);
    setWalk({ current: steps[0].id, completed: [] });
    store(() => restartHike(articleId!));
  }

  const status = failed ? (fr ? "Progression non enregistrée. Elle le sera à la prochaine étape si la connexion revient."
      : "Progress not saved. It will be saved at the next step if the connection is back.")
    : pending ? (fr ? "Enregistrement…" : "Saving…")
    : resumed && progress?.stepId === null ? (fr ? "Nouvelle aventure : les étapes déjà parcourues restent cochées." : "New adventure: the steps you already completed stay checked.")
    : resumed ? (fr ? "Reprise là où vous en étiez." : "You are back where you left off.")
    : articleId !== null && completed.length ? (fr ? "Progression enregistrée" : "Progress saved") : null;
  // The start is not one of the author's steps.
  const count = completed.filter(id => id !== HIKE_START).length, total = steps.filter(item => item.id !== HIKE_START).length;

  return <div className="hike" ref={root}>
    <HikeTree steps={steps} current={step.id} completed={completed} fr={fr} onSelect={id => id !== step.id && go(id, false)} />
    <div className="hike-status">
      <strong>{fr ? `${count} étape${count > 1 ? "s" : ""} sur ${total}` : `${count} of ${total} steps`}</strong>
      <progress max={total} value={count} aria-label={fr ? "Progression" : "Progress"} />
      <span role="status">{status}</span>
      {count > 0 && (confirming ? <span className="hike-confirm">
        {fr ? "Effacer toutes les coches ?" : "Clear all the checks?"}
        <button type="button" className="secondary" onClick={restart}>{fr ? "Oui, recommencer" : "Yes, start over"}</button>
        <button type="button" className="secondary" onClick={() => setConfirming(false)}>{fr ? "Annuler" : "Cancel"}</button>
      </span> : <button type="button" className="secondary" onClick={() => setConfirming(true)}>
        <RotateCcw size={14} />{fr ? "Recommencer l’aventure" : "Start over"}
      </button>)}
    </div>
    <ArticlePreviews key={step.id} language={language} fr={fr} rail={rail}>
      <section key={step.id} className="hike-step">
        <div className="essay-eyebrow" data-difficulty={step.difficulty}>
          {step.id === HIKE_START ? (fr ? "Départ" : "Start") : <>
            {fr ? "Étape" : "Step"} {hikeNumber(steps, step.id)} · <span className="hike-difficulty">{hikeDifficultyLabel(step.difficulty, fr)}</span></>}
          {done && <span><Check size={14} strokeWidth={3} />{fr ? "Terminée" : "Completed"}</span>}
        </div>
        <h2 ref={heading} tabIndex={-1}>{step.title}</h2>
        {step.content}
      </section>
      <nav className="hike-nav" aria-label={fr ? "Suite de la randonnée" : "Next on the hike"}>
        {next.length > 0 && <>
          <strong>{next.length > 1 ? (fr ? "Un croisement ! Par où continuer ?" : "A crossroads! Which way next?") : (fr ? "Étape suivante" : "Next step")}</strong>
          <div className="hike-ways">{next.map(way => <button type="button" className="secondary" key={way.id} data-difficulty={way.difficulty} onClick={() => go(way.id, true)}>
            <span className="hike-number">{hikeDifficultyLabel(way.difficulty, fr)}</span>
            <span>{way.title}</span>
            {completed.includes(way.id) ? <Check size={17} strokeWidth={3} aria-label={fr ? "Terminée" : "Completed"} /> : <ArrowRight size={17} />}
          </button>)}</div>
        </>}
        {!next.length && <div className="hike-end">
          <Flag size={26} />
          {ended ? <>
            <div role="status"><strong>{fr ? "Aventure terminée !" : "The adventure is over!"}</strong>
              <p>{count === total ? (fr ? "Vous avez parcouru toutes les étapes." : "You completed every step.")
                : fr ? `Vous avez parcouru ${count} étape${count > 1 ? "s" : ""} sur ${total}. La prochaine fois, vous repartirez du début et vos étapes resteront cochées.`
                : `You completed ${count} of ${total} steps. Next time you will leave from the start, and your steps will stay checked.`}</p></div>
            <div className="hike-choice">
              <button type="button" className="secondary" onClick={() => go(steps[0].id, false)}><ArrowRight size={16} />{fr ? "Repartir du début" : "Leave from the start again"}</button>
              <Link className="button secondary" href={"/explorations" as never}>{fr ? "Voir les autres explorations" : "See the other explorations"}</Link>
            </div>
          </> : <>
            <div><strong>{fr ? "Vous êtes au bout de ce chemin." : "You reached the end of this path."}</strong>
              <p>{!others.length ? (fr ? "Il ne reste aucun autre chemin à découvrir." : "There is no other path left to discover.")
                : crossroads ? (fr ? "Vous pouvez faire demi-tour pour essayer un autre chemin, ou terminer l’aventure ici." : "You can turn back and try another path, or end the adventure here.")
                : (fr ? "Vous pouvez terminer l’aventure ici, ou choisir une autre étape sur la carte." : "You can end the adventure here, or pick another step on the map.")}</p></div>
            <div className="hike-choice">
              {others.length > 0 && crossroads && <button type="button" onClick={() => go(crossroads.id, true)}><Undo2 size={16} />
                <span>{fr ? "Revenir au dernier croisement : " : "Back to the last crossroads: "}{crossroads.title}</span></button>}
              <button type="button" className={others.length > 0 && crossroads ? "secondary" : undefined} onClick={end}><Flag size={16} />{fr ? "Terminer l’aventure ici" : "End the adventure here"}</button>
            </div>
          </>}
        </div>}
        {parent && !ended && <button type="button" className="secondary hike-back" onClick={() => go(parent.id, false)}>
          <ArrowLeft size={16} />{fr ? "Étape précédente" : "Previous step"}
        </button>}
      </nav>
      {children}
    </ArticlePreviews>
    <HikeStepContext.Provider value={step.id}>{discussion}</HikeStepContext.Provider>
  </div>;
}
