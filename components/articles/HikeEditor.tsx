"use client";

import { ArrowDown, ArrowUp, ChevronDown, GitBranch, Link2, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { EuclidInsert } from "./EuclidInsert";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { HIKE_DIFFICULTIES, MAX_HIKE_STEPS, canLinkHike, hikeAfter, hikeAncestry, hikeChildren, hikeDifficultyLabel, hikeParents, parseHikeSteps, sortHike, type HikeNode, type HikeStep } from "@/lib/hike";
import { HikeGraph } from "./HikeGraph";

type Outline = HikeNode & { title: string };
const outline = (steps: HikeStep[]): Outline[] => sortHike(steps.map(({ bodyMarkdown: _, ...step }) => step));
type Props = { initial: HikeStep[]; draftKey: string; fr: boolean };

function readOutline(key: string): Outline[] | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!Array.isArray(saved) || !saved.length) return null;
    return outline(parseHikeSteps(saved.map(step => ({ ...step, bodyMarkdown: "" }))));
  } catch { return null; }
}

function hasLocalText(key: string) {
  try { return localStorage.getItem("math-woods-markdown-draft:" + key) !== null; } catch { return false; }
}

export function HikeEditor({ initial, draftKey, fr }: Props) {
  const [source] = useState<HikeStep[]>(() => initial.length ? initial
    : [{ id: "step-1", parentId: null, joins: [], title: "", bodyMarkdown: "", difficulty: "MEDIUM" }]);
  const [steps, setSteps] = useState<Outline[]>(() => outline(source));
  const [open, setOpen] = useState(source[0].id);
  // Text editors are heavy: only those that were opened, or that hold unsaved text, are mounted.
  const [mounted, setMounted] = useState<string[]>([source[0].id]);
  const [selected, setSelected] = useState(source[0].id);
  const [linking, setLinking] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const root = useRef<HTMLElement>(null);
  const storageKey = "math-woods:hike-outline:" + draftKey;

  // Each text already has its own local draft. Keep the outline as well,
  // otherwise the drafts of the unsaved steps could not be found again.
  useEffect(() => {
    const saved = readOutline(storageKey);
    setMounted(ids => [...ids, ...(saved ?? source).map(step => step.id).filter(id => !ids.includes(id) && hasLocalText(`${draftKey}:step:${id}`))]);
    if (!saved) return;
    setSteps(saved);
    show(saved[0].id);
    setSelected(saved[0].id);
    setRestored(true);
  }, [storageKey, draftKey, source]);

  function show(id: string) {
    setOpen(id);
    if (id) setMounted(ids => ids.includes(id) ? ids : [...ids, id]);
  }

  function change(changed: Outline[]) {
    const next = sortHike(changed);
    setSteps(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Local drafts are optional. */ }
    root.current?.closest("form")?.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function update(id: string, values: Partial<Outline>) {
    change(steps.map(step => step.id === id ? { ...step, ...values } : step));
  }
  function swap(a: Outline, b: Outline) {
    change(steps.map(step => step === a ? b : step === b ? a : step));
  }
  function add(parentId: string) {
    const id = crypto.randomUUID();
    change([...steps, { id, parentId, joins: [], title: "", difficulty: "MEDIUM" }]);
    show(id);
    setSelected(id);
    setLinking(false);
  }
  // The first path is the main one: it gives the place in the list.
  function setPaths(step: Outline, paths: (string | null)[]): Outline {
    const [parentId = null, ...joins] = [...new Set(paths)];
    return { ...step, parentId, joins: joins.filter(id => id !== null) };
  }
  function link(from: string, to: string) {
    setLinking(false);
    if (!canLinkHike(steps, from, to)) return;
    change(steps.map(step => step.id === to ? setPaths(step, [...hikeParents(step), from]) : step));
    setSelected(to);
  }
  function unlink(from: string, to: string) {
    change(steps.map(step => step.id === to ? setPaths(step, hikeParents(step).filter(id => id !== from)) : step));
  }
  function remove(removed: Outline) {
    setRemoving(null);
    setLinking(false);
    // The paths through this step now go straight on.
    change(steps.filter(step => step !== removed).map(step => hikeParents(step).includes(removed.id)
      ? setPaths(step, hikeParents(step).flatMap(id => id === removed.id ? removed.parentId ?? [] : id)) : step));
    if (selected === removed.id) setSelected(steps.find(step => step !== removed)!.id);
  }
  function edit(id: string) {
    show(id);
    requestAnimationFrame(() => {
      const card = document.getElementById("hike-step-" + id);
      card?.scrollIntoView({ block: "start" });
      card?.querySelector<HTMLInputElement>("[name=stepTitle]")?.focus({ preventScroll: true });
    });
  }
  function discard() {
    try { localStorage.removeItem(storageKey); } catch { /* Local drafts are optional. */ }
    setSteps(outline(source));
    show(source[0].id);
    setSelected(source[0].id);
    setLinking(false);
    setRestored(false);
  }
  const name = (step: Outline, i: number) => step.title.trim() || (fr ? `Étape ${i + 1} (sans titre)` : `Step ${i + 1} (untitled)`);

  const index = Math.max(0, steps.findIndex(step => step.id === selected)), chosen = steps[index];
  const difficulties = (step: Outline, i: number, field: boolean) => <span className="hike-choices" role="radiogroup" aria-label={name(step, i)}>
    {HIKE_DIFFICULTIES.map(difficulty => <label key={difficulty} data-difficulty={difficulty}>
      <input type="radio" name={(field ? "stepDifficulty-" : "treeDifficulty-") + step.id} value={difficulty} checked={step.difficulty === difficulty}
        onChange={() => update(step.id, { difficulty })} />
      {hikeDifficultyLabel(difficulty, fr)}
    </label>)}
  </span>;

  return <>
    <section className="hike-steps" ref={root} aria-label={fr ? "Étapes de la randonnée" : "Steps of the hike"}>
      <h2>{fr ? "Étapes de la randonnée" : "Steps of the hike"}</h2>
      <p className="muted">{fr ? "Une étape peut avoir une ou plusieurs suites. Avec plusieurs suites, le lecteur arrive à un croisement et choisit son chemin."
        : "A step can be followed by one or several others. With several, the reader comes to a crossroads and picks a path."}</p>
      {restored && <p className="hike-restored" role="status">
        {fr ? "Étapes non enregistrées récupérées sur cet appareil." : "Unsaved steps were recovered on this device."}
        <button type="button" className="secondary" onClick={discard}>{fr ? "Revenir au plan enregistré" : "Use the saved outline"}</button>
      </p>}
      {steps.map((step, i) => {
        const expanded = open === step.id;
        const siblings = steps.filter(other => other.parentId === step.parentId), rank = siblings.indexOf(step), following = hikeChildren(steps, step.id).length;
        const depth = hikeAncestry(steps, step.id).length - 1, beyond = hikeAfter(steps, step.id);
        return <div className="hike-step-card" id={"hike-step-" + step.id} key={step.id} style={{ marginLeft: `min(${depth * 1.4}rem, ${Math.min(depth, 6) * 3}%)` }}>
          <input type="hidden" name="stepParent" value={step.parentId ?? ""} />
          <input type="hidden" name="stepJoins" value={step.joins.join(" ")} />
          <input type="hidden" name="stepId" value={step.id} />
          <div className="hike-step-head">
            <span className="hike-number" data-difficulty={step.difficulty}>{i + 1}</span>
            <input name="stepTitle" value={step.title} maxLength={CONTENT_LIMITS.title} onChange={event => update(step.id, { title: event.target.value })}
              onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
              aria-label={fr ? `Titre de l’étape ${i + 1}` : `Title of step ${i + 1}`} placeholder={fr ? "Titre de l’étape" : "Step title"} />
            <button type="button" className="secondary" disabled={!rank} onClick={() => swap(step, siblings[rank - 1])}
              aria-label={fr ? `Monter l’étape ${i + 1}` : `Move step ${i + 1} up`}><ArrowUp size={15} /></button>
            <button type="button" className="secondary" disabled={rank === siblings.length - 1} onClick={() => swap(step, siblings[rank + 1])}
              aria-label={fr ? `Descendre l’étape ${i + 1}` : `Move step ${i + 1} down`}><ArrowDown size={15} /></button>
            <button type="button" className="secondary" disabled={steps.length === 1 || step.parentId === null && steps.filter(other => other.parentId === step.id).length > 1} onClick={() => setRemoving(step.id)}
              aria-label={fr ? `Supprimer l’étape ${i + 1}` : `Delete step ${i + 1}`}><Trash2 size={15} /></button>
            <button type="button" className="secondary" aria-expanded={expanded} onClick={() => show(expanded ? "" : step.id)}
              aria-label={fr ? `Texte de l’étape ${i + 1}` : `Text of step ${i + 1}`}><ChevronDown size={15} /></button>
          </div>
          {removing === step.id && <p className="hike-confirm">{fr ? "Supprimer cette étape et son texte ? Les étapes suivantes seront conservées." : "Delete this step and its text? The following steps are kept."}
            <button type="button" className="secondary" onClick={() => remove(step)}>
              {fr ? "Oui, supprimer" : "Yes, delete"}</button>
            <button type="button" className="secondary" onClick={() => setRemoving(null)}>{fr ? "Annuler" : "Cancel"}</button>
          </p>}
          <div className="hike-step-links">
            {step.parentId !== null && <label>{fr ? "Vient après" : "Comes after"}
              <select value={step.parentId} onChange={event => change(steps.map(other => other === step ? setPaths(step, [event.target.value, ...step.joins]) : other))}>
                {steps.map((other, n) => beyond.has(other.id) ? null
                  : <option key={other.id} value={other.id}>{n + 1}. {name(other, n)}</option>)}
              </select></label>}
            {step.joins.length > 0 && <span>{fr ? "Rejointe aussi depuis " : "Also reached from "}
              {step.joins.map(id => steps.findIndex(other => other.id === id) + 1).join(", ")}</span>}
            <button type="button" className="secondary" disabled={steps.length >= MAX_HIKE_STEPS} onClick={() => add(step.id)}
              aria-label={fr ? `Ajouter une suite à l’étape ${i + 1}` : `Add a step after step ${i + 1}`}>
              {following ? <GitBranch size={15} /> : <Plus size={15} />}
              {following ? (fr ? "Ajouter un autre chemin" : "Add another path") : (fr ? "Ajouter une suite" : "Add a next step")}
            </button>
          </div>
          {/* Collapsed editors stay mounted: their text belongs to the form. */}
          {!mounted.includes(step.id) ? <textarea hidden readOnly name="stepBody" value={source.find(other => other.id === step.id)?.bodyMarkdown ?? ""} />
          : <div className="essay-composer" hidden={!expanded}>
            <EuclidInsert fr={fr} />
            <MarkdownEditor mode="prose" name="stepBody" initialValue={source.find(other => other.id === step.id)?.bodyMarkdown ?? ""}
              draftKey={`${draftKey}:step:${step.id}`} required={false} maxLength={CONTENT_LIMITS.markdown} minHeight="16rem"
              ariaLabel={fr ? `Texte de l’étape ${i + 1}` : `Text of step ${i + 1}`} />
          </div>}
        </div>;
      })}
    </section>
    <section className="hike-outline" aria-label={fr ? "Arbre de la randonnée" : "Hike tree"}>
      <h2>{fr ? "Arbre de la randonnée" : "Hike tree"}</h2>
      <p className="muted">{fr ? "Cliquez sur une étape pour la régler. Pour relier deux étapes, tirez le petit rond à droite de la première jusqu’à la seconde, ou utilisez le bouton « Relier à une étape »."
        : "Click a step to set it up. To link two steps, drag the small dot on the right of the first one to the second, or use the “Link to a step” button."}</p>
      <div className="hike-map">
        <HikeGraph steps={steps.map((step, i) => ({ ...step, title: name(step, i) }))} current={chosen.id} completed={[]} fr={fr}
          linking={linking ? chosen.id : null} onLink={link} onSelect={id => { setSelected(id); setLinking(false); }} />
        <div className="hike-tools" onKeyDown={event => { if (event.key === "Escape") setLinking(false); }}>
          <strong>{index + 1}. {name(chosen, index)}</strong>
          {difficulties(chosen, index, false)}
          <div>
            <button type="button" className="secondary" onClick={() => edit(chosen.id)}><Pencil size={14} />{fr ? "Modifier le texte" : "Edit the text"}</button>
            <button type="button" className="secondary" disabled={steps.length >= MAX_HIKE_STEPS} onClick={() => add(chosen.id)}><Plus size={14} />{fr ? "Nouvelle suite" : "New next step"}</button>
            <button type="button" className="secondary" aria-pressed={linking} disabled={!linking && !steps.some(step => canLinkHike(steps, chosen.id, step.id))}
              onClick={() => setLinking(!linking)}>{linking ? <X size={14} /> : <Link2 size={14} />}{linking ? (fr ? "Annuler" : "Cancel") : (fr ? "Relier à une étape" : "Link to a step")}</button>
          </div>
          <span role="status">{linking && (fr ? "Cliquez sur l’étape où ce chemin doit mener." : "Click the step this path should lead to.")}</span>
          {hikeParents(chosen).length > 0 && <ul aria-label={fr ? "Chemins qui mènent à cette étape" : "Paths leading to this step"}>
            {hikeParents(chosen).map(id => {
              const n = steps.findIndex(step => step.id === id);
              return <li key={id}>{fr ? "Depuis " : "From "}{n + 1}. {name(steps[n], n)}
                {hikeParents(chosen).length > 1 && <button type="button" className="secondary" onClick={() => unlink(id, chosen.id)}
                  aria-label={fr ? `Supprimer le chemin depuis l’étape ${n + 1}` : `Remove the path from step ${n + 1}`}><X size={13} /></button>}
              </li>;
            })}
          </ul>}
        </div>
      </div>
      <p className="muted">{fr ? "Difficulté de chaque étape :" : "How hard each step is:"}</p>
      <ol>{steps.map((step, i) => <li key={step.id}>
        <span>{i + 1}. {name(step, i)}</span>
        {difficulties(step, i, true)}
      </li>)}</ol>
    </section>
  </>;
}
