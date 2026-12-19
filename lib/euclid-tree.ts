import type { Proposition } from "./euclid.ts";

export const books = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII"];

export function label(p: Proposition) {
  return books[p.book] + "." + p.number;
}

// Show all shortest paths to the focus, keeping a shared proposition just once.
// Edges always join adjacent rows. Selecting any node shows all of its direct links.
export function generations(nodes: Proposition[], focus: Proposition, ancestors: boolean, depth: number) {
  const rows = [];
  let previous = [focus];
  const seen = new Set([focus.slug]);
  for (let level = 1; level <= depth; level++) {
    const row = [];
    for (const node of nodes) {
      if (seen.has(node.slug)) continue;
      const parents = previous.flatMap((near, i) =>
        (ancestors ? near.cites.includes(node.slug) : node.cites.includes(near.slug)) ? [i] : []);
      if (parents.length) {
        row.push({ node, parents });
        seen.add(node.slug);
      }
    }
    if (!row.length) break;
    // Keep siblings together to reduce crossings in the larger views.
    const midpoint = (indices: number[]) => indices.reduce((sum, i) => sum + i, 0) / indices.length;
    row.sort((a, b) => midpoint(a.parents) - midpoint(b.parents));
    rows.push({ level, row, innerCount: previous.length });
    previous = row.map(item => item.node);
  }
  return rows;
}
