import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { Bounds, Point } from "@/lib/euclid-map";

type View = Point & { scale: number };
type Size = { width: number; height: number };

function fit(target: Bounds, size: Size): View {
  const scale = Math.min((size.width - 18) / target.width, (size.height - 18) / target.height);
  return {
    scale,
    x: size.width / 2 - (target.x + target.width / 2) * scale,
    y: size.height / 2 - (target.y + target.height / 2) * scale
  };
}

function gesture(points: Map<number, Point>) {
  const [a, b = a] = points.values();
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}

export function useEuclidCamera(bounds: Bounds, size: Size) {
  const svg = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const start = useRef<Point>({ x: 0, y: 0 });
  const dragged = useRef(false);
  const [view, setView] = useState(() => fit(bounds, size));

  useLayoutEffect(() => { setView(fit(bounds, size)); }, [bounds, size]);

  function move(factor: number, anchor: Point = { x: size.width / 2, y: size.height / 2 }, end = anchor) {
    setView(current => {
      const min = fit(bounds, size).scale;
      const scale = Math.min(Math.max(3, min * 5), Math.max(min, current.scale * factor));
      const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
      return {
        scale,
        x: clamp(end.x + (current.x - anchor.x) * scale / current.scale,
          60 - (bounds.x + bounds.width) * scale, size.width - 60 - bounds.x * scale),
        y: clamp(end.y + (current.y - anchor.y) * scale / current.scale,
          60 - (bounds.y + bounds.height) * scale, size.height - 60 - bounds.y * scale)
      };
    });
  }

  useEffect(() => {
    const element = svg.current!;
    let last = -Infinity;
    let direction = 0;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1);
      const now = performance.now();
      if (!delta || (direction === Math.sign(delta) && now - last < 80)) return;
      last = now;
      direction = Math.sign(delta);
      const rect = element.getBoundingClientRect();
      move(1.15 ** -Math.max(-1, Math.min(1, delta / 100)), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [bounds, size]);

  function point(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function release(event: PointerEvent<SVGSVGElement>) {
    pointers.current.delete(event.pointerId);
  }
  const pointerEvents = {
    onPointerDown(event: PointerEvent<SVGSVGElement>) {
      if (event.button !== 0) return;
      const p = point(event);
      if (!pointers.current.size) start.current = p;
      dragged.current = pointers.current.size > 0;
      pointers.current.set(event.pointerId, p);
      (event.target as Element).setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<SVGSVGElement>) {
      const active = pointers.current;
      if (!active.has(event.pointerId)) return;
      const p = point(event);
      if (!dragged.current && Math.hypot(p.x - start.current.x, p.y - start.current.y) < 4) return;
      dragged.current = true;
      const before = gesture(active);
      active.set(event.pointerId, p);
      const after = gesture(active);
      move(before.distance && after.distance ? after.distance / before.distance : 1, before, after);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release
  };
  return { svg, view, move, dragged, pointerEvents, frame: (target = bounds) => setView(fit(target, size)) };
}
