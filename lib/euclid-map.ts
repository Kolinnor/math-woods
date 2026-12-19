import type { Proposition } from "./euclid.ts";

export type Point = { x: number; y: number };
export type Bounds = Point & { width: number; height: number };
export type BookZone = Point & {
  book: number; count: number; radius: number;
  color: string; fill: string; numberColor: string;
};
export type MapNode = Proposition & Point & { zone: BookZone; radius: number };
export type Citation = { source: MapNode; target: MapNode };

const palette = ["#175d42", "#80500e", "#315e9d", "#815482", "#80702f", "#a6444e", "#337a78",
  "#565994", "#836247", "#52753a", "#a04f74", "#39618d", "#8a544b"];
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

// Pack only the books that have propositions. On a phone the columns become rows.
function placeBooks(nodes: Proposition[], portrait: boolean) {
  const counts = new Map<number, number>();
  for (const p of nodes) counts.set(p.book, (counts.get(p.book) ?? 0) + 1);
  const zones: BookZone[] = [...counts].sort(([a], [b]) => a - b).map(([book, count]) => {
    const color = palette[book - 1];
    // Book II also differs in lightness, even when green and ochre look similar.
    const fill = book === 2 ? "#f2b83f" : color;
    const numberColor = book === 2 ? "#38240b" : "#ffffff";
    return { book, count, color, fill, numberColor, x: 0, y: 0, radius: 48 + 36 * Math.sqrt(count) };
  });
  const rows = Math.max(1, Math.round(Math.sqrt(zones.length * .8)));
  let x = 0;
  for (let i = 0; i < zones.length;) {
    const column = zones.slice(i, i + ((zones.length - i) % rows || rows));
    const widest = Math.max(...column.map(z => z.radius));
    const height = column.reduce((sum, z) => sum + 2 * z.radius + 32, 0);
    let y = -height / 2;
    for (const zone of column) {
      zone.x = x + widest;
      zone.y = y + zone.radius + 16;
      y += 2 * zone.radius + 32;
      if (portrait) [zone.x, zone.y] = [zone.y, zone.x];
    }
    i += column.length;
    x += widest * 2 + 40;
  }
  return zones;
}

// Start from evenly spaced sunflower seeds. Swap positions within each book to
// shorten citations while keeping each book in its own zone.
function shortenLinks(points: MapNode[], links: Citation[]) {
  const adjacent = new Map(points.map(node => [node, [] as MapNode[]]));
  for (const { source, target } of links) {
    adjacent.get(source)!.push(target);
    adjacent.get(target)!.push(source);
  }
  function cost(node: MapNode, position: Point, other: MapNode) {
    let length = 0;
    for (const near of adjacent.get(node)!) {
      if (near === other) continue;
      const weight = near.book === node.book ? 1 : .45;
      length += weight * Math.hypot(position.x - near.x, position.y - near.y);
    }
    return length;
  }
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (const [i, a] of points.entries()) {
      for (let j = i + 1; j < points.length && points[j].book === a.book; j++) {
        const b = points[j];
        if (cost(a, b, b) + cost(b, a, a) + 1 >= cost(a, a, b) + cost(b, b, a)) continue;
        [a.x, b.x] = [b.x, a.x];
        [a.y, b.y] = [b.y, a.y];
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (const node of points) node.radius = Math.min(24, 16 + 2 * Math.sqrt(adjacent.get(node)!.length));
}

export function zoneBounds(zone: BookZone): Bounds {
  const r = zone.radius;
  return { x: zone.x - r, y: zone.y - r, width: 2 * r, height: 2 * r };
}

// Prefer straight lines. On selection try shallow curves to keep the highlighted
// citation from passing through a third proposition (especially across books).
export function citationPath({ source: a, target: b }: Citation, points: MapNode[]) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const nx = -dy / length, ny = dx / length;
  let bend = 0, best = Infinity;
  for (const offset of [0, 40, -40, 85, -85, 140, -140]) {
    if (Math.abs(offset) > length * .5 || best === 0) break;
    let penalty = Math.abs(offset);
    for (const p of points) {
      const x = p.x - a.x, y = p.y - a.y;
      const t = (x * dx + y * dy) / (length * length);
      if (t <= 0 || t >= 1 || p === b) continue;
      const distance = Math.abs(x * nx + y * ny - 2 * t * (1 - t) * offset);
      penalty += Math.max(0, p.radius + 5 - distance) ** 2 * 4;
    }
    if (penalty < best) { best = penalty; bend = offset; }
  }
  return `M${a.x} ${a.y} Q${a.x + dx / 2 + bend * nx} ${a.y + dy / 2 + bend * ny} ${b.x} ${b.y}`;
}

export function euclidMap(nodes: Proposition[], portrait = false) {
  const zones = placeBooks(nodes, portrait);
  const points = zones.flatMap(zone => nodes.filter(p => p.book === zone.book)
    .sort((a, b) => a.number - b.number || a.slug.localeCompare(b.slug))
    .map((node, i) => {
      const angle = i * goldenAngle + .7 * zone.book;
      const distance = zone.count === 1 ? 0 : 36 * Math.sqrt(i + .5);
      return { ...node, zone, radius: 0, x: zone.x + distance * Math.cos(angle), y: zone.y + 13 + distance * Math.sin(angle) };
    }));
  const bySlug = new Map(points.map(p => [p.slug, p]));
  const links: Citation[] = [];
  for (const source of points) {
    for (const slug of source.cites) {
      const target = bySlug.get(slug);
      if (target && target !== source) links.push({ source, target });
    }
  }
  shortenLinks(points, links);
  if (!zones.length) return { zones, points, links, bySlug, bounds: { x: 0, y: 0, width: 1, height: 1 } };
  const x = Math.min(...zones.map(z => z.x - z.radius));
  const y = Math.min(...zones.map(z => z.y - z.radius));
  const width = Math.max(...zones.map(z => z.x + z.radius)) - x;
  const height = Math.max(...zones.map(z => z.y + z.radius)) - y;
  return { zones, points, links, bySlug, bounds: { x, y, width, height } };
}
