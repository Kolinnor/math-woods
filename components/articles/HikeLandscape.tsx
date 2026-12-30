import { memo } from "react";
import { HIKE_INK, type Shape } from "@/lib/hike-drawing";

export const HikeLandscape = memo(function HikeLandscape({ shapes, width, height }: { shapes: Shape[]; width: number; height: number }) {
  return <svg className="hike-land" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" stroke={HIKE_INK} strokeWidth={1.1} strokeLinejoin="round" strokeLinecap="round" fill="none">
    {shapes.map(({ d, fill, stroke, width: thick, transform }, i) => <path key={i} d={d} fill={fill} stroke={stroke} strokeWidth={thick} transform={transform} />)}
  </svg>;
});

// The bear of the logo, out for a walk.
export function HikeBear({ x, y, size }: { x: number; y: number; size: number }) {
  return <svg className="hike-marker" width={56 * size} height={66 * size} viewBox="0 0 56 66" style={{ left: x - 27 * size, top: y - 63 * size }} aria-hidden="true"
    stroke={HIKE_INK} strokeWidth={1.3} strokeLinejoin="round" strokeLinecap="round">
    <path d="M47 26L51 63" strokeWidth={3.6} /><path d="M47 26L51 63" stroke="#c79a5e" strokeWidth={1.7} />
    <path d="M20 46L14 58L11 63H21L26 52Z" fill="#4c331b" />
    <path d="M28 47L31 57L30 63H41L39 58L38 45Z" fill="#7c5328" />
    <path d="M20 27Q15 42 20 51Q29 56 38 50Q42 38 36 26Z" fill="#7c5328" />
    <path d="M9 27Q8 24 12 24L21 25L20 46L11 45Q8 45 8 41Z" fill="#b4472f" />
    <path d="M9 34L20 35" /><path d="M8 20H20V25H8Z" fill="#eadcbb" />
    <path d="M22 26Q27 34 23 45" fill="none" strokeWidth={2.4} />
    <path d="M29 31Q34 39 45 37L49 33L46 29L42 31L35 28Z" fill="#8c6032" />
    <circle cx="20" cy="8" r="5" fill="#7c5328" /><circle cx="20.500" cy="8.500" r="2.300" fill="#d8a878" />
    <path d="M18 15Q19 5 30 5Q39 5 41 13L48 16Q51 19 47 23Q42 27 34 27Q20 28 18 15Z" fill="#7c5328" />
    <circle cx="31" cy="5.500" r="4.600" fill="#7c5328" /><circle cx="31" cy="6" r="2.100" fill="#d8a878" />
    <path d="M40 14L48 16Q51 19 47 23Q42 26 38 23Q35 18 40 14Z" fill="#d8a878" />
    <path d="M46 15Q51 15 50 18Q48 20 46 18Z" fill={HIKE_INK} /><path d="M41 22Q44 23 46 21" fill="none" />
    <circle cx="35.500" cy="14" r="1.700" fill={HIKE_INK} />
  </svg>;
}
