import { TILE, paintTerrain, terrainDetail, type Place, type TerrainScene, type Trail } from "./hike-terrain";
import { BRIDGE, bridgeLift, type Bridge, type Spot, type Way } from "./hike-decor";
import { hikeChildren, hikeLayout, type HikeNode } from "./hike";

export const HORIZON = 150;
const MARGIN = 100;
const HARDNESS = { EASY: 0, MEDIUM: .5, HARD: 1 } as const;
type Point = Spot;

// Footpaths wind a little. The same points draw the land and the coloured line.
function footpath(a: Point, b: Point, from: number, to: number, seed: number, wind = 1): Trail {
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32, ease = t * t * (3 - 2 * t), bend = Math.sin(t * Math.PI) ** 2;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * ease + wind * bend * (Math.sin(t * 11 + seed * 2.1) * 7 + Math.sin(t * 5 + seed) * 6), hard: from + (to - from) * ease };
  });
}

function meetings(one: Point[], two: Point[]) {
  const found: (Point & { i: number; j: number; sine: number })[] = [];
  for (let i = 1; i < one.length; i++) for (let j = 1; j < two.length; j++) {
    const a = one[i - 1], b = one[i], c = two[j - 1], d = two[j];
    if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x)) continue;
    const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y, cross = ux * vy - uy * vx;
    if (!cross) continue;
    const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / cross, s = ((c.x - a.x) * uy - (c.y - a.y) * ux) / cross;
    if (t >= 0 && t < 1 && s >= 0 && s < 1) found.push({ x: a.x + ux * t, y: a.y + uy * t, i: i - 1 + t, j: j - 1 + s, sine: Math.abs(cross) / Math.hypot(ux, uy) / Math.hypot(vx, vy) });
  }
  return found;
}

// The points of a path every `step`, at most `reach` away from one of its points.
function around(trail: Point[], from: number, reach: number, step: number) {
  const side = (way: 1 | -1) => {
    const list: Point[] = [];
    let k = way > 0 ? Math.floor(from) + 1 : Math.ceil(from) - 1, here = along(trail, from), left = step;
    while (trail[k] && list.length < Math.round(reach / step)) {
      const far = Math.hypot(trail[k].x - here.x, trail[k].y - here.y);
      if (far < left) { left -= far; here = trail[k]; k += way; continue; }
      here = { x: here.x + (trail[k].x - here.x) * left / far, y: here.y + (trail[k].y - here.y) * left / far };
      list.push(here); left = step;
    }
    return list;
  };
  return [...side(-1).reverse(), along(trail, from), ...side(1)];
}
function along(trail: Point[], at: number): Point {
  const i = Math.min(trail.length - 2, Math.floor(at)), t = at - i;
  return { x: trail[i].x + (trail[i + 1].x - trail[i].x) * t, y: trail[i].y + (trail[i + 1].y - trail[i].y) * t };
}

// About five columns fit on the screen: the rest of the hike is reached by sliding sideways.
const COLUMNS = 4;

// The whole hike and the land it crosses.
export function hikeScene<T extends HikeNode>(steps: T[], available: number) {
  // The rows get closer rather than make the reader scroll down, up to about fifteen of them.
  const layout = hikeLayout(steps), gaps = Math.max(1, layout.rows - 1), row = Math.min(104, Math.max(300 / gaps, Math.min(72, 360 / gaps), 30));
  const column = layout.depth ? Math.min(330, Math.max(148, (available - 2 * MARGIN) / Math.min(COLUMNS, layout.depth))) : 0;
  const width = Math.max(available, 2 * MARGIN + layout.depth * column), height = Math.round(Math.max(360, HORIZON + 90 + (layout.rows - 1) * row));
  const left = (width - layout.depth * column) / 2;
  const spot = (place: { depth: number; row: number }) =>
    ({ x: left + place.depth * column, y: (height + HORIZON - 34 - (layout.rows - 1) * row) / 2 + place.row * row });
  const at = new Map(steps.map(step => [step.id, spot(layout.places.get(step.id)!)]));
  const whole = new Map(steps.map((step, i) => [step.id, { step, i }]));
  const hardness = (id: string) => HARDNESS[whole.get(id)!.step.difficulty];
  const calm = new Set<number>();
  const trace = () => layout.paths.map(({ from, to, route }, n) => {
    const seed = whole.get(to)!.i, stops = route.map(spot), last = stops.length - 1, a = hardness(from), b = hardness(to);
    const trail = stops.slice(1).flatMap((point, i) => footpath(stops[i], point, a + (b - a) * i / last, a + (b - a) * (i + 1) / last, seed, calm.has(n) ? 0 : Math.min(1, row / 72)).slice(i ? 1 : 0));
    return { from, to, trail };
  });
  // Paths only cross where the graph makes them: those that touch because they wind are straightened.
  const crossings = (paths: ReturnType<typeof trace>) => paths.flatMap((one, a) => paths.slice(a + 1).flatMap((two, k) => {
    const met = meetings(one.trail, two.trail), shared = [one.from, one.to].find(id => id === two.from || id === two.to);
    const real = shared ? met.filter(p => Math.hypot(p.x - at.get(shared)!.x, p.y - at.get(shared)!.y) > 24) : met;
    return real.length ? [{ a, b: a + 1 + k, shared: !!shared, met: real }] : [];
  }));
  let traced = trace(), crossed = crossings(traced);
  if (crossed.some(({ shared, met }) => shared || met.length > 1)) {
    for (const { a, b, shared, met } of crossed) if (shared || met.length > 1) { calm.add(a); calm.add(b); }
    traced = trace(); crossed = crossings(traced);
  }
  // One path goes over the other. Where there is no room for a bridge, a signpost tells them apart.
  const points = crossed.flatMap(({ a, b, met }) => met.map(p => {
    const flat = (n: number, at: number) => { const [from, to] = [along(traced[n].trail, Math.max(0, at - 1)), along(traced[n].trail, Math.min(traced[n].trail.length - 1, at + 1))]; return Math.abs((to.y - from.y) / (to.x - from.x || 1)); };
    const first = flat(a, p.i) <= flat(b, p.j);
    return { x: p.x, y: p.y, sine: p.sine, over: first ? a : b, under: first ? b : a, on: first ? p.i : p.j, below: first ? p.j : p.i };
  }));
  const bridges: (Bridge & { over: number; under: Spot; on: number; below: number; low: number })[] = [], signs: (Point & { ways: Way[] })[] = [];
  const grouped = new Set<number>();
  points.forEach((p, i) => {
    if (grouped.has(i)) return;
    const near = points.flatMap((other, k) => !grouped.has(k) && Math.hypot(other.x - p.x, other.y - p.y) < 40 ? [k] : []), opening = 5.4 / p.sine;
    const clear = [...at.values()].every(place => Math.hypot(place.x - p.x, place.y - p.y) > opening + 46);
    if (near.length === 1 && p.sine > .4 && clear) {
      const deck = around(traced[p.over].trail, p.on, opening + 21, 1.5), exit = around(traced[p.under].trail, p.below, BRIDGE.half / p.sine, 1);
      const under = exit[0].y > exit.at(-1)!.y ? exit[0] : exit.at(-1)!;
      bridges.push({ deck, opening, under, over: p.over, low: p.under, on: p.on, below: p.below });
      return;
    }
    near.forEach(k => grouped.add(k));
    if (signs.some(other => Math.hypot(other.x - p.x, other.y - p.y) < 70)) return;
    const x = near.reduce((sum, k) => sum + points[k].x, 0) / near.length, y = near.reduce((sum, k) => sum + points[k].y, 0) / near.length;
    signs.push({ x, y, ways: [...new Set(near.flatMap(k => [points[k].over, points[k].under]))].map(n => ({ hard: hardness(traced[n].to), rise: at.get(traced[n].to)!.y - y })) });
  });
  // The coloured line climbs on the bridges, and disappears below them.
  const paths = traced.map((path, n) => {
    let points: (Point & { hidden?: boolean })[] = path.trail.slice(1).flatMap((b, i) => { const a = path.trail[i], count = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 2)); return Array.from({ length: count }, (_, k) => ({ x: a.x + (b.x - a.x) * k / count, y: a.y + (b.y - a.y) * k / count })); });
    points.push(path.trail.at(-1)!);
    for (const { deck, over, low } of bridges) if (over === n || low === n) points = points.map(p => {
      let k = 0, best = 1e9;
      deck.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < best) { best = d; k = i; } });
      const lift = bridgeLift(k / (deck.length - 1) * 2 - 1);
      if (over === n) return best < 3 ? { ...p, y: p.y - lift } : p;
      const below = p.y > deck[k].y ? best : -best;
      return best < 40 && below < BRIDGE.half + 1 && below > -(BRIDGE.half + lift + BRIDGE.rail) ? { ...p, hidden: true } : p;
    });
    const line = points.map((p, i) => p.hidden ? "" : `${!i || points[i - 1].hidden ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
    return { ...path, line };
  });
  // The hiker comes from somewhere.
  const edges: Trail[] = steps.flatMap((step, i) => {
    const point = at.get(step.id)!, hard = hardness(step.id);
    return step.parentId === null ? [footpath({ x: -8, y: point.y + (i % 3 - 1) * 12 }, point, hard, hard, i)] : [];
  });
  const places: Place[] = steps.map(step => ({ ...at.get(step.id)!, hard: hardness(step.id),
    // The signpost of a crossroads has a board for each path.
    ways: hikeChildren(steps, step.id).length > 1 ? paths.filter(path => path.from === step.id).map(path => ({ hard: hardness(path.to), rise: at.get(path.to)!.y - at.get(step.id)!.y })) : undefined,
    site: whole.get(step.id)!.step.parentId === null ? "town" : hikeChildren(steps, step.id).length ? undefined : "chalet" }));
  const land: TerrainScene = { width, height, horizon: HORIZON, trails: [...edges, ...paths.map(path => path.trail)], places, bridges: bridges.map(({ deck, opening, under }) => ({ deck, opening, under })), signs, seed: steps.length };
  return { at, paths, width, height, column, row, land: JSON.stringify(land) };
}

// The last tiles stay in memory: going back is immediate.
const KEPT = 14;
const painted = new Map<string, HTMLCanvasElement>();

// Paints the tiles of a landscape on demand, the first wanted first.
export function landPainter(land: string, show: (tile: number, canvas: HTMLCanvasElement) => void, helpers = 3) {
  const scene = JSON.parse(land) as TerrainScene, detail = terrainDetail(Math.min(1400, scene.width), scene.height), tiles = Math.ceil(scene.width / TILE);
  const busy = new Map<Worker, number>(), most = Math.max(1, Math.min(helpers, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  let queue: number[] = [], onPage = typeof OffscreenCanvas === "undefined", later: ReturnType<typeof setTimeout> | undefined, stopped = false;
  const key = (tile: number) => tile + land, edges = (tile: number) => [tile * TILE, Math.min(scene.width, (tile + 1) * TILE)] as const;
  const done = (tile: number, canvas: HTMLCanvasElement) => {
    painted.delete(key(tile));
    painted.set(key(tile), canvas);
    if (painted.size > KEPT) painted.delete(painted.keys().next().value!);
    show(tile, canvas);
  };
  const halt = () => { clearTimeout(later); later = undefined; busy.forEach((_, worker) => worker.terminate()); busy.clear(); };
  const paintHere = () => {
    later = undefined;
    const tile = queue.shift();
    if (tile === undefined) return;
    const canvas = document.createElement("canvas");
    paintTerrain(canvas, scene, detail, ...edges(tile));
    canvas.dataset.painter = "page";
    done(tile, canvas);
    if (queue.length) later = setTimeout(paintHere, 60);
  };
  const give = (worker: Worker) => {
    const tile = queue.shift();
    if (tile === undefined) { busy.delete(worker); worker.terminate(); return; }
    busy.set(worker, tile);
    const [from, to] = edges(tile);
    worker.postMessage({ scene, detail, from, to });
  };
  const start = () => {
    if (stopped || !queue.length) return;
    if (onPage) { later ??= setTimeout(paintHere, 0); return; }
    try {
      while (queue.length && busy.size < most) {
        const worker = new Worker(new URL("./hike-terrain.worker.ts", import.meta.url));
        worker.onmessage = ({ data: bitmap }: MessageEvent<ImageBitmap>) => {
          const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
          canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
          bitmap.close();
          canvas.dataset.painter = "worker";
          const tile = busy.get(worker)!;
          give(worker);
          done(tile, canvas);
        };
        // Leaving the page also interrupts the workers: nothing to report, and no need to paint at once.
        worker.onerror = event => { event.preventDefault(); retreat(500); };
        give(worker);
      }
    } catch { retreat(0); }
  };
  const retreat = (delay: number) => {
    if (onPage || stopped) return;
    onPage = true;
    queue = [...busy.values(), ...queue];
    halt();
    later = setTimeout(paintHere, delay);
  };
  return {
    want(wanted: number[]) {
      const list = [...new Set(wanted)].filter(tile => tile >= 0 && tile < tiles), running = new Set(busy.values());
      queue = list.filter(tile => !painted.has(key(tile)) && !running.has(tile));
      for (const tile of list) { const canvas = painted.get(key(tile)); if (canvas) done(tile, canvas); }
      start();
    },
    stop() { stopped = true; queue = []; halt(); }
  };
}
