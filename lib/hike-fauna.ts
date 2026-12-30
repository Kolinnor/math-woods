import type { Shape } from "./hike-drawing";

// Small flat animals, feet at the origin and looking right.
const SNOW = "#f4efe2", DARK = "#5b3d20", INK = "#14251d";
const ANIMALS = {
  deer: [
    { d: "M-12 -19l-4 3l4 2Z", fill: SNOW },
    { d: "M-10 -14h2.600v14h-2.600ZM-5.500 -13h2.400v13h-2.400ZM4 -13h2.400v13h-2.400ZM8 -14h2.600v14h-2.600Z", fill: DARK },
    { d: "M12 -35L8 -44M10 -39.500L14.500 -44M14 -35L18 -43", width: 1.5 },
    { d: "M-12 -18Q-12 -22 -7 -22L5 -21L10 -32Q11 -36 15 -35L21 -31.500Q22 -29 19 -29L15 -29L12 -15Q10 -11 5 -12L-8 -11Q-12 -12 -12 -18Z", fill: "#a8743f" },
    { d: "M15.500 -32.500h.01", width: 1.900 }
  ],
  ibex: [
    { d: "M-10 -13h2.800v13h-2.800ZM-5.500 -12h2.400v12h-2.400ZM4 -12h2.400v12h-2.400ZM8 -13h2.800v13h-2.800Z", fill: "#6f5a3e" },
    { d: "M14 -24l0 5l3 -5Z", fill: "#6f5a3e" },
    { d: "M-12 -17Q-12 -22 -7 -21L5 -20L9 -27Q11 -31 15 -30L20 -26Q20 -24 17 -24L14 -24L12 -14Q10 -10 5 -11L-8 -10Q-12 -11 -12 -17Z", fill: "#d9c8a4" },
    { d: "M13 -30Q8 -42 -1 -35Q6 -36 10 -28Z", fill: "#6f5a3e" },
    { d: "M15.500 -27.500h.01", width: 1.900 }
  ],
  fox: [
    { d: "M-8 -11Q-14 -17 -22 -13Q-19 -5 -7 -7Z", fill: "#c0622f" },
    { d: "M-22 -13Q-19 -14.800 -16.500 -14.500L-16.500 -8Q-20.500 -9 -22 -13Z", fill: SNOW },
    { d: "M-7 -6h2.500v6h-2.500ZM-3 -6h2.300v6h-2.300ZM4 -7h2.300v7h-2.300ZM7.500 -7h2.500v7h-2.500Z", fill: "#4c331b" },
    { d: "M-9 -11Q-2 -14 6 -12L9 -16L8 -21.500L12 -18.500L15 -21.500L16 -17L22 -13Q20 -11.500 15 -11L11 -6L-7 -5Q-10 -7 -9 -11Z", fill: "#c0622f" },
    { d: "M15 -15h.01", width: 1.800 }
  ],
  rabbit: [
    { d: "M6 -14L2 -23Q6 -23 8 -15ZM8 -15L8.500 -24Q12 -21 10.500 -14Z", fill: "#c9ad86" },
    { d: "M-8 0Q-10 -9 -2 -10Q3 -10 4 -12Q5 -15.500 8 -15.500Q13 -14.500 13 -11Q12 -8 8 -8Q8 -3 10 0Z", fill: "#c9ad86" },
    { d: "M-8 -6a2.600 2.600 0 1 0 .3 5Z", fill: SNOW }, { d: "M9.500 -12h.01", width: 1.700 }
  ],
  sheep: [
    { d: "M-7 -6h2.200v6h-2.200ZM-3.500 -5h2.200v5h-2.200ZM2 -5h2.200v5h-2.200ZM5.500 -6h2.200v6h-2.200Z", fill: "#4c331b" },
    { d: "M-10 -6Q-14 -10 -10 -13Q-9 -18 -4 -16Q0 -20 4 -16Q9 -17 10 -12Q13 -8 9 -5Q5 -2 1 -4Q-3 -2 -6 -4Q-9 -3 -10 -6Z", fill: SNOW },
    { d: "M8 -14Q13 -17 16 -12Q18 -7 14 -7Q9 -7 8 -14Z", fill: "#4c331b" }, { d: "M12.500 -12h.01", stroke: SNOW, width: 1.600 }
  ],
  duck: [
    { d: "M9 -9.500l5 1l-5 1.500Z", fill: "#d58a35" },
    { d: "M-9 -7Q-4 -5 2 -6Q3 -8 2.500 -10Q4 -13.500 7.500 -12.500Q10.500 -11 9.500 -7.500Q9 -1 2 0Q-7 0 -9 -7Z", fill: SNOW }, { d: "M7 -10h.01", width: 1.600 }
  ]
} satisfies Record<string, Shape[]>;
export type Animal = keyof typeof ANIMALS;

export function drawAnimal(kind: Animal, x: number, y: number, size: number, facesLeft: boolean): Shape[] {
  const transform = `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${facesLeft ? -size : size} ${size})`;
  return ANIMALS[kind].map(shape => ({ ...shape, transform }));
}

export function drawCloud(x: number, y: number, size: number): Shape[] {
  return [{ d: "M-34 0Q-46 -2 -42 -12Q-37 -20 -26 -16Q-20 -32 -4 -27Q6 -36 17 -24Q30 -28 33 -15Q46 -14 42 -4Q40 0 32 0Z", fill: "#fbf8ef", stroke: "#8d9384", width: 1 / size,
    transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${size} ${size * .85})` }];
}

export function drawBird(x: number, y: number, size: number): Shape {
  return { d: "M-9 -4Q-4 -7 0 0Q4 -7 9 -4", width: 1.500 / size, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${size})` };
}

// One board for each path that leaves, in the colour of its difficulty.
const BOARDS = { EASY: "#3b7a4b", MEDIUM: "#d08a35", HARD: "#a63a2e" };
export function drawSignpost(x: number, y: number, size: number, ways: { kind: keyof typeof BOARDS; tilt: number }[]): Shape[] {
  const transform = `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${size.toFixed(2)})`, top = -18 - ways.length * 11;
  return [{ d: `M-1.800 0V${top}h3.600V0Z`, fill: "#7c5328", transform },
    ...ways.map(({ kind, tilt }, i) => ({ d: "M-7 -4.500H20L26 0L20 4.500H-7Z", fill: BOARDS[kind], stroke: INK,
      transform: `${transform} translate(0 ${top + 8 + i * 11}) rotate(${tilt.toFixed(1)})` }))];
}
