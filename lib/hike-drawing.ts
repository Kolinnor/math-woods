import { hikeChildren, hikeLayout, hikeParents, type HikeDifficulty, type HikeNode } from "./hike";
import { drawAnimal, drawBird, drawCloud, drawSignpost, type Animal } from "./hike-fauna";

// The land crossed by a hike, drawn like the Math Woods logo: flat colours and a thin dark line.
// Each path is the crest of a hill. Hard steps climb rocky ridges, medium ones go up and
// down through the firs, and easy ones wander down through the meadows.
type Point = { x: number; y: number };
type Hill = { trail: Point[]; crest: Point[]; kind: HikeDifficulty; level: number };
export type Shape = { d: string; fill?: string; stroke?: string; width?: number; transform?: string };

export const HIKE_INK = "#14251d", SNOW = "#f4efe2", FIR = "#0c2d22";
const MARGIN = 128, COLUMNS = 4, TOP = 130, BOTTOM = 100;
// How much each kind of step climbs, compared with the one before.
const CLIMB = { EASY: -.8, MEDIUM: .2, HARD: 1 } as const;
const GROUND = { EASY: ["#b3c08f", "#a3b37e"], MEDIUM: ["#6f8f66", "#5f8059"], HARD: ["#a88359", "#96714a"] } as const;

const random = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const line = (points: Point[], closed = false) => points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("") + (closed ? "Z" : "");

// Hard paths are made of steep walls and ledges, the other ones are curves.
function footpath(a: Point, b: Point, kind: HikeDifficulty, seed: number): Point[] {
  const at = (t: number, lift: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - lift });
  if (kind === "HARD") {
    // A path that cannot climb because of its neighbours goes over a pass instead.
    const pass = Math.max(8, Math.min(34, 34 + (b.y - a.y) * .4)), steps = 5;
    const points = [a];
    for (let i = 0; i < steps; i++) {
      const wall = (i + .42 + random(seed + i) * .12) / steps, ledge = (i + 1) / steps;
      const high = (t: number) => Math.sin(t * Math.PI) * pass;
      points.push(at(wall, high(wall) + (b.y < a.y ? 9 : 5)));
      if (i < steps - 1) points.push(at(ledge, high(ledge) - 3));
    }
    return [...points, b];
  }
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24, ease = t * t * (3 - 2 * t), bend = Math.sin(t * Math.PI);
    const lift = kind === "EASY" ? -9 * bend : bend * Math.sin(t * Math.PI * 3 + seed % 2 * Math.PI) * 8;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * ease - lift };
  });
}

// Beyond its path, a hill goes down to the bottom of the picture.
function slope(from: Point, way: 1 | -1, kind: HikeDifficulty, height: number): Point[] {
  const drop = Math.max(60, height + 20 - from.y), reach = 130 + drop * .7;
  return Array.from({ length: 14 }, (_, i) => {
    const t = (i + 1) / 14, rough = kind === "HARD" && i < 13 ? (i % 2 ? 7 : -5) : 0;
    return { x: from.x + way * reach * t, y: from.y + drop * (t * t * (1.9 - .9 * t)) + rough };
  });
}

function heightAt(points: Point[], x: number) {
  if (x < points[0].x || x > points.at(-1)!.x) return null;
  const i = Math.max(1, points.findIndex(p => p.x >= x)), a = points[i - 1], b = points[i];
  return a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x || 1);
}

function fir(x: number, y: number, h: number): Shape[] {
  // The jagged firs of the logo.
  const half = (t: number) => h * t, side = [[.1, .3], [.05, .3], [.18, .53], [.1, .53], [.26, .77], [.15, .77], [.32, 1]];
  const right = side.map(([w, t]) => ({ x: x + half(w), y: y - h * 1.08 + h * t * .98 })), left = side.map(([w, t]) => ({ x: x - half(w), y: y - h * 1.08 + h * t * .98 + h * .02 })).reverse();
  return [{ d: `M${(x - h * .04).toFixed(1)} ${(y - h * .14).toFixed(1)}h${(h * .08).toFixed(1)}V${y.toFixed(1)}h${(-h * .08).toFixed(1)}Z`, fill: "#5b3d20" },
    { d: line([{ x, y: y - h * 1.08 }, ...right, ...left], true), fill: FIR }];
}

function peak(x: number, y: number, h: number, seed: number): Shape[] {
  const w = h * .78, p = (dx: number, dy: number) => ({ x: x + dx * w, y: y - dy * h }), lean = (random(seed) - .5) * .2;
  const top = p(lean, 1);
  return [
    { d: line([p(-2, -1.6), p(-.62, .36), p(-.5, .4), p(-.22, .76), top, p(.3, .7), p(.42, .66), p(.72, .28), p(2, -1.6)], true), fill: "#b9a585" },
    { d: line([top, p(.3, .7), p(.42, .66), p(.72, .28), p(2, -1.6), p(.4, -1.6), p(.28, .2), p(.06, .42), p(.14, .66)], true), fill: "#8f7654" },
    { d: line([p(-.22, .76), top, p(.3, .7), p(.17, .64), p(.08, .74), p(-.04, .62), p(-.12, .73)], true), fill: SNOW }
  ];
}

function cabin(x: number, y: number): Shape[] {
  const box = (dx: number, dy: number, w: number, h: number) => `M${(x + dx).toFixed(1)} ${(y - dy).toFixed(1)}h${w}v${h}h${-w}Z`;
  return [
    { d: box(-17, 19, 34, 20), fill: "#7c5328" },
    { d: [-14, -9, -4].map(dy => `M${(x - 17).toFixed(1)} ${(y + dy).toFixed(1)}h34`).join(""), width: .7 },
    { d: box(9, 39, 6, 14), fill: "#8f7654" },
    { d: line([{ x: x - 23, y: y - 17 }, { x: x - 1, y: y - 38 }, { x: x + 22, y: y - 17 }], true), fill: "#4c331b" },
    { d: box(-11, 13, 8, 14), fill: "#33210f" }, { d: box(3, 13, 8, 7), fill: "#f0cf86" }
  ];
}

export function hikeDrawing<T extends HikeNode>(steps: T[], measuredWidth: number) {
  const available = measuredWidth || 1000;
  const layout = hikeLayout(steps), whole = new Map(steps.map((step, i) => [step.id, { step, i }]));
  const gaps = Math.max(1, layout.rows - 1), row = Math.min(110, Math.max(300 / gaps, Math.min(72, 380 / gaps), 30));
  const column = layout.depth ? Math.min(330, Math.max(148, (available - 2 * MARGIN) / Math.min(COLUMNS, layout.depth))) : 0;
  const width = Math.max(available, 2 * MARGIN + layout.depth * column), left = (width - layout.depth * column) / 2;

  // Altitude follows the difficulty. It fades with distance, so that a long hike stays in the frame.
  const altitude = new Map<string, number>();
  const climb = (id: string): number => {
    if (!altitude.has(id)) {
      const { step } = whole.get(id)!, before = hikeParents(step).map(climb);
      altitude.set(id, before.length ? before.reduce((sum, v) => sum + v, 0) / before.length * .65 + CLIMB[step.difficulty] : 0);
    }
    return altitude.get(id)!;
  };
  steps.forEach(step => climb(step.id));
  // Reserve space for the titles and the scrollbar inside the 44rem viewport.
  // On wide forks reduce the relief, keeping the rows far enough apart to tap.
  const relief = Math.max(0, Math.min(210, 680 - TOP - BOTTOM - (layout.rows - 1) * row));
  const heights = [...altitude.values()], scale = Math.min(76, relief / (Math.max(...heights) - Math.min(...heights) || 1));
  type Stop = { depth: number; row: number };
  const lifts = new Map<Stop, number>();
  for (const [id, place] of layout.places) lifts.set(place, altitude.get(id)! * scale);
  for (const { from, to, route } of layout.paths) route.forEach((stop, i) => {
    if (!lifts.has(stop)) lifts.set(stop, (altitude.get(from)! + (altitude.get(to)! - altitude.get(from)!) * i / (route.length - 1)) * scale);
  });
  // The closest heights to these that keep the order of each column and room for the titles.
  const level = new Map<Stop, number>(), columns = new Map<number, Stop[]>();
  for (const stop of lifts.keys()) columns.set(stop.depth, [...columns.get(stop.depth) ?? [], stop]);
  for (const stops of columns.values()) {
    stops.sort((a, b) => a.row - b.row);
    const groups: { sum: number; count: number }[] = [], mean = (g: { sum: number; count: number }) => g.sum / g.count;
    for (const stop of stops) {
      groups.push({ sum: -lifts.get(stop)!, count: 1 });
      while (groups.length > 1 && mean(groups.at(-2)!) > mean(groups.at(-1)!)) { const last = groups.pop()!; groups.at(-1)!.sum += last.sum; groups.at(-1)!.count += last.count; }
    }
    let i = 0;
    for (const group of groups) for (let n = 0; n < group.count; n++, i++) level.set(stops[i], stops[i].row * row + mean(group));
  }
  const highest = Math.min(...level.values()), lowest = Math.max(...level.values());
  const height = Math.round(Math.max(380, TOP + lowest - highest + BOTTOM)), shift = TOP - highest + (height - TOP - BOTTOM - lowest + highest) / 2;
  const spot = (stop: Stop): Point => ({ x: left + stop.depth * column, y: level.get(stop)! + shift });
  const at = new Map(steps.map(step => [step.id, spot(layout.places.get(step.id)!)]));

  const paths = layout.paths.map(({ from, to, route }) => {
    const { step, i: seed } = whole.get(to)!, stops = route.map(spot);
    const trail = stops.slice(1).flatMap((point, i) => footpath(stops[i], point, step.difficulty, seed * 7 + i).slice(i ? 1 : 0));
    return { from, to, trail, kind: step.difficulty as HikeDifficulty, line: line(trail) };
  });
  const first = at.get(steps[0].id)!, entry = footpath({ x: -20, y: first.y + 16 }, first, "EASY", 1);

  // Where the hiker stands: on the path, just before the step.
  const stand = new Map(steps.map(step => {
    const p = at.get(step.id)!, trail = paths.find(path => path.to === step.id)?.trail ?? entry, x = p.x - 40;
    return [step.id, { x, y: heightAt(trail, x) ?? p.y }];
  }));
  const shapes: Shape[] = [];
  const drawing = { at, stand, paths, width, height, column, row, shapes };
  // The scenery is only shown after measuring the viewport. Keep the step
  // positions for server rendering and hydration, but skip the decorative paths.
  if (!measuredWidth) return drawing;

  const hills: Hill[] = [{ trail: entry, kind: "EASY" as HikeDifficulty }, ...paths].map(({ trail, kind }) => {
    const a = trail[0], b = trail.at(-1)!;
    const crest = [...slope(a, -1, kind, height).reverse(), ...trail, ...slope(b, 1, kind, height)];
    return { trail, crest, kind, level: trail.reduce((sum, p) => sum + p.y, 0) / trail.length };
  }).sort((a, b) => a.level - b.level);

  // What the scenery may not cover: the trails, and the steps with their titles.
  const boxes = steps.map(step => { const p = at.get(step.id)!; return { x: p.x, y: p.y }; }), CELL = 80;
  const cells = new Map<number, { p: Point; trail: Point[] | null }[]>();
  const keep = (p: Point, trail: Point[] | null) => { const cell = Math.floor(p.x / CELL); if (!cells.has(cell)) cells.set(cell, []); cells.get(cell)!.push({ p, trail }); };
  for (const { trail } of hills) for (let x = trail[0].x; x <= trail.at(-1)!.x; x += 6) keep({ x, y: heightAt(trail, x)! }, trail);
  for (const box of boxes) keep(box, null);
  const around = (x: number) => [-1, 0, 1].flatMap(d => cells.get(Math.floor(x / CELL) + d) ?? []);
  const free = (x: number, y: number, w: number, h: number, own?: Point[]) => around(x).every(({ p, trail }) => trail
    ? trail === own || Math.abs(p.x - x) > w + 4 || p.y < y - h - 5 || p.y > y + 5
    : Math.abs(p.x - x) > w + 68 || p.y - 24 > y || p.y + 56 < y - h);
  const surface = (x: number, y: number) => hills.findLast(hill => { const top = heightAt(hill.crest, x); return top !== null && top <= y; });

  // Far away: pale mountains, then hills.
  const far = (base: number, size: number, step: number, seed: number, fill: string, sharp: boolean) => {
    const count = Math.ceil(width / step) + 2, points = Array.from({ length: count }, (_, i) => ({ x: (i - .5) * step + (random(seed + i) - .5) * step * .4, y: base - (i % 2 ? size : size * .3) * (.6 + random(seed * 3 + i) * .4) }));
    const top = sharp ? line(points) : points.map((p, i) => i ? `Q${points[i - 1].x.toFixed(1)} ${points[i - 1].y.toFixed(1)} ${((p.x + points[i - 1].x) / 2).toFixed(1)} ${((p.y + points[i - 1].y) / 2).toFixed(1)}` : `M${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
    shapes.push({ d: `${top}L${width + 60} ${height}L-60 ${height}Z`, fill, stroke: "#8d9384", width: .8 });
  };
  const clouds: number[] = [];
  for (let x = 290, i = 0; x < width; x += 260 + random(i + 60) * 200, i++) clouds.push(x);
  clouds.forEach((x, i) => shapes.push(...drawCloud(x, 48 + random(i + 80) * 34, .75 + random(i + 90) * .5)));
  far(TOP + 70, 105, 95, 5, "#d6d3c0", true);
  far(TOP + 95, 60, 150, 9, "#c3cbb1", false);
  // A distant forest, in the valley.
  let forest = "";
  for (let x = -10, i = 0; x < width + 20; x += 9 + random(i) * 9, i++) {
    const h = 16 + random(i + .4) * 16, y = TOP + 172 + Math.sin(x / 170) * 14;
    forest += line([{ x: x - h * .3, y: y + 12 }, { x: x - h * .12, y: y - h * .4 }, { x, y: y - h }, { x: x + h * .12, y: y - h * .4 }, { x: x + h * .3, y: y + 12 }], true);
  }
  shapes.push({ d: forest, fill: "#93a98c", stroke: "#7d9279", width: .7 });
  far(TOP + 200, 44, 190, 21, "#aebd98", false);
  hills.forEach(({ trail, crest, kind }, n) => {
    if (kind === "HARD") for (const t of [.3, .72]) {
      const i = Math.round(t * (trail.length - 1)), p = trail[i], above = around(p.x).filter(other => other.trail !== trail && other.p.y < p.y - 8).map(other => p.y - other.p.y - (other.trail ? 8 : 60));
      const h = Math.min(t < .5 ? 88 : 70, p.y - 22, ...above);
      if (h > 34) shapes.push(...peak(p.x, p.y + 14, h + 14, n * 5 + i));
    }
    shapes.push({ d: line([...crest, { x: crest.at(-1)!.x, y: height + 20 }], true), fill: GROUND[kind][n % 2] });
    // Rock faces under the ridges.
    if (kind === "HARD") for (let i = 1; i < trail.length - 1; i += 2) {
      const a = trail[i], b = trail[i + 1], deep = 20 + random(n * 11 + i) * 20;
      shapes.push({ d: line([a, b, { x: b.x - 3, y: b.y + deep * .7 }, { x: (a.x + b.x) / 2 - 2, y: b.y + deep * .55 }, { x: a.x + 3, y: a.y + deep }], true), fill: "#6f4d2a", width: .8 });
    }
  });

  const scenery: { y: number; shapes: Shape[] }[] = [];
  const taken: { x: number; y: number; w: number }[] = [];
  const add = (x: number, y: number, w: number, list: Shape[]) => { taken.push({ x, y, w }); scenery.push({ y, shapes: list }); };
  // Streams run down the hills, where they meet neither a path nor a title.
  for (let x = 60, last = -1e9, i = 0; x < width - 40; x += 22, i++) {
    if (x - last < 620) continue;
    for (const top of [height - 210, height - 150, height - 105]) {
      const hill = surface(x, top), bed = Array.from({ length: 16 }, (_, k) => { const t = k / 15; return { x: x + Math.sin(t * 7 + i) * (6 + 16 * t), y: top + (height + 10 - top) * t, w: 2 + 13 * t }; });
      if (!hill || hill.kind === "HARD" || !bed.every(p => surface(p.x - p.w - 6, p.y) === hill && surface(p.x + p.w + 6, p.y) === hill && free(p.x, p.y, p.w + 4, 10))) continue;
      shapes.push({ d: line([...bed.map(p => ({ x: p.x - p.w, y: p.y })), ...bed.map(p => ({ x: p.x + p.w, y: p.y })).reverse()], true), fill: "#b5d0cd" },
        { d: [5, 9, 13].map(k => `M${(bed[k].x - 3).toFixed(1)} ${bed[k].y.toFixed(1)}q3 5 1 11`).join(""), stroke: SNOW, width: 1.4 });
      for (const p of bed) taken.push({ x: p.x, y: p.y, w: p.w + 5 });
      last = x;
      break;
    }
  }
  for (const step of steps) {
    const p = at.get(step.id)!, start = step.parentId === null;
    // A cabin at the start, a flag at the end of every path.
    if (start && p.x > 90) { const x = p.x - 98; add(x, heightAt(entry, x) ?? p.y, 24, cabin(x, heightAt(entry, x) ?? p.y)); }
    else if (!hikeChildren(steps, step.id).length) add(p.x + 27, p.y + 9, 14, [
      { d: `M${(p.x + 27).toFixed(1)} ${(p.y + 10).toFixed(1)}v-50`, width: 2.4 },
      { d: line([{ x: p.x + 28, y: p.y - 40 }, { x: p.x + 51, y: p.y - 32 }, { x: p.x + 28, y: p.y - 23 }], true), fill: "#b4472f" }]);
  }
  hills.forEach(({ trail, kind }, n) => {
    if (kind === "HARD") return;
    // Firs along the medium paths, a bush here and there along the easy ones.
    for (let x = trail[0].x + 12, i = 0; x < trail.at(-1)!.x - 12; x += kind === "MEDIUM" ? 17 : 44, i++) {
      const seed = n * 41 + i, y = heightAt(trail, x)! + 1, h = kind === "MEDIUM" ? 30 + random(seed) * 30 : 24 + random(seed) * 8;
      if (random(seed + .5) < .22 || surface(x, y + 1)?.trail !== trail || taken.some(o => Math.abs(o.x - x) < o.w + 8 && Math.abs(o.y - y) < 60) || !free(x, y, h * .3, h, trail)) continue;
      scenery.push({ y, shapes: kind === "MEDIUM" ? fir(x, y, h) : bush(x, y, h * .42) });
    }
  });
  // A few animals, far from each other: ibexes on the rocks, deer and foxes in the woods, sheep and rabbits in the meadows.
  const herd: Point[] = [], WILD: Record<HikeDifficulty, Animal[]> = { EASY: ["sheep", "rabbit"], MEDIUM: ["deer", "fox"], HARD: ["ibex"] };
  for (let x = 40, n = 500; x < width - 30; x += 31) for (let y = TOP + 30; y < height - 12; y += 29, n++) {
    const hill = surface(x, y - 20);
    if (!hill || random(n) < .5 || surface(x - 22, y - 8) !== hill || surface(x + 22, y - 8) !== hill || herd.some(o => Math.hypot(o.x - x, o.y - y) < 210)
      || !free(x, y, 24, 42) || taken.some(o => Math.abs(o.x - x) < o.w + 24 && Math.abs(o.y - y) < 44)) continue;
    const kinds = WILD[hill.kind];
    herd.push({ x, y });
    add(x, y, 22, drawAnimal(kinds[herd.length % kinds.length], x, y, hill.kind === "EASY" ? 1.15 : 1, random(n + .5) < .5));
  }
  for (let gx = 0, n = 0; gx < width; gx += 44) for (let gy = TOP; gy < height + 20; gy += 38, n++) {
    const x = gx + random(n) * 34, y = gy + random(n + .3) * 26, ground = surface(x, y - 14)?.kind, dice = random(n + .7);
    if (!ground) continue;
    const place = (w: number, h: number, list: () => Shape[]) => { if (free(x, y, w, h) && taken.every(o => Math.abs(o.x - x) > o.w + w || Math.abs(o.y - y) > 40)) add(x, y, w, list()); };
    if (ground === "MEDIUM" && dice < .72) place(12, 38, () => fir(x, y, 30 + random(n + .9) * 16));
    else if (ground === "HARD" && dice < .5) place(11, 12, () => [{ d: line([{ x: x - 11, y }, { x: x - 6, y: y - 9 }, { x: x + 3, y: y - 11 }, { x: x + 11, y }], true), fill: "#c4ad89" }]);
    else if (ground === "EASY" && dice < .07 && taken.every(o => o.w !== 34 || Math.hypot(o.x - x, o.y - y) > 230)) place(34, 18, () => [{ d: `M${(x - 32).toFixed(1)} ${(y - 7).toFixed(1)}q8 -11 30 -9q34 -2 34 8q-6 10 -34 8q-26 1 -30 -7Z`, fill: "#b5d0cd" }, { d: `M${(x - 12).toFixed(1)} ${(y - 9).toFixed(1)}h16m-6 5h14`, stroke: SNOW, width: 1.4 }, ...drawAnimal("duck", x + 12, y - 6, .9, random(n + .2) < .5)]);
    else if (ground === "EASY" && dice < .24) place(10, 22, () => bush(x, y, 10));
    else if (ground === "EASY" && dice < .6) place(5, 8, () => [{ d: `M${(x - 5).toFixed(1)} ${(y - 5).toFixed(1)}l3 5l2 -8l2 8l4 -5`, width: 1 }]);
  }
  scenery.sort((a, b) => a.y - b.y).forEach(item => shapes.push(...item.shapes));
  // Trails come last: where two of them cross without meeting, one passes over the other.
  for (const { trail } of hills) shapes.push({ d: line(trail), width: 8.4 }, { d: line(trail), stroke: "#eadcbb", width: 6 });

  // A signpost where paths part, smaller if there is a title just above.
  for (const step of steps) {
    const p = at.get(step.id)!, ways = paths.filter(path => path.from === step.id).map(path => ({ kind: path.kind, end: at.get(path.to)!, start: heightAt(path.trail, p.x + 60) ?? p.y })).sort((a, b) => a.start - b.start || a.end.y - b.end.y);
    if (ways.length < 2) continue;
    const room = Math.min(...boxes.filter(o => Math.abs(o.x - p.x) < 90 && o.y < p.y).map(o => p.y + 12 - o.y - 56), 1e3);
    shapes.push(...drawSignpost(p.x + 33, p.y + 12, Math.max(.6, Math.min(1, room / (20 + ways.length * 11))), ways.map(way => ({ kind: way.kind, tilt: Math.max(-16, Math.min(16, (way.end.y - p.y) / 6)) }))));
  }
  // Birds, in the open sky.
  for (let x = 240, i = 0; x < width - 40; x += 230 + random(i + 30) * 190, i++) {
    const y = 58 + random(i + 40) * 75;
    if (clouds.some(cloud => x > cloud - 130 && x < cloud + 70) || [-30, 0, 30].some(d => around(x + d).some(({ p }) => Math.abs(p.x - x) < 70 && p.y < y + 65))) continue;
    for (let k = 0; k < 2 + Math.floor(random(i + 50) * 3); k++) shapes.push(drawBird(x + k * 19 - (k % 2) * 6, y + (k % 2 ? -11 : k * 4), .8 + random(i + k) * .35));
  }

  return drawing;
}

function bush(x: number, y: number, r: number): Shape[] {
  const n = (v: number) => v.toFixed(1);
  return [{ d: `M${n(x - r)} ${n(y)}q${n(-r * .5)} ${n(-r)} ${n(r * .4)} ${n(-r)}q${n(r * .5)} ${n(-r * 1.1)} ${n(r * 1.1)} 0q${n(r)} ${n(-r * .1)} ${n(r * .5)} ${n(r)}Z`, fill: "#4d6f4a" }];
}
