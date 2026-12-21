/**
 * Optical centring of domain glyphs inside their coloured square, in CSS pixels.
 * Most symbols come from a fallback math font whose baseline sits higher than the
 * serif text font, so they render slightly too high. Values were measured from the
 * ink bounds of each rendered glyph (Edge on Windows) and rounded to a quarter pixel.
 */
export const DOMAIN_GLYPH_OFFSETS: Record<string, { x: number; y: number }> = {
  "algebraic-geometry": { x: 0.25, y: 0.5 },
  arithmetic: { x: 0, y: 1 },
  "complex-analysis": { x: 0, y: 1 },
  computation: { x: -0.25, y: 2.5 },
  "differential-equations": { x: 0, y: 1 },
  "differential-geometry": { x: 0, y: 1.5 },
  "general-topology": { x: 0, y: 1 },
  geometry: { x: 0.5, y: 1 },
  "graphs-discrete-math": { x: -0.25, y: 1.5 },
  "history-of-mathematics": { x: 0, y: 1 },
  logic: { x: 0, y: 1 },
  other: { x: 0.25, y: 0.5 },
  "probability-statistics": { x: 0, y: 1 },
  "real-analysis": { x: 0, y: 1 },
  "several-variable-functions": { x: 0.25, y: 1.5 },
  enigma: { x: 0, y: 1 },
  algebra: { x: 0, y: -0.5 }
};

export function domainGlyphTransform(value: string) {
  const offset = DOMAIN_GLYPH_OFFSETS[value];
  return offset ? `translate(${offset.x}px, ${offset.y}px)` : undefined;
}
