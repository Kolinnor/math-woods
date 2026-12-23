"use client";

import { Check, Flag, House, Lock, Minus, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { HIKE_START, canLinkHike, hikeChildren, hikeDifficultyLabel, hikeNumber, hikeLayout, isHikeOpen, type HikeNode } from "@/lib/hike";

type Props = {
  steps: (HikeNode & { title: ReactNode })[];
  current: string;
  completed: string[];
  fr: boolean;
  onSelect: (id: string) => void;
  // For the author: `linking` is the step a new path starts from.
  linking?: string | null;
  onLink?: (from: string, to: string) => void;
};

const COLUMN = 148, ROW = 86, MARGIN = 78, ZOOMS = [.45, .6, .8, 1];

// The whole tree as a plain diagram, whatever its size.
export function HikeGraph({ steps, current, completed, fr, onSelect, linking = null, onLink }: Props) {
  const [zoom, setZoom] = useState(steps.length > 40 ? 2 : 3);
  const [drag, setDrag] = useState<{ from: string; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => hikeLayout(steps), [steps]);
  const spot = (place: { depth: number; row: number }) => ({ x: MARGIN + place.depth * COLUMN, y: 30 + place.row * ROW });
  const width = 2 * MARGIN + layout.depth * COLUMN, height = layout.rows * ROW + 24, scale = ZOOMS[zoom];
  const author = Boolean(onLink), from = drag?.from ?? linking, here = spot(layout.places.get(current)!);

  useEffect(() => {
    const view = box.current!, x = here.x * scale, y = here.y * scale;
    // Only move when the step is out of sight: the author may be aiming at another one.
    if (x < view.scrollLeft + 60 || x > view.scrollLeft + view.clientWidth - 60) view.scrollLeft = x - view.clientWidth / 2;
    if (y < view.scrollTop + 30 || y > view.scrollTop + view.clientHeight - 60) view.scrollTop = y - view.clientHeight / 2;
  }, [here.x, here.y, scale]);

  const point = (event: PointerEvent) => {
    const frame = sheet.current!.getBoundingClientRect();
    return { x: (event.clientX - frame.left) / scale, y: (event.clientY - frame.top) / scale };
  };
  function drop(event: PointerEvent) {
    if (!drag) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-step]")?.dataset.step;
    setDrag(null);
    if (target && canLinkHike(steps, drag.from, target)) onLink!(drag.from, target);
  }
  const line = (route: { x: number; y: number }[]) => route.slice(1).reduce((d, p, i) => {
    const middle = (route[i].x + p.x) / 2;
    return d + `C${middle} ${route[i].y} ${middle} ${p.y} ${p.x} ${p.y}`;
  }, `M${route[0].x} ${route[0].y}`);

  return <div className="hike-graph">
    <div className="hike-zoom" role="group" aria-label="Zoom">
      <button type="button" className="secondary" disabled={!zoom} onClick={() => setZoom(zoom - 1)} aria-label={fr ? "Réduire" : "Zoom out"}><Minus size={14} /></button>
      <button type="button" className="secondary" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)} aria-label={fr ? "Agrandir" : "Zoom in"}><Plus size={14} /></button>
    </div>
    <div className="hike-graph-scroll" ref={box} tabIndex={0} role="group" aria-label={fr ? "Arbre entier de la randonnée" : "Whole hike tree"}>
      <div style={{ width: width * scale, height: height * scale, margin: "0 auto" }}>
        <div ref={sheet} className={"hike-sheet" + (from ? " is-linking" : "")} style={{ width, height, transform: `scale(${scale})` }}>
          <svg width={width} height={height} aria-hidden="true">
            {layout.paths.map(({ from: a, to, route }) => <g key={a + " " + to} data-difficulty={steps.find(step => step.id === to)!.difficulty}>
              <path className={"hike-path" + (author || completed.includes(a) && (completed.includes(to) || to === current) ? " is-done" : "")} d={line(route.map(spot))} />
            </g>)}
            {drag && <path className="hike-new-path" d={line([spot(layout.places.get(drag.from)!), drag])} />}
          </svg>
          <ol>
            {steps.map(step => {
              const { x, y } = spot(layout.places.get(step.id)!), done = completed.includes(step.id), open = author || isHikeOpen(step, completed);
              const end = !hikeChildren(steps, step.id).length && (author || done);
              const possible = !from || step.id === from || canLinkHike(steps, from, step.id);
              return <li key={step.id} data-step={step.id} data-difficulty={step.difficulty} style={{ left: x - 68, top: y - 15 }}
                className={!open ? "is-locked" : !possible ? "is-out" : from && step.id !== from ? "is-target" : undefined}>
                <button type="button" disabled={!open || !possible} aria-current={step.id === current ? "step" : undefined}
                  onClick={() => linking && linking !== step.id ? onLink!(linking, step.id) : onSelect(step.id)}>
                  <span className="hike-point">{done ? <Check size={15} strokeWidth={3.2} /> : step.id === HIKE_START ? <House size={15} /> : open ? hikeNumber(steps, step.id) : <Lock size={12} />}</span>
                  <span className="hike-label">{end && <Flag size={12} />}<span>{step.title}</span></span>
                  <span className="sr-only">{hikeDifficultyLabel(step.difficulty, fr)}
                    {done && (fr ? ", terminée" : ", completed")}{end && (fr ? ", fin d’un chemin" : ", end of a path")}</span>
                </button>
                {author && <span className="hike-handle" aria-hidden="true" title={fr ? "Tirer vers une autre étape pour les relier" : "Drag to another step to link them"}
                  onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setDrag({ from: step.id, ...point(event) }); }}
                  onPointerMove={event => { if (drag) setDrag({ ...drag, ...point(event) }); }} onPointerUp={drop} onPointerCancel={() => setDrag(null)} />}
              </li>;
            })}
          </ol>
        </div>
      </div>
    </div>
  </div>;
}
