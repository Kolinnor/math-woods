"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";

type Point = { x: number; y: number };
const origin = { x: 0, y: 0 };
const initial = { ...origin, scale: 1 };

function gesture(points: Point[]) {
  const [a, b = a] = points;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}

export function ZoomImage({ src, alt, fr, move }: {
  src: string; alt: string; fr: boolean; move: (delta: number) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const swipe = useRef<Point | null>(null);
  const [position, set] = useState(initial);
  const [failed, fail] = useState(false);

  function change(factor: number, before = origin, after = before) {
    const box = stage.current, img = image.current;
    if (!box || !img) return;
    const w = box.clientWidth, h = box.clientHeight, iw = img.offsetWidth, ih = img.offsetHeight;
    set(old => {
      const scale = Math.min(6, Math.max(1, old.scale * factor));
      function limit(value: number, size: number, space: number) {
        const max = Math.max(0, (size * scale - space) / 2);
        return Math.max(-max, Math.min(max, value));
      }
      return { scale,
        x: limit(after.x + (old.x - before.x) * scale / old.scale, iw, w),
        y: limit(after.y + (old.y - before.y) * scale / old.scale, ih, h)
      };
    });
  }

  function point(event: { clientX: number; clientY: number }) {
    const rect = stage.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
  }
  useLayoutEffect(() => {
    const box = stage.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      change(Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) / 400), point(event));
    }
    function keys(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "+" || event.key === "=") change(1.4);
      else if (event.key === "-") change(1 / 1.4);
      else if (event.key === "0") set(initial);
      else return;
      event.preventDefault();
    }
    const observer = new ResizeObserver(() => set(initial));
    observer.observe(box);
    box.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", keys);
    return () => {
      observer.disconnect();
      box.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keys);
    };
  }, []);
  const percent = Math.round(position.scale * 100);
  return <>
    <div className="mw-zoom-stage" ref={stage} data-zoomed={position.scale > 1}
      onDoubleClick={e => position.scale === 1 ? change(2, point(e)) : set(initial)}
      onPointerDown={e => {
        if (e.button !== 0 || pointers.current.size >= 2) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = point(e);
        swipe.current = position.scale === 1 && pointers.current.size === 0 ? p : null;
        pointers.current.set(e.pointerId, p);
      }} onPointerMove={e => {
        if (!pointers.current.has(e.pointerId)) return;
        const before = gesture([...pointers.current.values()]);
        pointers.current.set(e.pointerId, point(e));
        const after = gesture([...pointers.current.values()]);
        change(before.distance && after.distance ? after.distance / before.distance : 1, before, after);
      }} onPointerUp={e => {
        const from = swipe.current;
        if (!pointers.current.delete(e.pointerId) || !from) return;
        swipe.current = null;
        const to = point(e), dx = to.x - from.x;
        if (Math.abs(dx) > 55 && Math.abs(dx) > 1.5 * Math.abs(to.y - from.y)) move(dx > 0 ? -1 : 1);
      }} onLostPointerCapture={e => {
        if (pointers.current.delete(e.pointerId)) swipe.current = null;
      }}>
      {failed ? <span role="alert">{fr ? "Image indisponible" : "Image unavailable"}</span> :
        <img ref={image} alt={alt} src={src} draggable={false} onError={() => fail(true)}
          onLoad={e => {
            const img = e.currentTarget;
            img.style.width = Math.min(1500, img.naturalWidth * 2) + "px";
            img.closest("figure")?.style.setProperty("--mw-aspect", String(img.naturalWidth / img.naturalHeight));
          }}
          style={{ transform: "translate(" + position.x + "px," + position.y + "px) scale(" + position.scale + ")" }} />}
    </div>
    {!failed && <div className="mw-zoom-tools">
      <button type="button" className="secondary" disabled={position.scale <= 1} aria-label={fr ? "Réduire" : "Zoom out"}
        onClick={() => change(1 / 1.4)}><Minus size={17} /></button>
      <button type="button" className="secondary" aria-label={fr ? "Réinitialiser le zoom" : "Reset zoom"}
        onClick={() => set(initial)}>{percent} % {position.scale > 1 && <RotateCcw size={14} />}</button>
      <button type="button" className="secondary" disabled={position.scale >= 6} aria-label={fr ? "Agrandir" : "Zoom in"}
        onClick={() => change(1.4)}><Plus size={17} /></button>
    </div>}
  </>;
}
