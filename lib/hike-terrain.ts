import { drawAnimal, drawBird, type Animal } from "./hike-animals";
import { drawBalloon, drawBridge, drawGlider, drawHalt, drawSign, type Bridge, type Halt, type Spot, type Way } from "./hike-decor";

// Paints the land crossed by a hike, seen from a ridge: lakes around
// the easy steps, forests around the medium ones, mountains around the hard ones.
// A small town stands at the start, and a chalet at the end of every path.
export type TrailPoint = { x: number; y: number; hard: number };
export type Trail = TrailPoint[];
export type Place = TrailPoint & { site?: "town" | "chalet"; ways?: Way[] };
export type TerrainScene = { width: number; height: number; horizon: number; trails: Trail[]; places: Place[]; bridges: Bridge[]; signs: (Spot & { ways: Way[] })[]; seed: number };
type Color = [number, number, number];
type Context = CanvasRenderingContext2D;
// Kept out of the graphics card: thousands of small copies back and forth would be slower.
const SOFTWARE = { willReadFrequently: true };

// The same code runs in a worker, or in the page of a browser without OffscreenCanvas.
function sheet(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  return typeof document === "undefined" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const smooth = (low: number, high: number, v: number) => { const t = clamp((v - low) / (high - low)); return t * t * (3 - 2 * t); };
const blend = (a: Color, b: Color, t: number): Color => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

// The current colour, mixed in place: one array per pixel would triple the painting time.
let red = 0, green = 0, blue = 0;
const start = (r: number, g: number, b: number) => { red = r; green = g; blue = b; };
const over = (r: number, g: number, b: number, t: number) => { red += (r - red) * t; green += (g - green) * t; blue += (b - blue) * t; };

// Integer noise: the same land at every visit.
function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Drawn once: the land asks for noise tens of millions of times.
const lattice = new Float32Array(65536);
for (let k = 0; k < 65536; k++) lattice[k] = hash(k & 255, k >> 8);
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const s = u * u * u * (u * (u * 6 - 15) + 10), t = v * v * v * (v * (v * 6 - 15) + 10);
  const row = (j & 255) << 8, below = ((j + 1) & 255) << 8, left = i & 255, right = (i + 1) & 255;
  const a = lattice[row | left], b = lattice[below | left];
  const top = a + (lattice[row | right] - a) * s, low = b + (lattice[below | right] - b) * s;
  return top + (low - top) * t;
}
function fractal(x: number, y: number, octaves: number) {
  let sum = 0, size = .5;
  for (let i = 0; i < octaves; i++, size /= 2, x = x * 2.03 + 17.1, y = y * 2.03 + 9.7) sum += noise(x, y) * size;
  return sum;
}
// Mountain crests. Each octave is turned, otherwise the slopes follow the grid of the noise.
function ridges(x: number, y: number) {
  let sum = 0, size = .54, weight = 1;
  for (let i = 0; i < 5; i++, size *= .46) {
    const n = (1 - Math.abs(noise(x, y) * 2 - 1)) ** 2 * weight;
    weight = clamp(n * 1.8);
    sum += n * size;
    const turned = x * 1.62 + y * 1.18 + 11.3;
    y = y * 1.62 - x * 1.18 + 5.9; x = turned;
  }
  return sum;
}

type Species = "spruce" | "fir" | "pine" | "larch" | "oak" | "birch" | "poplar" | "bush" | "dead";
type Sprite = { image: HTMLCanvasElement | OffscreenCanvas; tall: number };
const SPRITE = { width: 96, height: 128, foot: 124 };

// One tree, drawn needle by needle or leaf by leaf from its own seed.
function tree(species: Species, seed: number): Sprite {
  const image = sheet(SPRITE.width, SPRITE.height), c = image.getContext("2d", SOFTWARE) as Context;
  let drawn = 0;
  const random = () => hash(seed * 131 + drawn++, seed * 17 + species.length * 71 + species.charCodeAt(1)), between = (low: number, high: number) => low + random() * (high - low);
  const foot = SPRITE.foot, bend = between(-3, 3), trunk = (color: string, width: number, top: number) => {
    c.strokeStyle = color; c.lineCap = "round";
    for (let i = 0; i < 12; i++) { const t = i / 12, u = (i + 1) / 12; c.lineWidth = width * (1 - t * .65); c.beginPath(); c.moveTo(48 + bend * t * t, foot - (foot - top) * t); c.lineTo(48 + bend * u * u, foot - (foot - top) * u); c.stroke(); }
  };
  if (species === "spruce" || species === "fir" || species === "larch") {
    const top = between(6, 26), low = foot - between(4, 16), wide = species === "spruce" ? between(15, 23) : species === "fir" ? between(23, 32) : between(17, 26);
    const golden = random() < .25, tiers = Math.round(between(13, 20)), warm = between(-6, 14), lean = between(-.12, .12), gap = between(0, 1), power = between(.75, 1.1);
    trunk("#3a2d20", 4.4, top + 6);
    for (let i = 0; i < tiers; i++) {
      const t = (i + .4) / tiers, y0 = mix(top, low, t), missing = random() < .1 ? .55 : 1;
      for (const side of [-1, 1]) {
        const reach = (2 + wide * t ** power) * between(.72, 1.12) * missing * (1 + side * lean), sag = species === "spruce" ? between(.22, .5) : between(.05, .3);
        const needles = Math.round(12 + reach * (species === "larch" ? 2 : 3));
        for (let n = 0; n < needles; n++) {
          const u = Math.sqrt(random()), px = 48 + bend * (1 - t) ** 2 + side * u * reach, py = y0 + u * reach * sag + between(-1.4, 3) * (1.3 - u * .6);
          const light = clamp(.46 - side * u * .34 + between(-.24, .26) - (py - y0 - u * reach * sag) * .07 + (gap - .5) * .1);
          c.strokeStyle = species === "larch" ? (golden ? `rgb(${70 + light * 88 + warm} ${66 + light * 70} ${28 + light * 28})` : `rgb(${40 + light * 78 + warm} ${54 + light * 78} ${28 + light * 30})`)
            : species === "fir" ? `rgb(${24 + light * 50 + warm * .6} ${42 + light * 62} ${36 + light * 40})` : `rgb(${26 + light * 64 + warm} ${40 + light * 66 + warm * .5} ${26 + light * 26})`;
          c.lineWidth = between(1, 2.3); c.beginPath(); c.moveTo(px, py); c.lineTo(px + side * between(1, 4.5), py + between(1.5, 5.5)); c.stroke();
        }
      }
    }
    return { image, tall: 1.12 };
  }
  if (species === "dead") {
    trunk("#77695a", 4, between(28, 50));
    for (let i = 0; i < 13; i++) { const y0 = between(44, 104), side = random() < .5 ? -1 : 1, reach = between(5, 17); c.strokeStyle = random() < .5 ? "#8b7d6c" : "#5f5347"; c.lineWidth = between(.7, 1.5); c.beginPath(); c.moveTo(48, y0); c.quadraticCurveTo(48 + side * reach * .6, y0 - 1, 48 + side * reach, y0 - between(2, 9)); c.stroke(); }
    return { image, tall: .95 };
  }
  // Rounded crowns, made of clumps of leaves.
  const pine = species === "pine", bush = species === "bush", crown = bush ? 12 : between(23, 31) * (species === "birch" ? .68 : species === "poplar" ? .42 : 1);
  const top = bush ? foot - between(16, 26) : species === "poplar" ? 6 : between(12, 34), base = bush ? foot - 3 : foot - between(18, 30) - (pine ? 18 : 0);
  const palettes: Color[][] = pine ? [[[34, 50, 34], [104, 122, 74]]] : species === "birch" ? [[[74, 86, 34], [178, 180, 86]], [[116, 96, 30], [214, 184, 84]]]
    : [[[38, 54, 26], [122, 138, 64]], [[46, 62, 30], [142, 148, 70]], [[58, 60, 26], [156, 146, 66]], [[84, 60, 28], [178, 128, 60]], [[78, 46, 28], [164, 96, 54]]];
  const [dark, bright] = palettes[random() < .72 ? Math.floor(random() * Math.min(3, palettes.length)) : palettes.length - 1 - Math.floor(random() * Math.min(2, palettes.length))];
  if (!bush) trunk(species === "birch" ? "#d5cfc0" : pine ? "#8a5a3c" : "#463627", species === "birch" ? 2.8 : 5, top + 12);
  if (species === "birch") for (let i = 0; i < 9; i++) { c.fillStyle = "#3c352c"; c.fillRect(between(46.6, 48.6), between(base - 6, foot - 3), 1.5, .8); }
  const clumps = Array.from({ length: Math.round(between(8, 15)) }, () => {
    const t = random(), around = Math.sqrt(Math.max(.1, 1 - (t * 2 - 1) ** 2));
    return { x: 48 + bend + between(-1, 1) * crown * around, y: mix(top + 5, base, t), r: between(.3, .56) * crown + 2 };
  }).sort((one, other) => one.y - other.y);
  if (!bush) for (const p of clumps) { c.strokeStyle = species === "birch" ? "#a49c8a" : "#43342a"; c.lineWidth = 1; c.beginPath(); c.moveTo(48 + bend * .6, base + 4); c.lineTo(p.x, p.y); c.stroke(); }
  for (const p of clumps) for (let i = 0; i < p.r * p.r * 1.15 + 20; i++) {
    const angle = random() * Math.PI * 2, r = Math.sqrt(random()) * p.r, px = p.x + Math.cos(angle) * r, py = p.y + Math.sin(angle) * r * (pine ? .55 : .82);
    const light = clamp(.5 - Math.cos(angle) * r / p.r * .26 - Math.sin(angle) * r / p.r * .34 - (px - 48) / crown * .13 + between(-.2, .2));
    c.fillStyle = `rgb(${mix(dark[0], bright[0], light)} ${mix(dark[1], bright[1], light)} ${mix(dark[2], bright[2], light)})`;
    c.beginPath(); c.ellipse(px, py, between(.9, 2.1), between(.7, 1.4), angle, 0, 7); c.fill();
  }
  return { image, tall: bush ? .62 : species === "poplar" ? 1.2 : .98 };
}

type Kind = "house" | "church" | "chalet";
type House = { x: number; y: number; size: number; kind: Kind; seed: number; snow: boolean };
type Point = [number, number];
const pick = <T,>(list: T[], value: number) => list[Math.floor(value * list.length) % list.length];

// Every building is put together from its own seed: volumes, roofs, materials, openings.
// Seen from the front and a little from one side, lit from the left like the land.
function building(c: Context, { x, y, size, kind, seed, snow }: House) {
  let drawn = 0;
  const random = () => hash(seed * 97 + drawn++, seed * 31 + 13), between = (low: number, high: number) => low + random() * (high - low);
  const wood = kind === "chalet", flip = kind !== "church" && random() < .45;
  const front = flip ? .8 : 1, side = flip ? 1.02 : .6, slope = flip ? 1.1 : .78;
  const face = (color: string, ...points: Point[]) => { c.fillStyle = color; c.beginPath(); for (const p of points) c.lineTo(p[0], p[1]); c.closePath(); c.fill(); };
  const line = (color: string, thick: number, ...points: Point[]) => { c.strokeStyle = color; c.lineWidth = thick; c.beginPath(); for (const p of points) c.lineTo(p[0], p[1]); c.stroke(); };
  const tint = (rgb: number[], k: number, alpha = 1) => `rgb(${rgb.map(v => Math.round(Math.min(255, v * k))).join(" ")} / ${alpha})`;
  const shift = (rgb: number[]) => { const k = between(.9, 1.08); return rgb.map(v => v * k + between(-5, 5)); };
  const walls = shift(pick(wood ? [[134, 92, 58], [112, 74, 46], [152, 112, 74], [118, 98, 80], [96, 62, 40]]
    : [[222, 210, 184], [208, 186, 150], [228, 221, 208], [196, 172, 140], [214, 178, 146], [188, 182, 168], [218, 200, 160]], random()));
  const tiles = snow ? [212, 220, 230] : shift(pick(wood ? [[92, 74, 60], [112, 90, 70], [84, 82, 80], [74, 58, 46]]
    : [[162, 90, 62], [140, 76, 56], [176, 110, 74], [104, 100, 102], [122, 84, 64], [84, 88, 96]], random()));
  const shutter = pick([[74, 96, 84], [104, 60, 46], [70, 84, 104], [118, 98, 66], [88, 44, 40]], random());
  const stone = random() < (wood ? .75 : .25), beams = !wood && !stone && random() < .3, trim = wood ? "#e2d6bc" : "#6b5a44";

  const pane = (px: number, py: number, w = 2.1, t = 2.6) => {
    if (random() < .55) { c.fillStyle = tint(shutter, front); c.fillRect(px - 1.15, py - .1, 1, t + .2); c.fillRect(px + w + .15, py - .1, 1, t + .2); }
    c.fillStyle = trim; c.fillRect(px - .3, py - .3, w + .6, t + .6);
    c.fillStyle = random() < .4 ? "#efc06c" : "#35424a"; c.fillRect(px, py, w, t);
    c.fillStyle = trim; c.fillRect(px + w / 2 - .13, py, .26, t); c.fillRect(px, py + t * .45, w, .22);
  };
  const texture = (w: number, h: number, rise: Point, k: number, ox: number) => {
    // Planks for wood, stains and stones for the rest, following the wall.
    if (wood) for (let up = 1.5; up < h; up += 1.5) line("rgb(38 22 12 / .42)", .3, [ox, -up], [ox + w, -up + rise[1]]);
    const marks = Math.round(w * h / (wood ? 14 : 7));
    for (let i = 0; i < marks; i++) {
      const t = random(), up = random() * (h - 1);
      c.fillStyle = tint(walls, k * between(.72, 1.18), .4); c.fillRect(ox + t * (w - 1.4), -up - .7 + rise[1] * t, between(.8, 2.2), wood ? .8 : between(.5, 1.1));
    }
    if (stone) for (let i = 0; i < w * 2.6; i++) {
      const t = random(), up = random() * h * .34, grey = between(105, 172) * k;
      c.fillStyle = `rgb(${grey} ${grey * .97} ${grey * .92})`; c.fillRect(ox + t * (w - 1.3), -up - .9 + rise[1] * t, between(.9, 1.9), between(.6, 1.1));
    }
  };
  // Rows of tiles between the ridge and the eave.
  const roof = (a: Point, b: Point, d: Point, e: Point, k: number) => {
    face(tint(tiles, k), a, b, d, e);
    for (let i = 1; i < 9; i++) {
      const t = i / 9, wave = between(-.15, .15);
      c.setLineDash([between(.7, 1.6), between(.2, .5)]);
      line(snow ? "rgb(120 142 168 / .28)" : `rgb(30 18 12 / ${between(.2, .4)})`, .4, [mix(a[0], e[0], t), mix(a[1], e[1], t) + wave], [mix(b[0], d[0], t), mix(b[1], d[1], t) + wave]);
    }
    c.setLineDash([]);
    for (let i = 0; i < 22; i++) {
      const t = random(), u = random(), px = mix(mix(a[0], b[0], t), mix(e[0], d[0], t), u), py = mix(mix(a[1], b[1], t), mix(e[1], d[1], t), u);
      c.fillStyle = tint(tiles, k * between(.78, 1.25), .5); c.fillRect(px - .6, py - .3, between(.7, 1.7), .6);
    }
    if (snow && random() < .7) line("rgb(96 80 66 / .7)", .7, e, d);
  };
  const chimney = (px: number, py: number) => {
    const t = between(3, 5.4), brick = pick([[142, 130, 118], [146, 88, 66], [118, 112, 106]], random());
    face(tint(brick, front), [px, py + 2], [px + 1.7, py + 2.4], [px + 1.7, py - t], [px, py - t]); face(tint(brick, side), [px + 1.7, py + 2.4], [px + 2.6, py + 1.8], [px + 2.6, py - t - .3], [px + 1.7, py - t]);
    if (snow) face("#eaf0f5", [px - .2, py - t], [px + 2.8, py - t - .2], [px + 2.5, py - t - 1], [px, py - t - .9]);
    if (random() < .55) for (let i = 0; i < 7; i++) {
      c.fillStyle = `rgb(226 226 220 / ${.2 - i * .024})`; c.beginPath(); c.ellipse(px + 1 + i * i * .22, py - t - 1.5 - i * 1.9, 1 + i * .42, .9 + i * .3, 0, 0, 7); c.fill();
    }
  };
  // A volume whose gable faces us.
  const gabled = (a: number, b: number, h: number, g: number, door: boolean) => {
    const s = b * .3, o = wood ? 2.4 : 1.1, drop = o * g / (a / 2), ridge: Point = [a / 2, -h - g], eave: Point = [a + o, -h + drop];
    face(tint(walls, front), [0, 0], [a, 0], [a, -h], ridge, [0, -h]); face(tint(walls, side), [a, 0], [a + b, -s], [a + b, -s - h], [a, -h]);
    texture(a, h, [0, 0], front, 0); texture(b, h, [0, -s], side, a);
    if (wood) for (let up = 1.2; up < g - .8; up += 1.3) line("rgb(38 22 12 / .42)", .3, [a / 2 * up / g, -h - up], [a - a / 2 * up / g, -h - up]);
    if (beams) for (const beam of [[[0, -h], [a, -h]], [[a * .3, 0], [a * .3, -h]], [[a * .7, 0], [a * .7, -h]], [[0, -h * .5], [a, -h * .5]], [[a * .3, -h * .5], [0, -h]], [[a / 2, -h], [a / 2, -h - g]]] as Point[][]) line(tint([84, 58, 40], front), .6, ...beam);
    const floors = Math.max(1, Math.floor(h / 5.2)), across = a > 13 ? 3 : 2, gap = a / across;
    for (let f = 0; f < floors; f++) for (let n = 0; n < across; n++) {
      const px = gap * (n + .5);
      if (door && f === 0 && n === Math.floor(across / 2)) { c.fillStyle = "#38261a"; c.fillRect(px - 1.2, -4.8, 2.4, 4.8); c.fillStyle = tint(shutter, front); c.fillRect(px - .85, -4.4, 1.7, 4.4); }
      else if (random() < .88) pane(px - 1.05, -(f + 1) * h / floors + 1.5);
    }
    if (g > 5) pane(a / 2 - .8, -h - g * .42, 1.6, 2);
    for (let n = 0; n < Math.floor(b / 5); n++) {
      const t = 2 + n * 5, py = -s * t / b - h * between(.62, .72);
      face(trim, [a + t - .3, py - .4], [a + t + 2, py - 1.1], [a + t + 2, py + 2.3], [a + t - .3, py + 3]); face(random() < .4 ? "#d6a453" : "#2b353b", [a + t, py], [a + t + 1.7, py - .5], [a + t + 1.7, py + 1.9], [a + t, py + 2.4]);
    }
    roof(ridge, [ridge[0] + b + o, ridge[1] - s], [eave[0] + b + o, eave[1] - s], eave, slope);
    line(tint(tiles, snow ? 1.08 : front * 1.18), wood ? 1.4 : .9, [-o, -h + drop], ridge, eave);
    if (random() < .85) chimney(a / 2 + b * between(.35, .75), -h - g * .8 - s * .55);
    if (wood && random() < .65) {
      const up = Math.max(5.4, h * .55);
      face(tint([74, 46, 28], front), [-.8, -up + .7], [a + .8, -up + .7], [a + .8, -up], [-.8, -up]);
      for (let i = 0; i <= a / 1.6; i++) line(tint([98, 64, 40], front), .4, [i * 1.6, -up], [i * 1.6, -up - 1.9]);
      line(tint([116, 78, 50], front), .6, [-.8, -up - 2], [a + .8, -up - 2]);
      if (!snow) for (let i = 0; i < a; i++) { c.fillStyle = pick(["#b0473f", "#cf7f6a", "#5d7a40"], random()); c.fillRect(random() * a, -up - 1.7 - random() * .7, .8, .7); }
    }
  };
  // A volume whose long side, under the slope of its roof, faces us.
  const lengthwise = (a: number, b: number, h: number, g: number, door: boolean) => {
    const s = b * .3, o = wood ? 2 : .9, hipped = random() < .3 ? b * .3 : 0, far: Point = [a + b / 2, -s / 2 - h - g];
    face(tint(walls, front), [0, 0], [a, 0], [a, -h], [0, -h]); face(tint(walls, side), [a, 0], [a + b, -s], [a + b, -s - h], [a + b / 2 - hipped, -s / 2 - h - (hipped ? 0 : g)], [a, -h]);
    texture(a, h, [0, 0], front, 0); texture(b, h, [0, -s], side, a);
    if (beams) for (let px = 0; px <= a; px += a / 5) line(tint([84, 58, 40], front), .6, [px, 0], [px, -h]);
    const across = Math.max(3, Math.round(a / 5)), at = Math.floor(random() * across), floors = Math.max(1, Math.floor(h / 5.2));
    for (let f = 0; f < floors; f++) for (let n = 0; n < across; n++) {
      const px = a / across * (n + .5);
      if (door && f === 0 && n === at) { c.fillStyle = "#38261a"; c.fillRect(px - 1.2, -4.6, 2.4, 4.6); } else if (random() < .85) pane(px - 1.05, -(f + 1) * h / floors + 1.6);
    }
    pane(a + b / 2 - .9, -s / 2 - h * .72, 1.8, 2.2);
    if (hipped) face(tint(tiles, side * 1.05), [a + o, -h + .8], [a + b + o, -s - h + .8], [far[0] - hipped, far[1]]);
    roof([b / 2 - o + hipped, far[1]], [far[0] + (hipped ? -hipped : o), far[1]], [a + o, -h + .9], [-o, -h + .9], flip ? .92 : 1.08);
    if (!hipped) line(tint(tiles, .72), .8, [far[0] + o, far[1]], [a + b + o, -s - h + .9]);
    if (random() < .5) { // dormer
      const px = a * between(.3, .6) + b * .2, py = -h - g * .3 - s * .15;
      face(tint(walls, front), [px, py], [px + 3.4, py], [px + 3.4, py - 2.4], [px + 1.7, py - 4], [px, py - 2.4]); pane(px + .9, py - 2.4, 1.6, 1.8);
      line(tint(tiles, 1.15), .8, [px - .7, py - 2], [px + 1.7, py - 4.3], [px + 4.1, py - 2]);
    }
    chimney(a * between(.25, .8) + b * .4, -h - g * .85 - s * .4);
  };

  const long = random() < .5, a = kind === "church" ? 13 : long ? between(17, wood ? 23 : 21) : between(wood ? 14 : 9.5, wood ? 19 : 13.5), b = kind === "church" ? 22 : long ? between(9, 13) : between(10, 20);
  const h = kind === "church" ? 11 : wood ? between(6.4, 11.4) : between(6.6, 14.5), g = kind === "church" ? 9 : long ? between(4.5, 8) : a * between(wood ? .3 : .42, wood ? .46 : .68);
  c.save(); c.translate(x, y); c.scale(flip ? -size : size, size); c.translate(-(a + b) / 2, 0); c.lineCap = "butt";
  // Soft shadow on the ground, longer towards the right.
  for (let i = 0; i < 3; i++) { c.fillStyle = "rgb(18 22 14 / .15)"; c.beginPath(); c.ellipse((a + b) / 2 + (flip ? -5 : 5), -b * .1, (a + b) * (.68 - i * .07), 6 - i * 1.1, flip ? .1 : -.1, 0, 7); c.fill(); }
  const wing = kind !== "church" && random() < .5;
  if (wing && random() < .5) { c.save(); c.translate(a * .75 + b * .45, -b * .27); gabled(between(8, 10), between(6, 9), h * between(.55, .8), g * .6, false); c.restore(); }
  if (long && kind !== "church") lengthwise(a, b, h, g, true); else gabled(a, b, h, g, true);
  if (wing && random() < .6) { c.save(); c.translate(a + b * .22, .9 - b * .1); lengthwise(between(6, 8), 4.5, h * .42, 2.4, false); c.restore(); }
  if (kind === "church") {
    const high = 27;
    face(tint(walls, 1), [-6, .6], [2, .6], [2, -high], [-6, -high]); face(tint(walls, .6), [2, .6], [6, -.6], [6, -high - 1.2], [2, -high]);
    face("#6b767e", [-6.8, -high + .4], [2.4, -high + .4], [-.6, -high - 19]); face("#424c54", [2.4, -high + .4], [6.8, -high - 1], [-.6, -high - 19]);
    c.fillStyle = "#33302c"; c.fillRect(-3.8, -high + 3, 2.4, 4.4); c.fillRect(-3.4, -5, 2.6, 5.4);
    c.fillStyle = "#efe6cc"; c.beginPath(); c.arc(-2.6, -high + 10.6, 1.7, 0, 7); c.fill();
    line("#3a3a38", .5, [-.6, -high - 19], [-.6, -high - 23]); line("#3a3a38", .5, [-1.9, -high - 21.6], [.7, -high - 21.6]);
  }
  if (wood) {
    if (random() < .7) for (let i = 0; i < 26; i++) { // wood pile
      const shade = between(.75, 1.2); c.fillStyle = tint([158, 118, 76], shade); c.beginPath(); c.arc(-7 + (i % 7) + (Math.floor(i / 7) % 2) * .5, -.6 - Math.floor(i / 7) * .95, .52, 0, 7); c.fill();
    }
    if (random() < .5) { for (let i = 0; i < 7; i++) line("#6f563b", .6, [a * .2 + i * 4, 5.5 - i * .2], [a * .2 + i * 4, 2.4 - i * .2]); line("#7d6346", .5, [a * .2, 3.3], [a * .2 + 24, 2.1]); line("#7d6346", .5, [a * .2, 4.5], [a * .2 + 24, 3.3]); }
  } else if (random() < .5) for (let i = 0; i < 40; i++) { // a hedge or a small garden
    const light = random(); c.fillStyle = `rgb(${46 + light * 60} ${66 + light * 58} ${34 + light * 24})`; c.beginPath(); c.arc(-1 + random() * a * .45, .6 - random() * 2, .9, 0, 7); c.fill();
  }
  c.restore();
}

// The far ranges: three real reliefs one behind the other, drawn from the front to the back.
// The highest is under snow, the next one is bare rock, the last one is covered with woods.
function paintRanges(data: Uint8ClampedArray, W: number, H: number, q: number, from: number, to: number, horizon: number, country: number, wildness: (x: number) => number) {
  const DEEP = 72, LEFT = 170;
  for (let layer = 0; layer < 3; layer++) {
    const size = [112, 80, 40][layer], wide = [150, 112, 74][layer], base = horizon + [2, 8, 17][layer], x0 = Math.floor(from) - LEFT, columns = Math.ceil(to - from) + LEFT + 8;
    const heights = new Float32Array(columns * DEEP), hollows = new Float32Array(columns * DEEP), shadows = new Float32Array(columns * DEEP);
    for (let i = 0; i < columns; i++) {
      const x = x0 + i, X = x + country * (1.7 - layer * .3) + layer * 977, wild = wildness(clamp(x, 0, 1e9));
      // Some parts of a range are massifs, others are passes.
      const massif = mix(.42, 1.12, smooth(.26, .62, fractal(X / 330, layer * 9 + 2.5, 2))) * mix(.72, 1.06, wild);
      for (let d = 0; d < DEEP; d++) {
        const t = d / DEEP, rise = smooth(-.05, .7, t) * smooth(1.2, .72, t), bend = fractal(X / 60, d / 40 + 30, 2) * 26;
        const crest = ridges((X + bend) / wide + layer * 13, (d * 1.15 + bend) / wide + layer * 7 + .5);
        heights[d * columns + i] = size * massif * rise * (.2 + crest * .98) + (fractal(X / 9, d / 8 + layer * 40, 3) - .44) * 4.4 * rise;
      }
    }
    for (let d = 0; d < DEEP; d++) for (let i = 0, ray = -1e9; i < columns; i++) {
      const k = d * columns + i, h = heights[k], l = heights[d * columns + Math.max(0, i - 5)], r = heights[d * columns + Math.min(columns - 1, i + 5)], b = heights[Math.min(DEEP - 1, d + 5) * columns + i], a = heights[Math.max(0, d - 5) * columns + i];
      hollows[k] = (l + r + a + b) / 4 - h; shadows[k] = smooth(0, 7, ray - h); ray = Math.max(ray, h) - .62;
    }
    const at = (field: Float32Array, i: number, d: number) => {
      const a = clamp(i, 0, columns - 1.001), b = clamp(d, 0, DEEP - 1.001), m = a | 0, n = b | 0, k = n * columns + m, s = a - m;
      return mix(field[k] + (field[k + 1] - field[k]) * s, field[k + columns] + (field[k + columns + 1] - field[k + columns]) * s, b - n);
    };
    const air = [.36, .22, .12][layer], bottom = Math.min(H, Math.ceil((horizon + 34) * q));
    for (let P = 0; P < W; P++) {
      const x = from + P / q, i = x - x0, X = x + country * (1.7 - layer * .3) + layer * 977;
      const paint = (y: number, d: number) => {
        const h = at(heights, i, d), up = h / size, hx = (at(heights, i + 1, d) - at(heights, i - 1, d)) / 2, hd = (at(heights, i, d + 1) - at(heights, i, d - 1)) / 2, steep = Math.hypot(hx, hd), hollow = at(hollows, i, d);
        const fine = fractal(X / 4.6 + y / 13, y / 3.8 + layer * 50, 4), broad = fractal(X / 34 + 5, y / 22 + layer * 20, 3), layers = noise((h + X * .13 + broad * 22) / 2.7, 17.5);
        // Rock, in tilted beds cut by gullies.
        start(120, 116, 114); over(176, 158, 136, smooth(.3, .62, broad)); over(98, 101, 112, smooth(.5, .3, broad) * .6);
        over(78, 76, 82, smooth(.45, .15, layers) * .42 * smooth(.3, 1, steep)); over(200, 186, 164, smooth(.6, .9, layers) * .32);
        over(72, 70, 78, smooth(.05, 0, Math.abs(fractal(X / 8 + 3, y / 24, 3) - .44)) * .5);
        // Meadows, then woods, lower down.
        const grass = smooth([.3, .46, .95][layer], [.12, .26, .5][layer], up + (fine - .47) * .34 + (steep - 1.1) * .1);
        over(mix(112, 142, fine), mix(124, 146, fine), 84, grass * smooth(2.2, 1, steep) * .85);
        const woods = smooth([.16, .3, .82][layer], [.08, .2, .55][layer], up + (broad - .44) * .5) * smooth(.36, .5, fractal(X / 26 + 60, y / 12 + layer * 11, 3) + (layer === 2 ? .08 : 0));
        if (woods) { const crown = noise(X / 1.5, y / 1.3); over(mix(38, 84, crown), mix(58, 100, crown), mix(50, 66, crown), woods * .9); }
        // Snow holds on the gentle slopes and fills the gullies.
        const line = [.3, .56, 9][layer], snow = smooth(line - .06, line + .1, up + (fine - .47) * .42 + hollow * .035 + (broad - .44) * .3) * smooth(layer ? 2.1 : 2.9, layer ? 1.1 : 1.5, steep - hollow * .2 + (fine - .47) * 2);
        over(214, 219, 228, snow);
        const nx = hx * .8 + (fractal((X + 1) / 4.6 + y / 13, y / 3.8 + layer * 50, 4) - fine) * mix(3.4, 1.2, snow), light = clamp((.68 * nx + .56 - .3 * hd * .55) / Math.sqrt(1 + nx * nx + hd * hd * .3)) * (1 - at(shadows, i, d) * .62);
        const tone = clamp(1 - hollow * .05, .6, 1.2) * mix(.86, 1.14, fine);
        red *= (.4 + light * .95 + snow * .1) * tone; green *= (.45 + light * .85 + snow * .1) * tone; blue *= (.6 + light * .62 + snow * .1) * tone;
        // Blue air in between, warm mist in the valleys.
        over(164, 186, 206, air); over(224, 219, 204, smooth(size * .42, -4, h) * [.62, .5, .34][layer]);
      };
      let lowest = bottom, lastD = 0, lastY = (base - at(heights, i, 0)) * q;
      for (let row = lowest - 1; row >= Math.max(0, Math.ceil(lastY)); row--) { paint(row / q, 0); const k = (row * W + P) * 4; data[k] = red; data[k + 1] = green; data[k + 2] = blue; }
      lowest = Math.min(lowest, Math.max(0, Math.ceil(lastY)));
      for (let d = .5; d < DEEP - 1; d += .5) {
        const y = (base - at(heights, i, d) - d * .1) * q, top = Math.max(0, Math.ceil(y));
        for (let row = lowest - 1; row >= top; row--) {
          paint(row / q, mix(lastD, d, clamp((lastY - row) / Math.max(.001, lastY - y))));
          const k = (row * W + P) * 4; data[k] = red; data[k + 1] = green; data[k + 2] = blue;
        }
        // The crest shares its last point with what lies behind.
        if (top < lowest && top > 0) { const k = ((top - 1) * W + P) * 4, share = top - y; data[k] = mix(data[k], red, share); data[k + 1] = mix(data[k + 1], green, share); data[k + 2] = mix(data[k + 2], blue, share); }
        lowest = Math.min(lowest, top); lastD = d; lastY = y;
      }
    }
  }
}

// Pixels per point: sharp, but less so for a very large tree. In tenths, so that strips meet exactly.
export const terrainDetail = (width: number, height: number) => clamp(Math.floor(Math.sqrt(5e6 / (width * height)) * 10) / 10, 1, 1.6);

// A tile and the part of the land that has an effect on it. The land only depends on what is
// nearby, so that neighbouring tiles agree on their common edge.
export const TILE = 620;
const CHUNK = TILE / 2, AROUND = 340, REACH = 1000;

// Paints the columns between `from` and `to`: the picture of a long hike is made of tiles.
export function paintTerrain(canvas: HTMLCanvasElement | OffscreenCanvas, { width, height, horizon, trails: roads, places, bridges, signs: junctions, seed: visit }: TerrainScene, q = 1, from = 0, to = width) {
  const W = Math.round((to - from) * q), H = Math.round(height * q);
  canvas.width = W; canvas.height = H;
  const X0 = Math.floor((from - AROUND) / 20) * 20, span = Math.ceil((to + AROUND) / 20) * 20 - X0;
  const close = (x: number, far = 60) => x > from - far && x < to + far;
  // Everything placed at random belongs to a piece of the country, whatever the tile being painted.
  const pieces = (size: number, far: number) => { const list: number[] = []; for (let n = Math.max(0, Math.floor((from - far) / size)); n * size < Math.min(width, to + far); n++) list.push(n); return list; };
  const context = canvas.getContext("2d", SOFTWARE) as Context;
  // Hard steps are on the side of a mountain: the further back, the higher.
  const altitude = (y: number, hard: number) => hard ** 1.6 * (22 + Math.max(0, height - y) * .26);
  // Another part of the country for every step.
  const country = visit * 613 % 5000;
  const houses: House[] = [], lanes: Trail[] = [], sites: { x: number; y: number; v: number; r: number }[] = [];
  for (const p of places) {
    const snow = p.hard > .8, site = (dx: number, dy: number, r: number) => sites.push({ x: p.x + dx, y: p.y + dy, v: p.y + dy + altitude(p.y + dy, p.hard), r });
    if (p.site === "chalet") {
      houses.push({ x: p.x + 48, y: p.y + 3, size: 1.16 + hash(p.y, 9) * .16, kind: "chalet", seed: 400 + Math.round(p.x * 3 + p.y * 7), snow });
      lanes.push([p, { ...p, x: p.x + 38, y: p.y + 4 }]);
      site(44, -4, 44);
    } else if (p.site === "town") {
      const plots = [[-128, -52], [-96, -61], [-22, -63], [10, -54], [-148, -29], [-112, -31], [-82, -34], [-2, -30], [-140, 25], [-108, 31], [-122, 52], [-152, 50]];
      for (const [i, [dx, dy]] of plots.entries()) {
        // The streets change from one exploration to the next.
        const seed = i + 1 + roads.length * 40 + Math.round(p.y);
        houses.push({ x: p.x + dx + hash(seed, 1) * 10 - 5, y: p.y + dy + hash(seed, 2) * 6 - 3, size: .9 + hash(seed, 3) * .3, kind: "house", seed, snow });
      }
      houses.push({ x: p.x - 54, y: p.y - 42, size: 1.12, kind: "church", seed: roads.length + 7, snow });
      lanes.push([{ ...p, x: p.x - 66, y: p.y + 3 }, { ...p, x: p.x - 74, y: p.y - 22 }, { ...p, x: p.x - 64, y: p.y - 48 }]);
      site(-20, -40, 62); site(-85, -34, 72); site(-125, 34, 48);
    }
  }
  const trails = [...roads, ...lanes];
  const samples = [...trails.flat(), ...places].filter(p => p.x > X0 - REACH && p.x < X0 + span + REACH).map(p => ({ x: p.x, y: p.y, v: p.y + altitude(p.y, p.hard), alt: altitude(p.y, p.hard), hard: p.hard }));
  // Slow fields are computed on a coarse grid, then interpolated.
  const CELL = 10, deep = height + 190, columns = Math.ceil(span / CELL) + 2, lines = Math.ceil(deep / CELL) + 2;
  const alts = new Float32Array(columns * lines), hards = new Float32Array(columns * lines), nears = new Float32Array(columns * lines), rooms = new Float32Array(columns * lines), yards = new Float32Array(columns * lines), leans = new Float32Array(columns * lines);
  for (let j = 0; j < lines; j++) for (let i = 0; i < columns; i++) {
    const x = X0 + i * CELL, v = j * CELL;
    let total = 0, alt = 0, hard = 0, near = 1e9, behind = 26, lean = 0;
    for (const p of samples) {
      const dx = p.x - x, dv = (p.v - v) * 1.25, d = dx * dx + dv * dv, w = smooth(REACH, REACH * .7, Math.abs(dx)) / ((d + 90) * Math.sqrt(d + 90));
      if (!w) continue;
      total += w; alt += w * p.alt; hard += w * p.hard; lean += w * dv / Math.sqrt(d + 60);
      if (d < near) near = d;
      if (p.v < v) behind = Math.max(behind, p.y + 13 - Math.max(0, Math.abs(p.x - x) - 30) * 1.3);
    }
    const k = j * columns + i;
    alts[k] = alt / total; hards[k] = hard / total; nears[k] = Math.sqrt(near);
    // Above the closest path, or below it.
    leans[k] = lean / total;
    for (const site of sites) {
      yards[k] = Math.max(yards[k], smooth(site.r * 1.7, site.r * .75, Math.hypot(site.x - x, (site.v - v) * 1.4)));
      if (site.v < v) behind = Math.max(behind, site.y + 16 - Math.max(0, Math.abs(site.x - x) - site.r) * 1.3);
    }
    // How high the land may rise here without hiding the path behind it.
    rooms[k] = clamp(v - alts[k] - behind, 0, 135);
  }
  for (let pass = 0; pass < 2; pass++) {
    const copy = rooms.slice();
    for (let j = 1; j < lines - 1; j++) for (let i = 1; i < columns - 1; i++) {
      const k = j * columns + i;
      rooms[k] = (copy[k] * 2 + copy[k - 1] + copy[k + 1] + copy[k - columns] + copy[k + columns]) / 6;
    }
  }
  const read = (field: Float32Array, x: number, v: number) => {
    const a = clamp((x - X0) / CELL, 0, columns - 1.001), b = clamp(v / CELL, 0, lines - 1.001), i = Math.floor(a), j = Math.floor(b), k = j * columns + i;
    return mix(mix(field[k], field[k + 1], a - i), mix(field[k + columns], field[k + columns + 1], a - i), b - j);
  };
  // Below zero, the place is under water.
  const shoreline = (x: number, v: number, hard: number, near: number) =>
    fractal(x / 175 + 3, v / 78 + 8, 3) + (fractal(x / 24, v / 12, 2) - .37) * .05 + smooth(.1, .36, hard) * .4 + smooth(72, 24, near) * .26 - .43 - smooth(.26, .06, hard) * .1;
  const skyline = Float32Array.from({ length: span + 8 }, (_, i) => horizon * 1.12 - (ridges((X0 + i + country) / 190 + 9, 3.5) * .8 + fractal((X0 + i + country) / 60, 8, 3) * .2) * horizon * .85);
  const land = (x: number, v: number) => {
    const hard = read(hards, x, v), near = read(nears, x, v), alt = read(alts, x, v), yard = read(yards, x, v), wild = smooth(10, 78, near) * (1 - yard), room = read(rooms, x, v);
    const tx = x + country, shore = shoreline(tx, v, hard, near) + yard * .34, lake = shore < 0;
    const rock = smooth(.56, .8, hard);
    const hills = rock < 1 ? fractal(tx / 95, v / 55, 4) * Math.min(room, mix(10, 54, smooth(.1, .5, hard))) : 0;
    let relief = 0;
    if (!lake && wild) {
      relief = hills * (1 - rock) * wild;
      if (rock) {
        const lean = read(leans, x, v), above = smooth(-.3, .55, lean);
        // The path runs along a ledge: the slope rises on one side and falls away on the other.
        const face = Math.min(room, 104) * mix(.14, 1, above) * (.2 + ridges(tx / 170 + 4, v / 105) * 1.05) * smooth(10, 96, near);
        relief += rock * (1 - yard) * (face + lean * 12 * smooth(5, 26, near));
      }
      relief *= smooth(0, .13, shore);
    }
    let h = alt + (lake ? 0 : relief + (fractal(tx / 13, v / 8, 2) - .4) * mix(1.6, 3, rock) * smooth(5, 16, near) * smooth(0, .05, shore) * (1 - yard));
    // The crests never hide the whole sky.
    const over = skyline[clamp(Math.round(x) - X0, 0, span + 7)] + 26 - (v - h);
    if (over > 0) h -= over - 26 * (1 - Math.exp(-over / 26));
    return { hard, near, yard, lake, shore, rock, peak: relief / 96, rise: lake ? 0 : relief, h };
  };

  // Heights, shores and shadows, on a grid of two points. Computed a little beyond
  // the tile, for the shadows and the streams that come from there.
  const G = 2, across = Math.ceil(span / G) + 3, along = Math.ceil(deep / G) + 3, cells = across * along;
  const heights = new Float32Array(cells), peaks = new Float32Array(cells), shores = new Float32Array(cells), shadows = new Float32Array(cells), hollows = new Float32Array(cells), soft = new Float32Array(cells);
  const slopes: number[] = [];
  for (let v = 0; v < along; v++) for (let x = 0; x < across; x++) {
    const gx = X0 + x * G, here = land(gx, v * G), k = v * across + x;
    heights[k] = here.h; peaks[k] = here.peak; shores[k] = here.shore;
    // Water may only carve the mountain, neither the paths nor the houses.
    soft[k] = here.rock * smooth(9, 34, here.near) * (1 - here.yard) * smooth(0, .1, here.shore) * mix(.12, .8, smooth(.34, .62, fractal(gx / 70 + 31, v * G / 50 + 5, 3)));
    if (soft[k] > .05) slopes.push(k);
  }
  // Rain: each drop runs down the slope, digs where it speeds up and leaves its load where it slows down.
  // Half of the points get one, in four showers: the order may not depend on the tile.
  for (let shower = 0; shower < 4; shower++) for (const first of slopes) {
    const cx = X0 / G + first % across, cv = Math.floor(first / across);
    if (Math.floor(hash(cx, cv + 17000 + visit) * 8) !== shower) continue;
    let x = first % across + hash(cx, cv + 5000), v = cv + hash(cx, cv + 6000), dx = 0, dv = 0, speed = 1, water = 1, load = 0;
    for (let life = 0; life < 34; life++) {
      const i = x | 0, j = v | 0, a = x - i, b = v - j, k = j * across + i;
      if (i < 1 || j < 1 || i > across - 3 || j > along - 3) break;
      const h0 = heights[k], h1 = heights[k + 1], h2 = heights[k + across], h3 = heights[k + across + 1];
      const gx = (h1 - h0) * (1 - b) + (h3 - h2) * b, gv = (h2 - h0) * (1 - a) + (h3 - h1) * a, level = mix(mix(h0, h1, a), mix(h2, h3, a), b);
      dx = dx * .22 - gx * .78; dv = dv * .22 - gv * .78;
      const size = Math.sqrt(dx * dx + dv * dv);
      if (size < .004) break;
      dx /= size; dv /= size; x += dx; v += dv;
      const n = (v | 0) * across + (x | 0);
      if (x < 1 || v < 1 || x > across - 3 || v > along - 3) break;
      const p = x - (x | 0), r = v - (v | 0), fall = mix(mix(heights[n], heights[n + 1], p), mix(heights[n + across], heights[n + across + 1], p), r) - level;
      const capacity = Math.max(-fall, .02) * speed * water * 2.6;
      const change = fall > 0 ? Math.min(fall, load) : load > capacity ? (load - capacity) * .25 : -Math.min((capacity - load) * .22, -fall * .8);
      load -= change;
      const push = change * soft[k];
      heights[k] += push * (1 - a) * (1 - b); heights[k + 1] += push * a * (1 - b); heights[k + across] += push * (1 - a) * b; heights[k + across + 1] += push * a * b;
      speed = Math.sqrt(Math.max(.05, speed * speed - fall * .8)); water *= .965;
    }
  }
  // The drops leave furrows one cell wide: spread them.
  for (let pass = 0; pass < 2; pass++) {
    const copy = heights.slice();
    for (let v = 1; v < along - 1; v++) for (let x = 1; x < across - 1; x++) {
      const k = v * across + x;
      if (soft[k] > .02) heights[k] = mix(copy[k], (copy[k] * 4 + (copy[k - 1] + copy[k + 1] + copy[k - across] + copy[k + across]) * 2 + copy[k - across - 1] + copy[k - across + 1] + copy[k + across - 1] + copy[k + across + 1]) / 16, .85);
    }
  }
  // Hollows get less light than crests: compare the land with its average around.
  const around = heights.slice(), line = new Float32Array(Math.max(across, along));
  const average = (count: number, length: number, step: number, next: number) => {
    const R = 5;
    for (let n = 0; n < count; n++) {
      for (let i = 0; i < length; i++) line[i] = around[n * next + i * step];
      let sum = line[0] * R;
      for (let i = 0; i <= R; i++) sum += line[i];
      for (let i = 0; i < length; i++) {
        around[n * next + i * step] = sum / (2 * R + 1);
        sum += line[Math.min(length - 1, i + R + 1)] - line[Math.max(0, i - R)];
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) { average(along, across, 1, across); average(across, along, across, 1); }
  for (let v = 0; v < along; v++) for (let x = 0, ray = -1e9; x < across; x++) {
    const k = v * across + x;
    hollows[k] = around[k] - heights[k];
    shadows[k] = smooth(0, 10, ray - heights[k]);
    ray = Math.max(ray, heights[k]) - .66 * G;
  }
  const at = (field: Float32Array, x: number, v: number) => {
    const a = clamp((x - X0) / G, 0, across - 1.001), b = clamp(v / G, 0, along - 1.001), i = a | 0, j = b | 0, k = j * across + i, s = a - i;
    const top = field[k] + (field[k + 1] - field[k]) * s, low = field[k + across] + (field[k + across + 1] - field[k + across]) * s;
    return top + (low - top) * (b - j);
  };

  // Sky and distant ranges.
  const sky = context.createLinearGradient(0, 0, 0, (horizon + 20) * q);
  sky.addColorStop(0, "#6d93b8"); sky.addColorStop(.45, "#a4c0d0"); sky.addColorStop(.8, "#e3dcc8"); sky.addColorStop(1, "#f0dcb8");
  context.fillStyle = sky; context.fillRect(0, 0, W, H);
  const sun = context.createRadialGradient((250 - from) * q, (horizon - 24) * q, 0, (250 - from) * q, (horizon - 24) * q, 330 * q);
  sun.addColorStop(0, "rgb(255 241 205 / .85)"); sun.addColorStop(.25, "rgb(255 232 188 / .4)"); sun.addColorStop(1, "rgb(255 226 180 / 0)");
  context.fillStyle = sun; context.fillRect(0, 0, W, (horizon + 30) * q);
  const image = context.getImageData(0, 0, W, H), data = image.data;
  const clouds = pieces(105, 330).map(i => {
    const near = hash(i + 3, visit + 70), h = mix(9, 27, near);
    return { x: (i + hash(i, visit + 71) * .9) * 105, y: mix(horizon * .54, horizon * .24, near) + hash(i, visit + 72) * 9, w: h * mix(2.6, 4.6, hash(i, visit + 73)), h, seed: hash(i, visit + 74) * 90, alpha: mix(.55, .95, near), kept: hash(i, visit + 75) < .78 };
  }).filter(cloud => cloud.kept);
  for (let X = 0; X < W; X++) {
    const x = from + X / q;
    const sx = x + country * 1.7;
    for (let Y = 0; Y < horizon * q; Y++) {
      const y = Y / q, k = (Y * W + X) * 4;
      const veil = smooth(.46, .78, fractal(sx / 210 + y / 90, y / 46 + 40, 4)) * smooth(horizon * .7, 0, y) * .34;
      data[k] = mix(data[k], 244, veil); data[k + 1] = mix(data[k + 1], 243, veil); data[k + 2] = mix(data[k + 2], 238, veil);
      for (const cloud of clouds) {
        const dx = (x - cloud.x) / cloud.w, dy = (y - cloud.y) / cloud.h;
        if (Math.abs(dx) > 1.25 || dy < -1.7 || dy > .55) continue;
        // Heaps on a flat base. Each cloud has its own billows.
        const bulk = (ax: number, ay: number) => {
          const u = (ax - cloud.x) / cloud.w, w = (ay - cloud.y) / cloud.h, puff = fractal(ax / cloud.h / 1.15 + cloud.seed, ay / cloud.h / .95 + 7, 5);
          return 1 - u * u * 1.1 - (w < 0 ? w * w * .62 : w * w * 9) + (puff - .5) * 2.9;
        };
        const body = bulk(x, y), alpha = smooth(.35, 1.15, body) * cloud.alpha;
        if (!alpha) continue;
        const light = clamp(.6 - dy * .3 + (body - bulk(x - cloud.h * .16, y - cloud.h * .16)) * .75);
        data[k] = mix(data[k], mix(158, 255, light), alpha); data[k + 1] = mix(data[k + 1], mix(172, 249, light), alpha); data[k + 2] = mix(data[k + 2], mix(192, 238, light), alpha);
      }
    }
  }
  paintRanges(data, W, H, q, from, to, horizon, country, x => smooth(.1, .75, read(hards, x, horizon + 70)));

  const paint = (x: number, y: number, v: number) => {
    const hard = read(hards, x, v), near = read(nears, x, v), shore = at(shores, x, v), haze = smooth(horizon + 190, horizon - 10, y) * .27, tx = x + country;
    if (shore < 0) {
      const ripple = noise(tx / 16, v / 1.6) * .5 + noise(tx / 38, v / 4) * .5, far = smooth(height, horizon, y);
      start(92, 132, 122); over(34, 74, 96, smooth(0, -.12, shore));
      over(168, 190, 194, ripple * .3 + far * .34);
      over(255, 236, 196, smooth(.62, .8, ripple) * smooth(260, 0, Math.abs((x + 370) % 1240 - 620 - (y - horizon) * .25)) * .5);
      over(186, 176, 136, smooth(-.012, 0, shore) * .8); over(222, 214, 195, haze);
      return;
    }
    const hx = (at(heights, x + G, v) - at(heights, x - G, v)) / (2 * G), hv = (at(heights, x, v + G) - at(heights, x, v - G)) / (2 * G) * .55;
    const fade = mix(.6, 1, smooth(horizon - 20, horizon + 170, y)), grain = mix(.47, fractal(tx / 5.3 + y / 9, y / 3.1 - tx / 17, 4), fade), patch = fractal(tx / 62 + 20, v / 36, 4), slope = hx * hx + hv * hv;
    let bump = 0, snow = 0;
    start(96, 116, 54); over(160, 160, 88, smooth(.28, .7, patch));
    over(186, 172, 128, smooth(.035, 0, shore) * .85); over(134, 134, 82, smooth(.45, .8, hard) * .75);
    over(58, 68, 38, smooth(.16, .4, hard) * smooth(.75, .55, hard) * smooth(14, 34, near) * smooth(.74, .52, fractal(tx / 74 + 50, v / 44 + 12, 4)) * .6);
    // On the far slopes, woods are only seen as a dark cover between the meadows.
    const cover = smooth(horizon + 100, horizon + 40, y) * smooth(.47, .56, fractal(tx / 88 + 33, v / 40 + 21, 4) + smooth(horizon + 45, horizon + 5, y) * .09) * smooth(.85, .6, hard) * smooth(18, 40, near);
    if (cover) { const crown = noise(tx / 2.6, y / 1.9); over(mix(48, 92, crown), mix(68, 108, crown), mix(48, 62, crown), cover * .82); }
    if (hard > .3) {
      // Alpine meadows: gullies, heather and dry grass rather than a plain green.
      const turf = smooth(.5, .75, hard), gully = ridges(tx / 34 + y / 50, y / 26 + 70), tuft = fractal(tx / 3.4 + 7, y / 2.1, 3);
      over(74, 82, 44, turf * smooth(.42, .2, gully) * .5); over(176, 164, 104, turf * smooth(.5, .72, gully) * .42);
      over(58, 68, 40, turf * smooth(.46, .74, tuft) * .6); over(128, 92, 78, turf * smooth(.56, .7, fractal(tx / 21 + 40, y / 11 + 9, 4)) * .42);
      const rock = smooth(.56, .8, hard), h = at(heights, x, v), broad = fractal(tx / 58 + 7, y / 44 + 3, 3);
      // Rock is textured as it is seen, so that steep faces are never stretched. Its layers
      // follow the altitude, slightly tilted, and cracks run down across them.
      const fine = fractal(tx / 9 + y / 40, y / 11 + 60, 4), bed = h + tx * .16 + broad * 34, layer = noise(bed / 5.2, 7.5), thin = noise(bed / 1.9, 91.5);
      const steep = Math.sqrt(slope), stone = steep + (fine - .47) * .8 + (broad - .44) * .6 + smooth(.12, .5, at(peaks, x, v)) * .16;
      const bare = clamp(smooth(.3, .52, stone) * smooth(.36, .66, hard));
      if (bare) {
        const crack = smooth(.05, 0, Math.abs(fractal(tx / 13 + 9, y / 46 + tx / 70, 4) - .47));
        const r = red, g = green, b = blue;
        start(118, 111, 103); over(178, 164, 143, smooth(.3, .62, broad)); over(134, 138, 142, smooth(.52, .3, broad) * .6);
        const beds = smooth(.25, .8, steep); over(92, 86, 82, smooth(.52, .2, layer) * .5 * beds); over(196, 184, 163, smooth(.6, .85, layer) * .4 * beds); over(84, 79, 77, smooth(.4, .12, thin) * .26 * beds + crack * .46);
        over(122, 124, 78, smooth(.55, .72, patch) * .3);
        const sr = red, sg = green, sb = blue;
        start(r, g, b); over(sr, sg, sb, bare);
        bump = ((fractal((tx + 1.4) / 9 + y / 40, (y + .5) / 11 + 60, 4) - fine) * 6.5 + (noise((bed + 1.1) / 5.2, 7.5) - layer) * .7) * bare;
      }
      // Loose stones at the foot of the faces.
      over(172, 162, 146, rock * smooth(.5, .7, grain * .5 + broad * .3 + smooth(-2, 6, at(hollows, x, v)) * .3) * (1 - bare) * smooth(10, 26, near) * .5);
      snow = rock * smooth(.5, .66, at(peaks, x, v) + (fine - .47) * .5 - at(hollows, x, v) * -.02) * smooth(1.5, .7, steep);
      over(176, 183, 194, snow);
    }
    // Low sun from the left, blue light in the shadows, darker hollows.
    const nx = hx + bump * mix(1, .4, snow), light = clamp((.62 * nx + .6 - .45 * hv) / (Math.sqrt(1 + nx * nx + hv * hv) * .97)) * (1 - at(shadows, x, v) * .72);
    const hollow = clamp(1 - at(hollows, x, v) * .042, .58, 1.16), tone = mix(mix(.88, 1.12, grain), 1, snow * .8) * hollow, glow = snow * .2;
    start(red * (.42 + glow + light * .98) * tone, green * (.47 + glow + light * .87) * tone, blue * (.6 + glow + light * .64) * tone);
    over(222, 214, 195, haze);
  };
  // Each column is drawn from the front to the back, hidden slopes being skipped.
  const depths = new Float32Array(W * H).fill(-1), edges = new Float32Array(W * H), first = horizon + 6;
  for (let X = 0; X < W; X++) {
    const x = from + X / q;
    let lowest = H, lastV = deep, lastY = (deep - at(heights, x, deep)) * q, crest = lastY;
    for (let v = deep - .5; v > first && lowest > 0; v -= .5) {
      const y = (v - at(heights, x, v)) * q, top = Math.max(0, Math.ceil(y));
      for (let row = lowest - 1; row >= top; row--) {
        const depth = mix(lastV, v, clamp((lastY - row) / Math.max(.001, lastY - y)));
        const k = row * W + X;
        paint(x, row / q, depth);
        data[k * 4] = red; data[k * 4 + 1] = green; data[k * 4 + 2] = blue;
        depths[k] = depth;
      }
      // How much of the point above is still covered by the land.
      if (y < crest) { crest = y; if (top > 0 && top < H) edges[(top - 1) * W + X] = top - y; }
      lowest = Math.min(lowest, top); lastV = v; lastY = y;
    }
  }
  // Where a slope stands out against what lies behind it, both share the points of the crest.
  for (let Y = 1; Y < H; Y++) for (let X = 0; X < W; X++) {
    const k = Y * W + X, up = k - W;
    if (depths[k] - depths[up] < 3) continue;
    const share = edges[up];
    for (let n = 0; n < 3; n++) data[up * 4 + n] = mix(data[up * 4 + n], data[k * 4 + n], share);
  }
  context.putImageData(image, 0, 0);
  context.scale(q, q); context.translate(-from, 0);
  context.imageSmoothingQuality = "high";

  // A worn footpath, with a trampled clearing at every step.
  context.lineJoin = context.lineCap = "round";
  const stroke = (color: string, size: number, shift = 0) => {
    context.strokeStyle = color; context.lineWidth = size;
    for (const trail of trails) {
      if (!trail.some(p => close(p.x, 80))) continue;
      context.beginPath();
      trail.forEach((p, i) => context.lineTo(p.x, p.y + shift + (hash(i, Math.round(p.x)) - .5) * .9));
      context.stroke();
    }
  };
  for (const p of [...places, ...junctions]) {
    if (!close(p.x)) continue;
    const glow = context.createRadialGradient(0, 0, 4, 0, 0, 34);
    glow.addColorStop(0, "rgb(186 166 122 / .95)"); glow.addColorStop(.55, "rgb(176 157 113 / .7)"); glow.addColorStop(1, "rgb(170 152 108 / 0)");
    context.save(); context.translate(p.x, p.y + 3); context.scale(1.25, .55); context.fillStyle = glow; context.fillRect(-34, -34, 68, 68); context.restore();
  }
  stroke("rgb(58 54 32 / .28)", 13, 1.5); stroke("rgb(108 91 60 / .75)", 9.5, .8); stroke("#bfa878", 7); stroke("rgb(222 205 163 / .55)", 3, -.8);

  bridges.forEach((bridge, i) => { if (close(bridge.under.x, 120)) drawBridge(context, bridge, i + visit); });

  // Woods, from the back to the front, leaving the paths and the lakes free.
  // Trees are drawn when first needed, then faded by distance or darkened by the shade of a mountain.
  const kinds = new Map<string, Sprite>();
  const sprite = (species: Species, n: number, far: number, shade: number, half: number): Sprite => {
    const key = species + n, name = key + "/" + far + "/" + shade + "/" + half, known = kinds.get(name);
    if (known) return known;
    if (half) {
      // Reduced step by step: a tree drawn much smaller than its picture would look jagged.
      const { image: large, tall } = sprite(species, n, far, shade, half - 1), small = sheet(large.width / 2, large.height / 2);
      const c = small.getContext("2d", SOFTWARE) as Context;
      c.imageSmoothingQuality = "high"; c.drawImage(large, 0, 0, small.width, small.height);
      const done = { image: small, tall };
      kinds.set(name, done);
      return done;
    }
    let plain = kinds.get(key);
    if (!plain) kinds.set(key, plain = tree(species, n + 1));
    const image = sheet(SPRITE.width, SPRITE.height), c = image.getContext("2d", SOFTWARE) as Context;
    c.drawImage(plain.image, 0, 0);
    c.globalCompositeOperation = "source-atop";
    c.fillStyle = `rgb(18 28 44 / ${shade * .2})`; c.fillRect(0, 0, SPRITE.width, SPRITE.height);
    c.fillStyle = `rgb(192 203 200 / ${far * .095})`; c.fillRect(0, 0, SPRITE.width, SPRITE.height);
    const done = { image, tall: plain.tall };
    kinds.set(name, done);
    return done;
  };
  const signs = [...places.flatMap(p => p.ways && p.ways.length > 1 ? [{ x: p.x + 27, y: p.y - 9, ways: p.ways }] : []), ...junctions.map(p => ({ ...p, x: p.x - 4, y: p.y - 13 }))];
  // Nothing may stand in front of a path or a step.
  const free = new Uint8Array(span * height).fill(1);
  const taken = [...trails.flatMap(trail => trail.slice(1).flatMap((b, i) => Array.from({ length: 6 }, (_, n) =>
    ({ x: mix(trail[i].x, b.x, n / 6), y: mix(trail[i].y, b.y, n / 6), r: 7 })))), ...places.map(p => ({ x: p.x, y: p.y, r: 20 })), ...bridges.flatMap(b => b.deck.filter((_, i) => i % 6 === 0).map(p => ({ x: p.x, y: p.y - 5, r: 15 }))), ...signs.flatMap(p => [2, 14, 26].map(up => ({ x: p.x + 6, y: p.y - up, r: 13 }))), ...houses.flatMap(p => [4, 16].map(up => ({ x: p.x, y: p.y - up, r: p.kind === "church" ? 24 : 18 })))];
  for (const p of taken) {
    if (p.x + p.r < X0 || p.x - p.r > X0 + span) continue;
    for (let y = Math.max(0, Math.round(p.y - p.r)); y < Math.min(height, p.y + p.r); y++) {
      free.fill(0, y * span + Math.max(0, Math.round(p.x - p.r) - X0), y * span + Math.min(span, Math.round(p.x + p.r) - X0));
    }
  }
  const standing: { y: number; draw: () => void }[] = houses.filter(p => close(p.x, 90)).map(p => ({ y: p.y, draw: () => building(context, p) }));
  for (const p of signs) if (close(p.x)) standing.push({ y: p.y, draw: () => drawSign(context, p.x, p.y, p.ways) });
  // The ground seen at a point of the picture, whatever the strip being painted.
  const ground = (x: number, y: number) => {
    for (let v = deep - 1; v > first; v -= 2) if (v - at(heights, x, v) <= y) return { v, ...land(x, v) };
    return null;
  };
  const clear = (x: number, y: number, w: number, h: number) => {
    if (x - w < Math.max(4, X0) || x + w > Math.min(width - 4, X0 + span - 1) || y + 4 > height || y - h < horizon + 20) return false;
    for (let py = Math.round(y - h); py < y + 4; py += 3) for (let px = Math.round(x - w); px <= x + w; px += 3) if (!free[py * span + px - X0]) return false;
    // The titles are written under the steps.
    return places.every(p => Math.abs(p.x - x) > 82 + w || y < p.y - 24 || y - h > p.y + 62);
  };
  const depthScale = (y: number) => mix(.42, 1.08, smooth(horizon, height, y));
  type Ground = NonNullable<ReturnType<typeof ground>>;
  const herds: { kinds: Animal[]; size: number; count: number; wide: number; groups: number; fits: (g: Ground) => boolean }[] = [
    { kinds: ["boat"], size: 13, count: 1, wide: 0, groups: 2, fits: g => g.shore < -.09 },
    { kinds: ["swan"], size: 11.5, count: 2, wide: 34, groups: 2, fits: g => g.shore < -.035 },
    { kinds: ["duck"], size: 8, count: 4, wide: 26, groups: 2, fits: g => g.shore < -.03 },
    { kinds: ["cow"], size: 18, count: 4, wide: 42, groups: 1, fits: g => g.shore > .04 && g.hard < .42 },
    { kinds: ["sheep"], size: 12.5, count: 6, wide: 30, groups: 2, fits: g => g.shore > .04 && g.hard < .5 },
    { kinds: ["stag", "doe", "doe"], size: 17, count: 3, wide: 36, groups: 2, fits: g => g.shore > .06 && g.hard > .28 && g.hard < .72 },
    { kinds: ["ibex"], size: 16, count: 3, wide: 38, groups: 2, fits: g => g.hard > .72 && g.near > 14 },
    { kinds: ["marmot"], size: 9, count: 2, wide: 20, groups: 2, fits: g => g.hard > .66 && g.near > 14 }
  ];
  const level = (x: number, v: number) => Math.max(Math.abs(at(heights, x + 4, v) - at(heights, x - 4, v)), Math.abs(at(heights, x, v + 4) - at(heights, x, v - 4))) <= 5;
  const block = (x: number, y: number, w: number, h: number) => {
    for (let py = Math.max(0, Math.round(y - h)); py < Math.min(height, y + 3); py++) free.fill(0, py * span + Math.max(0, Math.round(x - w) - X0), py * span + Math.min(span, Math.round(x + w) - X0));
  };
  // A halt near some of the steps: a camp in the woods, a bench by the water, a cairn on the mountain.
  places.forEach((p, i) => {
    if (p.site || !close(p.x, 200) || hash(i, visit + 51) > .72) return;
    const kind: Halt = p.hard > .75 ? "cairn" : p.hard > .25 ? "camp" : "bench";
    for (let n = 0; n < 60; n++) {
      const x = p.x + (hash(n, i + 52) - .5) * 230, y = p.y + (hash(i + 53, n) - .62) * 120, size = depthScale(y), wide = (kind === "camp" ? 30 : 13) * size, here = ground(x, y);
      if (!here || here.shore < .05 || !clear(x, y, wide, 20 * size) || !level(x, here.v)) continue;
      if (close(x)) standing.push({ y, draw: () => drawHalt(context, kind, x, y, size, i + visit) });
      block(x, y, wide, 20 * size);
      break;
    }
  });
  // A few herds in every piece of the country, far enough from its edges to stay inside.
  for (const piece of pieces(CHUNK, 60)) {
   const met: { x: number; y: number }[] = [], luck = piece * 53 + visit;
   herds.forEach((herd, kind) => {
    let left = hash(luck, kind + 60) < herd.groups / 3.2 ? 1 : 0;
    for (let n = 0; n < 45 && left; n++) {
      const cx = piece * CHUNK + mix(66, CHUNK - 66, hash(n, kind * 7 + luck)), cy = mix(horizon + 50, height - 6, hash(kind * 7 + 3 + luck, n));
      if (cx > width || met.some(p => Math.hypot(p.x - cx, (p.y - cy) * 1.6) < 115)) continue;
      const group: { x: number; y: number; size: number; n: number }[] = [];
      for (let i = 0; i < herd.count * 3 && group.length < herd.count; i++) {
        const scale = depthScale(cy), x = cx + (hash(n + i, kind + 40 + luck) - .5) * 2 * herd.wide * scale, y = cy + (hash(kind + 40 + luck, n + i) - .5) * herd.wide * .7 * scale;
        const size = herd.size * depthScale(y), here = ground(x, y);
        if (!here || !herd.fits(here) || !clear(x, y, size * .9, size * 1.7) || group.some(p => Math.abs(p.x - x) < size * 1.5 && Math.abs(p.y - y) < size * .7)) continue;
        // Level ground only.
        if (here.shore > 0 && !level(x, here.v)) continue;
        group.push({ x, y, size, n: group.length });
      }
      if (group.length < Math.min(2, herd.count)) continue;
      left--; met.push({ x: cx, y: cy });
      for (const { x, y, size, n: rank } of group) {
        const seed = Math.floor(hash(n * 9 + rank, kind + 80 + luck) * 840), haze = smooth(horizon + 210, horizon - 10, y);
        if (close(x)) standing.push({ y, draw: () => drawAnimal(context, herd.kinds[rank % herd.kinds.length], x, y, size, seed, haze) });
        block(x, y, size, size * 1.7);
      }
    }
   });
  }
  const plant = (i: number, j: number, stepX: number, stepY: number, distant: boolean) => {
    const seed = hash(i + 7, j + 91), x = (i - (distant ? 900 : 0) + hash(i, j) * 1.1 - .5) * stepX, y = horizon + (distant ? 2 : 10) + (j - (distant ? 900 : 0) + hash(j, i + 500)) * stepY;
    if (x < from - 20 || x > to + 20) return;
    const v = depths[clamp(Math.round(y * q), 0, H - 1) * W + clamp(Math.round((x - from) * q), 0, W - 1)];
    if (v < 0) return;
    const { hard, near, yard, lake, rise, peak } = land(x, v), scale = depthScale(y) * (distant ? .8 : 1) * (.55 + hash(j + 3, i + 9) ** 1.6 * .85);
    // A tree stands above its foot: keep it from hiding the path behind it.
    const tall = (hard < .25 ? 26 : 33) * scale;
    if (lake || (hard > .5 && (rise > 46 || peak > .42 || Math.abs(at(heights, x + 3, v) - at(heights, x - 3, v)) > 5.4)) || near < 15 || (yard > .8 && seed > .16)) return;
    if ([0, .3, .6, .9].some(part => [-.25, .25].some(side => {
      const px = Math.round(x + side * tall * .8 * (1 - part)), py = Math.round(y - part * tall);
      return px >= X0 && px < X0 + span && py >= 0 && py < height && !free[py * span + px - X0];
    }))) return;
    const grove = fractal(x / 74 + 50, v / 44 + 12, 4) + hash(i + 40, j) * .13;
    const wood = mix(mix(.47, .7, smooth(.14, .4, hard)), .41, smooth(.58, .8, hard));
    if (grove > wood + (distant ? .06 : 0) || seed > .85) return;
    const leafy = hash(i + 11, j + 5) < smooth(.42, .2, hard) * .92, chance = hash(i + 23, j + 17);
    // Species gather in stands instead of being shuffled everywhere.
    const stand = fractal(x / 48 + 90, v / 30 + 70, 3) + (chance - .5) * .3;
    const species: Species = leafy ? (chance < .14 ? "bush" : stand < .36 ? "birch" : stand > .58 ? "poplar" : "oak")
      : chance > .985 ? "dead" : hard > .6 ? (stand < .34 ? "larch" : "spruce") : stand < .27 ? "larch" : stand < .35 ? "pine" : stand < .46 ? "fir" : "spruce";
    const far = Math.round(smooth(horizon + 230, horizon, y) * 4), shade = Math.round(at(shadows, x, v) * 2);
    const { image: picture, tall: stature } = sprite(species, Math.floor(seed * 9973) % 14, far, shade, tall * q < 14 ? 2 : tall * q < 34 ? 1 : 0), mirrored = hash(i + 51, j + 29) < .5;
    const h = tall * stature * 1.12, w = h * SPRITE.width / SPRITE.height;
    standing.push({ y, draw: () => {
      context.fillStyle = "rgb(24 28 16 / .3)";
      context.beginPath(); context.ellipse(x + w * .2, y + .3, w * .36, h * .075, .06, 0, 7); context.fill();
      context.save(); context.translate(x, y); if (mirrored) context.scale(-1, 1);
      context.drawImage(picture, -w / 2, -h * SPRITE.foot / SPRITE.height, w, h); context.restore();
    } });
  };
  for (let j = 0; j * 6 < height - horizon + 24; j++) for (let i = Math.max(0, Math.floor(from / 8) - 6); i * 8 < Math.min(width + 8, to + 48); i++) plant(i, j, 8, 6, false);
  // Small and dense in the distance.
  for (let j = 0; j * 3.5 < 95; j++) for (let i = Math.max(0, Math.floor(from / 5) - 8); i * 5 < Math.min(width + 5, to + 40); i++) plant(i + 900, j + 900, 5, 3.5, true);
  // Boulders in the mountains, reeds and stones along the water.
  for (let j = 0; j * 9 < height - horizon; j++) for (let i = Math.max(0, Math.floor(from / 13) - 3); i * 13 < Math.min(width, to + 39); i++) {
    const x = (i + hash(i + 300, j)) * 13, y = horizon + 24 + (j + hash(j + 300, i)) * 9;
    if (x < from - 20 || x > to + 20 || y >= height || !free[Math.round(y) * span + Math.round(x) - X0]) continue;
    const v = depths[clamp(Math.round(y * q), 0, H - 1) * W + clamp(Math.round((x - from) * q), 0, W - 1)], chance = hash(i + 7, j + 700);
    if (v < 0) continue;
    const { hard, near, yard, shore, peak } = land(x, v), scale = mix(.5, 1.1, smooth(horizon, height, y));
    if (near < 13 || yard > .7) continue;
    if (Math.abs(shore - .008) < .016 && chance < .6 && hard < .5) standing.push({ y, draw: () => {
      for (let n = 0; n < 9; n++) {
        const dx = (hash(i * 9 + n, j) - .5) * 9 * scale, up = (3 + hash(i, j * 9 + n) * 5) * scale;
        context.strokeStyle = n % 3 ? "rgb(112 118 62 / .85)" : "rgb(164 148 88 / .85)"; context.lineWidth = .55;
        context.beginPath(); context.moveTo(x + dx, y); context.quadraticCurveTo(x + dx, y - up * .6, x + dx + up * .2, y - up); context.stroke();
      }
    } });
    else if (shore > .02 && peak < .4 && chance < (hard > .6 ? .2 : .025)) standing.push({ y, draw: () => {
      const r = (1.4 + hash(i, j + 41) ** 2 * 5) * scale, sides = 8, corner = (n: number, k: number) => {
        const angle = n / sides * Math.PI * 2, far = r * k * (.75 + hash(i * 11 + n, j) * .4);
        return [x + Math.cos(angle) * far, y - r * .45 + Math.sin(angle) * far * .62] as const;
      };
      context.fillStyle = "rgb(20 22 20 / .3)"; context.beginPath(); context.ellipse(x + r * .4, y + r * .1, r * 1.1, r * .4, 0, 0, 7); context.fill();
      for (const [color, k, dx] of [["rgb(92 90 88)", 1, 0], ["rgb(136 131 122)", .8, -.14], ["rgb(176 170 157)", .48, -.26]] as const) {
        context.fillStyle = color; context.beginPath();
        for (let n = 0; n < sides; n++) { const [px, py] = corner(n, k); context.lineTo(px + dx * r, py + dx * r * .8); }
        context.closePath(); context.fill();
      }
    } });
  }
  for (const thing of standing.sort((one, other) => one.y - other.y)) thing.draw();
  // Flocks on their way, a cloud of small birds, birds of prey above the mountains, gulls over the water.
  const FLIGHT = 413, flocks = pieces(FLIGHT, 160).map(n => ({ n, x: (n + mix(.2, .8, hash(visit + n * 5, 301))) * FLIGHT, y: horizon * mix(.14, .42, hash(visit + n * 3, 302)), size: [11, 7, 9][n % 3], span: [10.5, 6.5, 8][n % 3], way: hash(visit + n, 303) < .5 ? -1 : 1 }));
  for (const flock of flocks) for (let n = 0; n < flock.size; n++) {
    const row = Math.ceil(n / 2), side = n % 2 ? -1 : 1, k = n + flock.n * 20;
    drawBird(context, flock.x - flock.way * row * flock.span * 1.06 + hash(k, 303) * 4, flock.y + side * row * flock.span * (side > 0 ? .34 : .22) + hash(k, 304) * 2.5, flock.span * mix(.9, 1.1, hash(k, 305)), hash(k, visit + 306) * 2 - 1, .08 * flock.way, "rgb(52 60 72 / .85)", false);
  }
  for (const piece of pieces(1240, 80)) {
    const swarm = { x: (piece + mix(.1, .9, hash(visit + piece, 321))) * 1240, y: horizon * mix(.55, .8, hash(visit + piece, 322)) };
    for (let n = 0; n < 34; n++) {
      const angle = hash(n, 323) * 6.28, far = Math.sqrt(hash(n, 324)), x = swarm.x + Math.cos(angle) * far * 46, y = swarm.y + Math.sin(angle) * far * 13 + Math.cos(angle) * far * 9;
      drawBird(context, x, y, mix(2.6, 4.4, hash(n, 325)), hash(n, 326) * 2 - 1, hash(n, 327) * .8 - .4, "rgb(44 46 54 / .8)", false);
    }
  }
  for (const piece of pieces(CHUNK, 40)) {
    const seen: Spot[] = [], luck = piece * 53 + visit;
    for (let n = 0; n < 20 && seen.length < 2; n++) {
      const x = piece * CHUNK + mix(30, CHUNK - 30, hash(n, luck + 311)), y = mix(horizon * .45, height * .42, hash(n, luck + 312)), here = ground(x, y + 40);
      if (!here || x > width || places.some(p => Math.abs(p.x - x) < 100 && Math.abs(p.y - y) < 75) || flocks.some(flock => Math.hypot(x - flock.x, y - flock.y) < 80) || seen.some(other => Math.hypot(other.x - x, other.y - y) < 70)) continue;
      const raptor = here.hard > .6;
      if (!raptor && here.shore > -.03) continue;
      seen.push({ x, y });
      if (close(x)) drawBird(context, x, y, raptor ? mix(13, 23, hash(n, luck + 315)) : 13, hash(n, luck + 313) * 1.4 - .5, hash(n, luck + 314) * .7 - .35, raptor ? "rgb(52 42 34 / .92)" : "rgb(246 246 240 / .95)", raptor);
    }
  }
  // Here and there, other travellers in the air.
  const quiet = (p: Spot) => close(p.x) && flocks.every(flock => Math.hypot(p.x - flock.x, p.y - flock.y) > 75);
  for (const piece of pieces(1240, 60)) {
    const luck = visit + piece * 7, aloft = (n: number) => ({ x: (piece + mix(.08, .92, hash(luck + n, 331))) * 1240, y: horizon * mix(.36, .66, hash(luck + n, 332)) });
    if (hash(luck, 333) < .5) { const p = aloft(1); if (quiet(p)) drawBalloon(context, p.x, p.y, mix(9, 13, hash(luck, 334)), luck); }
    if (hash(luck, 335) < .7) for (const n of [2, 3]) { const p = aloft(n); if (quiet(p) && read(hards, p.x, horizon + 70) > .35) drawGlider(context, p.x, p.y, mix(11, 15, hash(luck + n, 336)), luck + n); }
  }
  const mist = context.createLinearGradient(0, horizon - 10, 0, horizon + 70);
  mist.addColorStop(0, "rgb(238 226 202 / 0)"); mist.addColorStop(.3, "rgb(238 226 202 / .2)"); mist.addColorStop(1, "rgb(238 226 202 / 0)");
  context.fillStyle = mist; context.fillRect(0, horizon - 10, width, 80);
  // Same light for everything: warm highlights, cooler shadows, a little more contrast.
  const last = context.getImageData(0, 0, W, H), c = last.data;
  for (let k = 0; k < c.length; k += 4) {
    const grey = (c[k] * .3 + c[k + 1] * .59 + c[k + 2] * .11) / 255, lift = (grey - .5) * 15, vivid = 1.1;
    for (let n = 0; n < 3; n++) c[k + n] = grey * 255 + (c[k + n] - grey * 255) * vivid + lift + (n === 0 ? grey * 5 : n === 2 ? 4 - grey * 7 : 0);
  }
  context.putImageData(last, 0, 0);
}
