// The animals met along a hike. They are drawn from their real outline, in a frame where
// the shoulder is 100 high, the ground is at zero and the animal looks to the right.
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Point = readonly [number, number];
export type Animal = "stag" | "doe" | "ibex" | "cow" | "sheep" | "marmot" | "swan" | "duck" | "boat";

function outline(c: Context, points: readonly Point[]) {
  // A closed smooth curve through the points.
  c.beginPath();
  c.moveTo(...points[0]);
  points.forEach((b, i) => {
    const n = points.length, a = points[(i + n - 1) % n], d = points[(i + 1) % n], e = points[(i + 2) % n];
    c.bezierCurveTo(b[0] + (d[0] - a[0]) / 6, b[1] + (d[1] - a[1]) / 6, d[0] - (e[0] - b[0]) / 6, d[1] - (e[1] - b[1]) / 6, d[0], d[1]);
  });
  c.closePath();
}

function limb(c: Context, points: readonly Point[], widths: readonly number[], color: string) {
  c.fillStyle = color;
  const side = (k: number) => points.map((p, i) => [p[0] + k * widths[i] / 2, p[1]] as const);
  c.beginPath();
  for (const p of [...side(-1), ...side(1).reverse()]) c.lineTo(...p);
  c.closePath(); c.fill();
}

function line(c: Context, points: readonly Point[], width: number, color: string) {
  c.strokeStyle = color; c.lineWidth = width; c.lineCap = c.lineJoin = "round";
  c.beginPath(); c.moveTo(...points[0]);
  for (let i = 1; i < points.length - 1; i++) c.quadraticCurveTo(...points[i], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2);
  c.lineTo(...points[points.length - 1]); c.stroke();
}

type Coat = { light: string; main: string; dark: string; leg: string; hoof: string };
const COATS = {
  deer: { light: "#c08d5b", main: "#99663c", dark: "#5d3b23", leg: "#7a5030", hoof: "#2d211a" },
  ibex: { light: "#b19c80", main: "#86705a", dark: "#4e4035", leg: "#544539", hoof: "#241e1a" },
  red: { light: "#b97b50", main: "#8d5233", dark: "#54301f", leg: "#7a4a30", hoof: "#2b211c" },
  cream: { light: "#f3ead8", main: "#d9c9ad", dark: "#94826a", leg: "#c2b195", hoof: "#38302a" }
} satisfies Record<string, Coat>;

// Trunks, from the tail along the back, then to the breast and the belly.
const SLIM: Point[] = [[-64, -76], [-55, -92], [-28, -93], [4, -92], [26, -99]], SLIM_BELLY: Point[] = [[46, -70], [22, -57], [-14, -60], [-40, -68], [-58, -56], [-67, -66]];
const HEAVY: Point[] = [[-82, -82], [-76, -101], [-40, -100], [2, -97], [34, -101]], HEAVY_BELLY: Point[] = [[56, -58], [30, -40], [-18, -38], [-48, -48], [-72, -46], [-84, -62]];
const UP: Point[] = [[38, -118], [47, -142], [55, -153], [66, -152], [79, -142], [88, -134], [84, -127], [71, -129], [62, -124], [56, -104], [52, -86]];
const GRAZING: Point[] = [[46, -88], [62, -60], [72, -38], [81, -29], [90, -14], [93, -4], [86, 0], [77, -8], [68, -18], [54, -40], [50, -58]];
const COW_UP: Point[] = [[56, -110], [74, -122], [86, -126], [98, -116], [112, -98], [112, -88], [100, -87], [88, -94], [76, -84], [68, -70]];
const COW_GRAZING: Point[] = [[56, -90], [76, -66], [88, -46], [100, -32], [110, -10], [106, -2], [95, -3], [84, -22], [72, -36], [64, -48]];

function quadruped(c: Context, kind: "stag" | "doe" | "ibex" | "cow", grazing: boolean, seed: number) {
  const cow = kind === "cow", coat: Coat = cow ? seed % 3 ? COATS.red : COATS.cream : kind === "ibex" ? COATS.ibex : COATS.deer;
  const back = cow ? HEAVY : SLIM, belly = cow ? HEAVY_BELLY : SLIM_BELLY, neck = cow ? grazing ? COW_GRAZING : COW_UP : grazing ? GRAZING : UP;
  const thick = cow ? 1.5 : kind === "ibex" ? 1.25 : 1, wide = cow ? 1.2 : 1, step = seed % 2 ? 7 : -5;
  const legs = (shift: number, color: string) => {
    const w = [22 * thick, 11 * thick, 7 * thick, 7 * thick], front = 34 * wide + shift, hind = -52 * wide + shift;
    limb(c, [[front, -72], [front + 2, -40], [front, -8], [front + 2, -5]], [17 * thick, 10 * thick, 6 * thick, 7 * thick], color);
    limb(c, [[hind, -76], [hind + 5, -50], [hind - 8, -34], [hind - 4, -7]], [28 * thick, 17 * thick, w[2], w[2] * .9], color);
    limb(c, [[front + 1, -8], [front + 3, 0]], [7 * thick, 9 * thick], coat.hoof);
    limb(c, [[hind - 4, -8], [hind - 2, 0]], [7 * thick, 9 * thick], coat.hoof);
  };
  legs(step, coat.dark);
  // The far horn and ear, then the body and the near ones.
  const [hx, hy] = cow ? grazing ? [88, -46] : [86, -126] : grazing ? [72, -38] : [55, -153], tilt = grazing ? .95 : 0;
  const head = (draw: () => void) => { c.save(); c.translate(hx, hy); c.rotate(tilt); draw(); c.restore(); };
  const antler = (dx: number, color: string) => {
    line(c, [[dx + 4, 2], [dx - 10, -18], [dx - 12, -40], [dx + 2, -62]], 4, color);
    line(c, [[dx, -8], [dx + 12, -14], [dx + 17, -26]], 3, color);
    line(c, [[dx - 9, -26], [dx + 6, -32], [dx + 11, -44]], 3, color);
    line(c, [[dx - 9, -44], [dx - 17, -54], [dx - 17, -66]], 3, color);
  };
  const horn = (dx: number, color: string) => {
    if (kind === "ibex") {
      line(c, [[dx + 5, 0], [dx + 2, -30], [dx - 20, -46], [dx - 44, -36]], 7.5, color);
      for (let n = 0; n < 4; n++) line(c, [[dx + 6 - n * 5, -12 - n * 8], [dx - 1 - n * 5, -11 - n * 7]], 1.6, "#2f2822");
    } else line(c, [[dx + 4, 2], [dx + 12, -10], [dx + 10, -22]], 5, color);
  };
  if (kind === "stag") head(() => antler(5, "#4d3a29")); else if (kind !== "doe") head(() => horn(6, "#4a4138"));
  legs(0, coat.leg);
  outline(c, [...back, ...neck, ...belly]);
  const shade = c.createLinearGradient(-20, -125, 10, -42);
  shade.addColorStop(0, coat.light); shade.addColorStop(.5, coat.main); shade.addColorStop(1, coat.dark);
  c.fillStyle = shade; c.fill();
  c.save(); c.clip();
  if (cow) {
    // Every cow has its own patches.
    c.fillStyle = seed % 3 ? "#efe6d6" : "#7c4a30";
    for (let n = 0; n < 3; n++) { c.beginPath(); c.ellipse(-58 + n * 46 + (seed * 13 + n * 7) % 17, -84 + (seed * 7 + n * 23) % 26, 17 + (seed + n * 5) % 9, 11 + (seed * 3 + n) % 8, n + seed, 0, 7); c.fill(); }
    c.fillStyle = "rgb(30 20 14 / .24)"; c.fillRect(-90, -54, 150, 20);
  } else if (kind !== "ibex") {
    c.fillStyle = "#eadbc0"; c.beginPath(); c.ellipse(-66, -72, 10, 13, 0, 0, 7); c.fill();
  } else { c.fillStyle = "rgb(52 40 32 / .55)"; c.beginPath(); c.ellipse(0, -58, 52, 7, -.05, 0, 7); c.fill(); }
  // Haunch and shoulder.
  c.strokeStyle = "rgb(40 24 14 / .28)"; c.lineWidth = 4;
  c.beginPath(); c.arc(-44 * wide, -72, 21, -.9, 1.1); c.stroke(); c.beginPath(); c.arc(28 * wide, -78, 19, 1.7, 3.6); c.stroke();
  c.strokeStyle = "rgb(255 238 204 / .4)"; c.lineWidth = 5;
  c.beginPath(); c.moveTo(-60, -91); c.lineTo(22, -95); c.stroke();
  c.restore();
  head(() => {
    c.fillStyle = coat.main; c.beginPath(); c.ellipse(-6, -3, 12, 5, cow ? -.2 : .65, 0, 7); c.fill();
    c.fillStyle = "#17110d"; c.beginPath(); c.arc(cow ? 9 : 13, cow ? 10 : 9, 2.6, 0, 7); c.fill();
  });
  const nose = neck[grazing ? 5 : cow ? 4 : 5];
  c.fillStyle = cow ? "#d3a795" : "#2a1d17"; c.beginPath(); c.arc(nose[0] - 3, nose[1] + 2, cow ? 6 : 3.4, 0, 7); c.fill();
  if (kind === "stag") head(() => antler(0, "#a48660")); else if (kind !== "doe") head(() => horn(0, kind === "ibex" ? "#6d6153" : "#d8cbb0"));
  if (cow) { line(c, [[-82, -92], [-92, -70], [-88, -36]], 4, coat.dark); line(c, [[-88, -38], [-87, -28]], 9, coat.dark); }
  else line(c, [[-64, -82], [-71, -76], [-70, -68]], 6, coat.dark);
}

function sheep(c: Context, grazing: boolean, seed: number) {
  for (const [shift, color] of [[7, "#4a4038"], [0, "#6d6054"]] as const) for (const x of [-40, 34]) limb(c, [[x + shift, -46], [x + shift, -22], [x + shift + 1, 0]], [13, 8, 8], color);
  // Wool: a heap of curls, lighter on the top.
  for (const [dy, r, color] of [[0, 27, "#9d9280"], [-5, 25, "#cfc5b0"], [-11, 20, "#eee7d6"]] as const) {
    c.fillStyle = color; c.beginPath();
    for (let n = 0; n < 11; n++) {
      const angle = n / 11 * Math.PI * 2 + seed, x = -4 + Math.cos(angle) * (43 - (27 - r)), y = -66 + dy + Math.sin(angle) * (14 - (27 - r) / 3);
      c.moveTo(x + r, y); c.arc(x, y, r * (.86 + (n * 7 + seed) % 5 * .05), 0, 7);
    }
    c.fill();
  }
  c.save(); c.translate(52, grazing ? -48 : -88); c.rotate(grazing ? 1.05 : .35);
  c.fillStyle = "#5b4f46"; c.beginPath(); c.ellipse(15, 2, 21, 11, 0, 0, 7); c.fill();
  c.fillStyle = "#463c35"; c.beginPath(); c.ellipse(0, 4, 5, 12, .5, 0, 7); c.fill();
  c.fillStyle = "#e9e1cf"; c.beginPath(); c.arc(-3, -7, 11, 0, 7); c.fill();
  c.restore();
}

function marmot(c: Context) {
  // Sitting up, on the watch.
  const fur = c.createLinearGradient(-28, 0, 26, 0);
  fur.addColorStop(0, "#c19a66"); fur.addColorStop(.6, "#8b6844"); fur.addColorStop(1, "#5b432e");
  line(c, [[-18, -6], [-40, -4], [-54, -10]], 13, "#5a432f");
  outline(c, [[-27, -4], [-31, -30], [-22, -62], [-13, -80], [-12, -94], [0, -104], [15, -101], [27, -90], [22, -83], [14, -78], [21, -56], [25, -28], [23, -3]]);
  c.fillStyle = fur; c.fill();
  c.fillStyle = "rgb(222 190 142 / .7)"; c.beginPath(); c.ellipse(11, -42, 9, 25, -.1, 0, 7); c.fill();
  line(c, [[10, -64], [22, -56], [25, -48]], 7, "#6b4f35");
  c.fillStyle = "#5a422d"; c.beginPath(); c.ellipse(-6, -100, 5, 5, 0, 0, 7); c.fill();
  c.fillStyle = "#130e0a"; c.beginPath(); c.arc(12, -94, 2.6, 0, 7); c.arc(26, -89, 2.8, 0, 7); c.fill();
}

function waterline(c: Context, reach: number, reflection: string) {
  c.fillStyle = reflection; c.beginPath(); c.ellipse(0, 9, reach * .62, 9, 0, 0, 7); c.fill();
  c.lineCap = "round";
  for (const [y, k, alpha] of [[3, 1, .6], [11, 1.25, .35], [19, 1.5, .2]]) {
    c.strokeStyle = `rgb(232 240 238 / ${alpha})`; c.lineWidth = 2.6;
    c.beginPath(); c.moveTo(-reach * k, y + 2); c.quadraticCurveTo(-reach * .2, y - 1, reach * .75, y); c.stroke();
  }
}

function swan(c: Context) {
  waterline(c, 82, "rgb(236 240 236 / .34)");
  line(c, [[44, -24], [70, -44], [52, -76], [58, -104], [76, -106]], 11, "#dfe0da");
  line(c, [[42, -25], [67, -45], [49, -77], [56, -105], [74, -107]], 7, "#fbf9f2");
  outline(c, [[-72, -38], [-48, -44], [-18, -52], [18, -44], [46, -30], [54, -12], [36, 1], [-30, 2], [-58, -8]]);
  const down = c.createLinearGradient(0, -50, 0, 2);
  down.addColorStop(0, "#fffdf7"); down.addColorStop(.6, "#eceae2"); down.addColorStop(1, "#aeb7bb");
  c.fillStyle = down; c.fill();
  for (let n = 0; n < 3; n++) line(c, [[-60 + n * 9, -34 + n * 8], [-24 + n * 8, -36 + n * 9], [16, -24 + n * 6]], 1.8, "rgb(140 150 156 / .6)");
  c.fillStyle = "#fbf9f2"; c.beginPath(); c.ellipse(73, -106, 10, 8, .2, 0, 7); c.fill();
  limb(c, [[82, -108], [82, -100]], [5, 5], "#1f1c1a");
  c.fillStyle = "#d9793a"; c.beginPath(); c.moveTo(83, -108); c.lineTo(101, -98); c.lineTo(83, -100); c.closePath(); c.fill();
}

function duck(c: Context, seed: number) {
  const drake = seed % 2 === 0;
  waterline(c, 66, "rgb(40 44 38 / .35)");
  outline(c, [[-66, -36], [-44, -30], [-10, -40], [24, -34], [44, -18], [38, 0], [-30, 2], [-52, -12]]);
  const back = c.createLinearGradient(0, -40, 0, 2);
  back.addColorStop(0, drake ? "#b9b4a8" : "#a88458"); back.addColorStop(1, drake ? "#77746c" : "#5d442c");
  c.fillStyle = back; c.fill();
  c.fillStyle = drake ? "#5a3524" : "#8a6844"; c.beginPath(); c.ellipse(34, -20, 13, 15, .3, 0, 7); c.fill();
  c.fillStyle = drake ? "#214f3d" : "#80603f"; c.beginPath(); c.ellipse(44, -52, 15, 14, 0, 0, 7); c.ellipse(38, -38, 9, 14, .2, 0, 7); c.fill();
  if (drake) line(c, [[29, -31], [38, -28], [46, -30]], 3, "#f0ece0");
  c.fillStyle = "#cfa03f"; c.beginPath(); c.ellipse(63, -48, 10, 4, .12, 0, 7); c.fill();
  c.fillStyle = "#0e0d0b"; c.beginPath(); c.arc(48, -56, 2.2, 0, 7); c.fill();
}

function boat(c: Context, seed: number) {
  waterline(c, 74, "rgb(60 44 32 / .4)");
  line(c, [[4, -14], [4, -90], [4, -168]], 3.5, "#6b4c30");
  const sail = c.createLinearGradient(-50, 0, 40, 0), warm = seed % 2;
  sail.addColorStop(0, warm ? "#c9764a" : "#fffaf0"); sail.addColorStop(1, warm ? "#8e4529" : "#cfc6b2");
  c.fillStyle = sail;
  c.beginPath(); c.moveTo(1, -164); c.quadraticCurveTo(-44, -84, -58, -28); c.lineTo(1, -24); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(8, -150); c.quadraticCurveTo(38, -84, 58, -26); c.lineTo(9, -24); c.closePath(); c.fill();
  outline(c, [[-66, -20], [-20, -15], [30, -16], [76, -24], [56, 0], [0, 4], [-50, 2]]);
  const hull = c.createLinearGradient(0, -22, 0, 4);
  hull.addColorStop(0, "#9b6b42"); hull.addColorStop(1, "#4d3120");
  c.fillStyle = hull; c.fill();
  line(c, [[-62, -18], [0, -12], [72, -21]], 2.4, "#e3cfa6");
}

// `size` is the height of the shoulder, on the landscape.
export function drawAnimal(c: Context, kind: Animal, x: number, y: number, size: number, seed: number, haze: number) {
  const grazing = seed % 3 !== 0, floats = kind === "swan" || kind === "duck" || kind === "boat";
  c.save(); c.translate(x, y); c.scale((seed % 7 < 4 ? 1 : -1) * size / 100, size / 100);
  if (!floats) { c.fillStyle = "rgb(22 26 14 / .3)"; c.beginPath(); c.ellipse(4, 1, kind === "marmot" ? 38 : 76, 9, 0, 0, 7); c.fill(); }
  c.globalAlpha = 1 - haze * .45;
  if (kind === "sheep") sheep(c, grazing, seed); else if (kind === "marmot") marmot(c); else if (kind === "swan") swan(c);
  else if (kind === "duck") duck(c, seed); else if (kind === "boat") boat(c, seed); else quadruped(c, kind, grazing && kind !== "stag" && kind !== "ibex", seed);
  c.restore();
}

// A bird in flight, from below: two bent wings, a body and a tail. `beat` goes from -1 to 1.
export function drawBird(c: Context, x: number, y: number, span: number, beat: number, bank: number, color: string, raptor: boolean) {
  c.save(); c.translate(x, y); c.rotate(bank); c.scale(span / 100, span / 100);
  c.fillStyle = color;
  for (const side of [-1, 1]) {
    const lift = -13 - beat * 15, tip = lift + (raptor ? -3 : 15 + beat * 3), chord = raptor ? 15 : 9;
    c.beginPath(); c.moveTo(0, -4);
    c.quadraticCurveTo(side * 13, lift - 6, side * 27, lift);
    c.quadraticCurveTo(side * 40, lift + 1, side * 50, tip);
    if (raptor) for (let n = 0; n < 4; n++) { c.lineTo(side * (45 - n * 2.4), tip + 4 + n * 2.6); c.lineTo(side * (49 - n * 2.8), tip + 5.5 + n * 3.2); }
    c.quadraticCurveTo(side * 34, lift + chord, side * 22, lift + chord + 1);
    c.quadraticCurveTo(side * 10, 2, 0, 6); c.closePath(); c.fill();
  }
  c.beginPath(); c.ellipse(1, 1, raptor ? 5.5 : 4, raptor ? 11 : 9, .5, 0, 7); c.fill();
  c.beginPath(); c.moveTo(-2, 5); c.lineTo(-11, raptor ? 19 : 14); c.lineTo(2, raptor ? 20 : 15); c.lineTo(4, 6); c.closePath(); c.fill();
  c.restore();
}
