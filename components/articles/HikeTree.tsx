"use client";

import { Check, ChevronLeft, ChevronRight, Flag, Footprints, House, Lock, Map as MapIcon, Mountain } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { hikeScene, landPainter } from "@/lib/hike-scene";
import { TILE } from "@/lib/hike-terrain";
import { HIKE_START, HIKE_DIFFICULTIES, hikeChildren, hikeDifficultyLabel, hikeNumber, isHikeOpen, type HikeNode } from "@/lib/hike";
import { HikeGraph } from "./HikeGraph";

export type TreeStep = HikeNode & { title: ReactNode };
type Props = { steps: TreeStep[]; current: string; completed: string[]; fr: boolean; onSelect: (id: string) => void };

export function HikeTree({ steps, current, completed, fr, onSelect }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const [available, setAvailable] = useState(0);
  const [whole, setWhole] = useState(false);
  // What lies outside the frame: more to see on the left, on the right, and the hiker.
  const [beyond, setBeyond] = useState({ left: false, right: false, away: false });
  const { at, paths, width, height, column, row, land } = useMemo(() => hikeScene(steps, available || 1000), [steps, available]);
  const here = at.get(current)!;
  // Close rows leave less room for the titles: fewer lines, then beside the step.
  const tight = row < 55, lines = row >= 87 ? 3 : row >= 71 ? 2 : 1, small = tight ? .7 : 1;

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => { if (element.clientWidth) setAvailable(element.clientWidth); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [whole]);
  // The land is painted where the reader looks, then a little further.
  useEffect(() => {
    const box = scroller.current, sheet = ground.current;
    if (!box || !sheet || !available) return;
    const shown = new Map<number, HTMLCanvasElement>();
    let frame = 0;
    const range = () => [Math.floor(box.scrollLeft / TILE), Math.floor((Math.min(width, box.scrollLeft + box.clientWidth) - 1) / TILE)];
    const check = () => {
      const [first, last] = range(), seen = Array.from({ length: last - first + 1 }, (_, i) => shown.get(first + i));
      if (seen.every(Boolean)) sheet.dataset.ready = seen[0]!.dataset.painter; else delete sheet.dataset.ready;
    };
    const painter = landPainter(land, (tile, canvas) => {
      const [first, last] = range();
      if (tile < first - 2 || tile > last + 2) return;
      if (shown.get(tile) !== canvas) {
        shown.get(tile)?.remove();
        canvas.style.cssText = `left:${tile * TILE}px;width:${Math.min(width - tile * TILE, TILE)}px;height:${height}px`;
        shown.set(tile, canvas);
        sheet.append(canvas);
      }
      check();
    });
    const look = () => {
      const [first, last] = range();
      for (const [tile, canvas] of shown) if (tile < first - 2 || tile > last + 2) { canvas.remove(); shown.delete(tile); }
      check();
      painter.want([...Array.from({ length: last - first + 1 }, (_, i) => first + i), last + 1, first - 1, last + 2]);
    };
    const moved = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(look); };
    // Let a window being resized settle first.
    const timer = setTimeout(() => { look(); box.addEventListener("scroll", moved, { passive: true }); }, 120);
    return () => {
      clearTimeout(timer); cancelAnimationFrame(frame); box.removeEventListener("scroll", moved); painter.stop();
      shown.forEach(canvas => canvas.remove()); delete sheet.dataset.ready;
    };
  }, [land, available, width, height, whole]);
  useEffect(() => {
    const box = scroller.current;
    // The step before stays in sight, and the next ones have most of the room.
    box?.scrollTo({ left: here.x - Math.min(box.clientWidth / 3, column + 100), top: here.y - box.clientHeight / 2 });
  }, [here.x, here.y, column, whole]);
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const measure = () => {
      const left = box.scrollLeft > 4, right = box.scrollLeft + box.clientWidth < box.scrollWidth - 4, away = here.x < box.scrollLeft + 10 || here.x > box.scrollLeft + box.clientWidth - 10;
      setBeyond(old => old.left === left && old.right === right && old.away === away ? old : { left, right, away });
    };
    measure();
    box.addEventListener("scroll", measure, { passive: true });
    return () => box.removeEventListener("scroll", measure);
  }, [here.x, width, whole]);

  const slide = (left: number) => scroller.current?.scrollTo({ left, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const turn = (way: number) => slide(scroller.current!.scrollLeft + way * scroller.current!.clientWidth * .7);
  // Fingers already slide the landscape: the mouse can pull it too.
  const pull = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerType === "mouse" && event.button === 0) drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft, moved: false };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const from = drag.current;
      if (!from) return;
      if (!event.buttons) { drag.current = null; return; }
      if (!from.moved && Math.abs(event.clientX - from.x) < 5) return;
      if (!from.moved) { from.moved = true; event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.dataset.pulled = ""; }
      event.currentTarget.scrollLeft = from.left - (event.clientX - from.x);
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) { if (!drag.current?.moved) drag.current = null; delete event.currentTarget.dataset.pulled; },
    onPointerCancel(event: PointerEvent<HTMLDivElement>) { drag.current = null; delete event.currentTarget.dataset.pulled; },
    // The end of a pull is not a click on a step.
    onClickCapture(event: MouseEvent) { if (drag.current?.moved) { event.preventDefault(); event.stopPropagation(); } drag.current = null; }
  };

  return <figure className="hike-map">
    {whole ? <HikeGraph steps={steps} current={current} completed={completed} fr={fr} onSelect={id => { setWhole(false); onSelect(id); }} />
      : <div className="hike-window">
        {beyond.left && <button type="button" className="secondary hike-turn" onClick={() => turn(-1)} aria-label={fr ? "Voir plus à gauche" : "See further left"}><ChevronLeft size={20} /></button>}
        {beyond.right && <button type="button" className="secondary hike-turn is-right" onClick={() => turn(1)} aria-label={fr ? "Voir plus à droite" : "See further right"}><ChevronRight size={20} /></button>}
        <div className="hike-scroll" ref={scroller} tabIndex={0} role="group" aria-label={fr ? "Paysage de la randonnée, à faire glisser" : "Landscape of the hike, slide to explore"} {...pull}>
        <div className={"hike-canvas" + (tight ? " is-tight" : "")} style={{ width, height, "--hike-lines": lines } as CSSProperties}>
          <div className="hike-ground" ref={ground} aria-hidden="true" />
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            {/* Only the way already walked is coloured. */}
            {paths.filter(({ from, to }) => completed.includes(from) && (completed.includes(to) || to === current)).map(({ from, to, line }) =>
              <g key={from + " " + to} data-difficulty={steps.find(step => step.id === to)!.difficulty}>
                <path className="hike-path is-done" d={line} />
              </g>)}
          </svg>
          <ol>
            {steps.map(step => {
              const { id } = step, { x, y } = at.get(id)!;
              const done = completed.includes(id), open = isHikeOpen(step, completed);
              const end = done && !hikeChildren(steps, id).length;
              return <li key={id} data-difficulty={step.difficulty} className={open ? undefined : "is-locked"} style={tight ? { left: x - 12, top: y - 12, width: Math.min(240, column - 36) } : { left: x - 74, top: y - 16 }}>
                <button type="button" disabled={!open} aria-current={id === current ? "step" : undefined} onClick={() => onSelect(id)}>
                  <span className="hike-point">{done ? <Check size={17} strokeWidth={3.2} /> : id === HIKE_START ? <House size={15} /> : open ? hikeNumber(steps, id) : <Lock size={13} />}</span>
                  <span className="hike-label">{end && <Flag size={12} />}<span>{step.title}</span></span>
                  <span className="sr-only">{hikeDifficultyLabel(step.difficulty, fr)}
                    {done && (fr ? ", terminée" : ", completed")}{end && (fr ? ", fin d’un chemin" : ", end of a path")}</span>
                </button>
              </li>;
            })}
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element -- a tiny local image */}
          <img className="hike-marker" src="/art/hike-hiker.webp" width={42 * small} height={62 * small} alt="" draggable={false} style={{ left: here.x - 60 * small, top: here.y - 52 * small }} />
        </div>
        </div>
      </div>}
    <figcaption>
      {HIKE_DIFFICULTIES.map(difficulty => <span key={difficulty} data-difficulty={difficulty}><i />{hikeDifficultyLabel(difficulty, fr)}</span>)}
      <span><Check size={14} strokeWidth={3} />{fr ? "Terminée" : "Completed"}</span>
      {!whole && beyond.away && <button type="button" className="secondary" onClick={() => slide(here.x - scroller.current!.clientWidth / 3)}><Footprints size={14} />{fr ? "Revenir au randonneur" : "Back to the hiker"}</button>}
      {steps.length > 1 && <button type="button" className="secondary" aria-pressed={whole} onClick={() => setWhole(!whole)}>
        {whole ? <Mountain size={14} /> : <MapIcon size={14} />}
        {whole ? (fr ? "Revenir au paysage" : "Back to the landscape") : (fr ? "Voir tout l’arbre" : "See the whole tree")}
      </button>}
    </figcaption>
  </figure>;
}
