// What people have left along the paths: signposts, bridges where two paths cross, camps, benches and cairns.
// Everything is drawn at the scale of the landscape, from the point where it stands.
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Way = { hard: number; rise: number };
export type Spot = { x: number; y: number };
// A bridge follows the path it carries: `deck` has a point every 1.5, from one bank to the other.
export type Bridge = { deck: Spot[]; opening: number; under: Spot };
export type Halt = "camp" | "bench" | "cairn";

function shape(c: Context, points: readonly (readonly [number, number])[], color: string) {
  c.fillStyle = color; c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  c.closePath(); c.fill();
}
function stroke(c: Context, points: readonly (readonly [number, number])[], width: number, color: string) {
  c.strokeStyle = color; c.lineWidth = width; c.lineCap = "round"; c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  c.stroke();
}
function shadow(c: Context, x: number, y: number, w: number, h: number) {
  c.fillStyle = "rgb(24 24 14 / .32)"; c.beginPath(); c.ellipse(x, y, w, h, 0, 0, 7); c.fill();
}

// One board for each path, its tip in the colour of the difficulty.
export function drawSign(c: Context, x: number, y: number, ways: Way[]) {
  const boards = [...ways].sort((a, b) => a.rise - b.rise).slice(0, 5), top = -20 - boards.length * 6.2;
  c.save(); c.translate(x, y);
  shadow(c, 5, .6, 9, 2);
  shape(c, [[-1.7, 0], [-1.4, top], [1.2, top], [1.6, 0]], "#6d4e33"); shape(c, [[.3, 0], [.3, top], [1.2, top], [1.6, 0]], "#4a3322");
  shape(c, [[-2.4, top + .4], [-.1, top - 2.2], [2.2, top + .4]], "#3f2c1e");
  boards.forEach(({ hard, rise }, i) => {
    c.save(); c.translate(0, top + 4.6 + i * 6.2); c.rotate(Math.max(-.2, Math.min(.2, rise / 520)));
    const length = 19 + (i * 7) % 4;
    shape(c, [[-5, -1.8], [length, -1.8], [length + 4.6, .9], [length, 3.4], [-5, 3.4]], "rgb(40 26 14 / .5)");
    shape(c, [[-5, -2.6], [length, -2.6], [length + 4.5, 0], [length, 2.5], [-5, 2.5]], "#e9d8ac");
    shape(c, [[length - 3.5, -2.6], [length, -2.6], [length + 4.5, 0], [length, 2.5], [length - 3.5, 2.5]], hard > .75 ? "#a8362d" : hard > .25 ? "#c06f1c" : "#357a49");
    // Lines that look like writing from afar.
    stroke(c, [[-2, -.7], [length - 8, -.7]], .75, "rgb(66 46 28 / .75)"); stroke(c, [[-2, 1.1], [length - 12, 1.1]], .6, "rgb(66 46 28 / .55)");
    c.restore();
  });
  c.restore();
}

export const BRIDGE = { rise: 10.5, half: 5.4, rail: 3 };
// From 0 on the banks to the full height in the middle, without a step.
export const bridgeLift = (t: number) => Math.abs(t) < 1 ? BRIDGE.rise * (1 - t * t) ** 1.5 : 0;

// One path over another: a stone bridge standing on the ground, whose arch lets the lower path through.
export function drawBridge(c: Context, { deck, opening, under }: Bridge, seed: number) {
  const count = deck.length - 1, middle = count / 2, { half, rail } = BRIDGE;
  let drawn = 0;
  const random = () => { const v = Math.sin(seed * 91.7 + drawn++ * 12.9898) * 43758.5453; return v - Math.floor(v); };
  // The side facing us is the one lower in the picture.
  const across = deck.map((_, i) => {
    const a = deck[Math.max(0, i - 2)], b = deck[Math.min(count, i + 2)], size = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / size, y: (b.x - a.x) / size };
  });
  const lift = (i: number) => bridgeLift((i - middle) / middle);
  const at = (i: number, side: number, up: number) => {
    const n = Math.max(0, Math.min(count, i)), k = Math.min(count - 1, Math.floor(n)), t = n - k;
    return [deck[k].x + (deck[k + 1].x - deck[k].x) * t + across[k].x * side, deck[k].y + (deck[k + 1].y - deck[k].y) * t + across[k].y * side - up] as const;
  };
  const edge = (side: number, up: (i: number) => number, from = 0, to = count) => { const list: (readonly [number, number])[] = []; for (let i = from; i <= to; i++) list.push(at(i, side, up(i))); return list; };
  const tones = [[176, 165, 146], [158, 152, 143], [184, 168, 138]][seed % 3], tone = (k: number, alpha = 1) => `rgb(${tones.map(v => Math.round(Math.min(255, v * k))).join(" ")} / ${alpha})`;
  // Where the lower path comes out of the wall.
  let door = middle, best = 1e9;
  deck.forEach((p, i) => { const d = Math.hypot(p.x + across[i].x * half - under.x, p.y + across[i].y * half - under.y); if (d < best) { best = d; door = i; } });
  const gap = opening / 1.5, foot = (i: number) => at(i, half, -.6);
  const arch = (grow: number, step = 14) => Array.from({ length: step + 1 }, (_, n) => {
    const angle = Math.PI * n / step, i = door - Math.cos(angle) * (gap + grow / 1.5), [x, y] = foot(i);
    return [x, y - Math.sin(angle) ** .75 * (Math.max(5, lift(door) - 2.6) + grow)] as const;
  });
  // The shadow falls to the right, away from the sun.
  for (const [dx, dy, alpha] of [[10, 8, .12], [7, 6, .16], [4, 3.5, .22]]) shape(c, [...edge(half, () => 0), ...edge(half, () => 0).map(([x, y], i) => [x + dx * lift(i) / BRIDGE.rise, y + dy * lift(i) / BRIDGE.rise] as const).reverse()], `rgb(26 26 14 / ${alpha})`);
  // Under the arch, the path goes on in the shade.
  shape(c, arch(.4), "#2c241b");
  c.save(); c.beginPath(); for (const [x, y] of arch(.4)) c.lineTo(x, y); c.closePath(); c.clip();
  const [ux, uy] = foot(door), floor = c.createLinearGradient(0, uy - 7, 0, uy + 1);
  floor.addColorStop(0, "rgb(122 104 72 / 0)"); floor.addColorStop(1, "rgb(172 149 104 / .95)"); c.fillStyle = floor; c.fillRect(ux - 40, uy - 8, 80, 18);
  c.restore();
  // The wall, with the arch left open.
  const wall = [...edge(half, lift), ...edge(half, () => -1.6).reverse()], hole = arch(0);
  const trace = () => { c.beginPath(); wall.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); hole.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); };
  c.save(); trace(); c.fillStyle = tone(.66); c.fill("evenodd"); trace(); c.clip("evenodd");
  for (let up = -1, row = 0; up < BRIDGE.rise + 1; up += 2, row++) for (let i = row % 2 * 1.2; i < count; i += 1.7 + random() * 1.6) {
    const [x, y] = at(i, half, up), grey = .56 + random() * .36;
    c.fillStyle = tone(grey); c.fillRect(x, y - 1.7, 2 + random() * 1.4, 1.5);
    c.fillStyle = tone(grey * 1.22, .7); c.fillRect(x, y - 1.7, 1.8, .45);
  }
  // Damp and moss at the foot.
  for (let i = 0; i < count; i += .9) { const [x, y] = at(i, half, random() * 3.4 - 1); c.fillStyle = random() < .5 ? "rgb(78 88 44 / .5)" : "rgb(52 46 34 / .36)"; c.fillRect(x, y, 1.6, 1.1); }
  c.restore();
  // Wedge-shaped stones around the arch.
  const inner = arch(.1, 11), outer = arch(2.6, 11);
  for (let n = 0; n < 11; n++) { shape(c, [inner[n], outer[n], outer[n + 1], inner[n + 1]], tone(.84 + random() * .26)); stroke(c, [inner[n], outer[n]], .4, "rgb(50 42 32 / .6)"); }
  stroke(c, inner, .7, "rgb(30 24 16 / .7)");
  // The deck wears the same earth as the path on both sides.
  shape(c, [...edge(-half, lift, 5, count - 5), ...edge(half, lift, 5, count - 5).reverse()], "#8d7b56");
  shape(c, [...edge(-3.5, lift), ...edge(3.5, lift).reverse()], "#bfa878"); stroke(c, edge(-.8, lift, 1, count - 1), 2.6, "rgb(222 205 163 / .5)");
  // Parapets, lower towards the banks.
  const first = Math.round(count * .13), last = count - first, high = (i: number) => rail * Math.min(1, .45 + Math.min(i - first, last - i) / 6);
  for (const side of [-half, half]) {
    shape(c, [...edge(side, i => lift(i) + high(i), first, last), ...edge(side, i => lift(i) - .4, first, last).reverse()], tone(side < 0 ? .98 : .74));
    for (let i = first + 1; i < last; i += 1.6 + random()) { const [x, y] = at(i, side, lift(i) + .3); stroke(c, [[x, y], [x, y - high(i) + .8]], .4, "rgb(60 52 40 / .45)"); }
    stroke(c, edge(side, i => lift(i) + high(i), first, last), 1.5, tone(1.16)); stroke(c, edge(side, i => lift(i) + high(i) - .8, first, last), .4, "rgb(62 52 38 / .5)");
  }
  // Grass and stones hide the seam between the wall and the ground.
  for (let i = 0; i <= count; i += .55) for (const side of [half + .6, -half - .4]) {
    if (lift(i) < .5 || (side > 0 ? Math.abs(i - door) < gap + .8 : lift(i) > 3)) continue;
    const [x, y] = at(i, side, -1.4 - random() * 1.2), up = 1.4 + random() * 2.6;
    if (random() < .12) { c.fillStyle = tone(.7 + random() * .3); c.beginPath(); c.ellipse(x, y, 1.5, 1, 0, 0, 7); c.fill(); }
    else stroke(c, [[x, y + .4], [x + random() * 1.6 - .8, y - up]], .6, `rgb(${84 + random() * 56} ${100 + random() * 44} ${46 + random() * 22} / .9)`);
  }
}

const CLOTHS = [["#b8503c", "#e8d3a4"], ["#3f6f86", "#e6dcc0"], ["#c08a2e", "#7c3a30"], ["#4f7a52", "#efe2bb"]];
export function drawBalloon(c: Context, x: number, y: number, size: number, seed: number) {
  const [one, two] = CLOTHS[seed % CLOTHS.length];
  c.save(); c.translate(x, y); c.scale(size / 10, size / 10);
  // The gores, narrower towards the edges.
  const outline = (k: number) => { c.moveTo(0, -12); c.bezierCurveTo(12 * k, -12, 13 * k, 0, 2.4 * k, 9.5); };
  for (let n = 0; n < 8; n++) {
    const a = Math.sin((n / 8 - .5) * Math.PI), b = Math.sin(((n + 1) / 8 - .5) * Math.PI);
    c.fillStyle = n % 2 ? two : one; c.beginPath(); outline(a); c.lineTo(2.4 * b, 9.5); c.bezierCurveTo(13 * b, 0, 12 * b, -12, 0, -12); c.fill();
  }
  const light = c.createLinearGradient(-9, -6, 9, 4);
  light.addColorStop(0, "rgb(255 240 206 / .4)"); light.addColorStop(.45, "rgb(255 240 206 / 0)"); light.addColorStop(1, "rgb(20 26 44 / .45)");
  c.fillStyle = light; c.beginPath(); outline(1); c.lineTo(-2.4, 9.5); c.bezierCurveTo(-13, 0, -12, -12, 0, -12); c.fill();
  for (const side of [-1.8, 1.8]) stroke(c, [[side * 1.2, 9.5], [side * .8, 13]], .3, "#4a3a2a");
  shape(c, [[-1.7, 13], [1.7, 13], [1.4, 15.6], [-1.4, 15.6]], "#6d4a2c");
  c.restore();
}
export function drawGlider(c: Context, x: number, y: number, size: number, seed: number) {
  const [one, two] = CLOTHS[(seed + 1) % CLOTHS.length];
  c.save(); c.translate(x, y); c.rotate((seed % 3 - 1) * .14); c.scale(size / 10, size / 10);
  c.fillStyle = one; c.beginPath(); c.moveTo(-10, 1.6); c.quadraticCurveTo(0, -7.4, 10, 1.6); c.quadraticCurveTo(0, -3.2, -10, 1.6); c.fill();
  c.fillStyle = two; c.beginPath(); c.moveTo(-3.6, -2); c.quadraticCurveTo(0, -3.2, 3.6, -2); c.lineTo(3.4, -.9); c.quadraticCurveTo(0, -1.7, -3.4, -.9); c.fill();
  for (const dx of [-8.5, -4.5, 4.5, 8.5]) stroke(c, [[dx, .4 - (dx * dx < 30 ? 1.2 : 0)], [0, 9]], .16, "rgb(40 40 46 / .6)");
  shape(c, [[-.8, 8.6], [.8, 8.6], [2.2, 11.4], [-.2, 11.8]], "#2d2f38"); c.fillStyle = "#c99a78"; c.beginPath(); c.arc(0, 8, .75, 0, 7); c.fill();
  c.restore();
}

export function drawHalt(c: Context, kind: Halt, x: number, y: number, size: number, seed: number) {
  c.save(); c.translate(x, y); c.scale(size, size);
  if (kind === "camp") {
    const [lit, dim] = [["#d98b3f", "#9a5423"], ["#c9b27e", "#85714a"], ["#6f9a8a", "#3e6257"]][seed % 3];
    shadow(c, 0, 0, 18, 4);
    shape(c, [[-15, 0], [-5, -15], [9, -17], [1, 1]], lit); shape(c, [[1, 1], [9, -17], [16, -1.5]], dim);
    shape(c, [[4.5, .5], [9, -12.5], [11, -.4]], "#2b2018"); shape(c, [[9, -12.5], [11, -.4], [14.6, -1.1]], lit);
    stroke(c, [[-15, 0], [-19, 1.5]], .5, "#e8dcc0"); stroke(c, [[16, -1.5], [20, .5]], .5, "#e8dcc0"); stroke(c, [[-5, -15], [9, -17]], .8, "rgb(255 240 210 / .7)");
    // A fire in its ring of stones.
    c.translate(-24, 6);
    const glow = c.createRadialGradient(0, -2, 0, 0, -2, 13);
    glow.addColorStop(0, "rgb(255 190 90 / .75)"); glow.addColorStop(1, "rgb(255 170 70 / 0)");
    c.fillStyle = glow; c.fillRect(-13, -15, 26, 26);
    for (let n = 0; n < 8; n++) { c.fillStyle = n % 2 ? "#7d7871" : "#5e5a55"; c.beginPath(); c.ellipse(Math.cos(n * .785) * 5, Math.sin(n * .785) * 2.3, 1.5, 1.1, 0, 0, 7); c.fill(); }
    stroke(c, [[-3, 0], [3, -1.6]], 1.4, "#4a3020"); stroke(c, [[3, .2], [-3, -1.6]], 1.4, "#62412a");
    for (const [w, h, color] of [[2.7, 8, "#e2662a"], [1.8, 5.6, "#f6a53a"], [.9, 3.3, "#ffe79a"]] as const) {
      c.fillStyle = color; c.beginPath(); c.moveTo(-w, -1); c.quadraticCurveTo(-w * 1.1, -h * .5, .4, -h - 1); c.quadraticCurveTo(w * 1.3, -h * .5, w, -1); c.closePath(); c.fill();
    }
    for (let n = 0; n < 4; n++) { c.fillStyle = `rgb(226 224 216 / ${.26 - n * .055})`; c.beginPath(); c.arc(n * 1.7, -12 - n * 5, 1.8 + n * .9, 0, 7); c.fill(); }
  } else if (kind === "bench") {
    shadow(c, 2, .5, 14, 2.4);
    for (const dx of [-9, 9]) { stroke(c, [[dx, 0], [dx, -5]], 1.7, "#45301f"); stroke(c, [[dx - 1, -5], [dx - 2, -11]], 1.4, "#45301f"); }
    for (const [dy, color] of [[-10.6, "#b98a56"], [-8, "#a5774a"], [-5, "#c79a64"], [-3.7, "#7c5633"]] as const) shape(c, [[-12, dy], [11, dy], [11.6, dy + 1.8], [-11.4, dy + 1.8]], color);
  } else {
    shadow(c, 3, .4, 9, 2.4);
    const stones = [[8, 3.4], [6.4, 3], [5.2, 2.7], [3.7, 2.3], [2.5, 1.9], [1.5, 1.4]];
    let up = 0;
    stones.forEach(([w, h], n) => {
      const dx = ((seed * 7 + n * 5) % 5 - 2) * .4;
      c.fillStyle = "#5d5a57"; c.beginPath(); c.ellipse(dx, up - h * .8, w, h, (n % 3 - 1) * .07, 0, 7); c.fill();
      c.fillStyle = n % 2 ? "#a39b8f" : "#8e8880"; c.beginPath(); c.ellipse(dx - w * .12, up - h * 1.05, w * .84, h * .7, (n % 3 - 1) * .07, 0, 7); c.fill();
      up -= h * 1.42;
    });
  }
  c.restore();
}
