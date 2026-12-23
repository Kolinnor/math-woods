import { lexer } from "marked";

export const HIKE_DIFFICULTIES = ["EASY", "MEDIUM", "HARD"] as const;
export type HikeDifficulty = (typeof HIKE_DIFFICULTIES)[number];
// `parentId` is the main path to a step: it gives the order of the list, where a parent
// always comes before its children and only the first step has none. `joins` are the other
// steps whose paths lead here as well. Paths may meet again but never loop.
export type HikeNode = { id: string; parentId: string | null; joins: string[]; difficulty: HikeDifficulty };
export type HikeStep = HikeNode & { title: string; bodyMarkdown: string };
export type HikeProgress = { stepId: string | null; completedStepIds: string[] };

export const MAX_HIKE_STEPS = 150;
// The page with the summary and the prerequisites. It comes before the author's steps and is not stored with them.
export const HIKE_START = "depart";

export function isHikeDifficulty(value: unknown): value is HikeDifficulty {
  return HIKE_DIFFICULTIES.includes(value as HikeDifficulty);
}

export function isHikeStepId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9-]{1,40}$/.test(value);
}

export function parseHikeSteps(value: unknown): HikeStep[] {
  if (!Array.isArray(value) || value.length > MAX_HIKE_STEPS) throw new Error("Invalid steps");
  const ids = new Set<string>();
  let previous: string | null = null;
  const steps = value.map(step => {
    const { id, title, bodyMarkdown, difficulty, joins = [] } = (step ?? {}) as Record<string, unknown>;
    // The first hikes had no crossroads: each step followed the previous one.
    const { parentId = previous } = (step ?? {}) as { parentId?: unknown };
    if (!isHikeStepId(id) || id === HIKE_START || ids.has(id) || typeof title !== "string" || typeof bodyMarkdown !== "string" ||
        !isHikeDifficulty(difficulty) || !Array.isArray(joins) ||
        (ids.size ? !ids.has(parentId as string) : parentId !== null)) throw new Error("Invalid step");
    ids.add(id);
    previous = id;
    return { id, parentId: parentId as string | null, joins: joins as string[], title, bodyMarkdown, difficulty };
  });
  for (const step of steps) {
    const parents = hikeParents(step);
    if (step.joins.some(id => !ids.has(id)) || new Set(parents).size !== parents.length || (step.parentId === null && parents.length)) {
      throw new Error("Invalid path");
    }
  }
  if (hikeDepths(steps).size !== steps.length) throw new Error("Looping path");
  return steps;
}

// Turning an article into a hike: its main headings become the steps.
export function stepsFromMarkdown(markdown: string): HikeStep[] {
  if (!markdown.trim()) return [];
  const tokens = lexer(markdown);
  const depth = Math.min(...tokens.flatMap(token => token.type === "heading" ? [token.depth as number] : []));
  const sections: { title: string; body: string }[] = [{ title: "", body: "" }];
  for (const token of tokens) {
    if (token.type === "heading" && token.depth === depth && sections.length < MAX_HIKE_STEPS) {
      sections.push({ title: token.text, body: "" });
    } else sections.at(-1)!.body += token.raw;
  }
  return sections.filter(section => section.title || section.body.trim()).map((section, i) => ({
    id: `step-${i + 1}`, parentId: i ? `step-${i}` : null, joins: [], title: section.title, bodyMarkdown: section.body.trim(),
    difficulty: "MEDIUM"
  }));
}

export function stepsToMarkdown(steps: HikeStep[]) {
  return steps.flatMap(step => [step.title && "## " + step.title, step.bodyMarkdown]).filter(Boolean).join("\n\n");
}

// Every step that leads to this one, the main path first.
export function hikeParents(step: HikeNode) {
  return step.parentId === null ? step.joins : [step.parentId, ...step.joins];
}

export function hikeChildren<T extends HikeNode>(steps: T[], id: string) {
  return steps.filter(step => step.parentId === id || step.joins.includes(id));
}

// The steps that can be reached from this one, itself included.
export function hikeAfter(steps: HikeNode[], id: string) {
  const seen = new Set([id]);
  let edge = [id];
  while (edge.length) {
    edge = steps.filter(step => !seen.has(step.id) && hikeParents(step).some(parent => edge.includes(parent))).map(step => step.id);
    edge.forEach(step => seen.add(step));
  }
  return seen;
}

// A new path may not loop, nor double an existing one.
export function canLinkHike(steps: HikeNode[], from: string, to: string) {
  const target = steps.find(step => step.id === to);
  return Boolean(target && target.parentId !== null && !hikeParents(target).includes(from) && !hikeAfter(steps, to).has(from));
}

// Length of the longest path to each step. Steps caught in a loop are left out.
export function hikeDepths(steps: HikeNode[]) {
  const depths = new Map<string, number>(), waiting = new Map(steps.map(step => [step.id, hikeParents(step).length]));
  const followers = new Map<string, HikeNode[]>();
  for (const step of steps) for (const id of hikeParents(step)) followers.set(id, [...followers.get(id) ?? [], step]);
  const ready = steps.filter(step => !waiting.get(step.id));
  for (const step of ready) {
    depths.set(step.id, Math.max(-1, ...hikeParents(step).map(id => depths.get(id)!)) + 1);
    for (const next of followers.get(step.id) ?? []) {
      waiting.set(next.id, waiting.get(next.id)! - 1);
      if (!waiting.get(next.id)) ready.push(next);
    }
  }
  return depths;
}

// From the start to this step, along the main paths.
export function hikeAncestry<T extends HikeNode>(steps: T[], id: string) {
  const path: T[] = [];
  for (let step = steps.find(item => item.id === id); step; step = steps.find(item => item.id === step!.parentId)) path.unshift(step);
  return path;
}

export function withHikeStart<T extends HikeNode>(start: T, steps: T[]): T[] {
  return [start, ...steps.map(step => step.parentId === null ? { ...step, parentId: start.id } : step)];
}

// The start has no number, so that readers and authors use the same ones.
export function hikeNumber(steps: HikeNode[], id: string) {
  return steps.findIndex(step => step.id === id) + (steps[0].id === HIKE_START ? 0 : 1);
}

export function isHikeOpen(step: HikeNode, completed: string[]) {
  return step.parentId === null || completed.includes(step.id) || hikeParents(step).some(id => completed.includes(id));
}

// Where the hiker stands. A null step means that the last adventure is over: the next one leaves
// from the start, and the completed steps stay checked. The author may have added, moved or deleted steps since the last visit.
export function hikeState(steps: HikeNode[], progress: HikeProgress | null) {
  const completed = steps.filter(step => progress?.completedStepIds.includes(step.id)).map(step => step.id);
  if (completed.length && steps[0].id === HIKE_START && completed[0] !== HIKE_START) completed.unshift(HIKE_START);
  const saved = steps.find(step => step.id === progress?.stepId && isHikeOpen(step, completed));
  const frontier = steps.find(step => !completed.includes(step.id) && isHikeOpen(step, completed));
  const current = progress?.stepId === null ? steps[0] : saved ?? frontier ?? steps[0];
  return { current: current.id, completed };
}

// Reaching the end of any path is enough.
export function hasFinishedHike(steps: HikeNode[], completed: string[]) {
  return steps.some(step => completed.includes(step.id) && !hikeChildren(steps, step.id).length);
}

// From the end of a path: the closest crossroads with a path left to try, or else the closest crossroads.
export function hikeCrossroads(steps: HikeNode[], id: string, completed: string[]) {
  const behind: HikeNode[] = [];
  for (let edge = steps.filter(step => step.id === id); edge.length;) {
    const ids = edge.flatMap(hikeParents);
    edge = steps.filter(step => ids.includes(step.id) && !behind.includes(step)).reverse();
    behind.push(...edge);
  }
  return behind.find(step => hikeChildren(steps, step.id).length > 1 && hikeChildren(steps, step.id).some(child => child.id !== id && !completed.includes(child.id)))
    ?? behind.find(step => hikeChildren(steps, step.id).length > 1) ?? null;
}

// The steps before always come first: the order of the form, the numbers and the snapshot.
export function sortHike<T extends HikeNode>(steps: T[]) {
  const sorted = new Map<string, T>();
  // Where paths meet, all of them come before the step they lead to.
  const visit = (step: T) => {
    if (sorted.has(step.id) || !hikeParents(step).every(id => sorted.has(id))) return;
    sorted.set(step.id, step);
    hikeChildren(steps, step.id).forEach(visit);
  };
  steps.filter(step => step.parentId === null).forEach(visit);
  return [...sorted.values()];
}

type Place = { depth: number; row: number };
export type HikeLayout = { places: Map<string, Place>; paths: { from: string; to: string; route: Place[] }[]; rows: number; depth: number };

// Columns follow the paths. At a crossroads, the harder paths go up and the easier ones go down.
export function hikeLayout(steps: HikeNode[]): HikeLayout {
  const depths = hikeDepths(steps), places = new Map<string, Place>(), paths: HikeLayout["paths"] = [];
  const harder = (a: HikeNode, b: HikeNode) => HIKE_DIFFICULTIES.indexOf(b.difficulty) - HIKE_DIFFICULTIES.indexOf(a.difficulty);
  const main = (id: string | null) => steps.filter(step => step.parentId === id).sort(harder);
  const depth = Math.max(0, ...depths.values());
  if (steps.every(step => !step.joins.length)) {
    // Every end of a tree has its own row, so branches never cross.
    let rows = 0;
    const visit = (step: HikeNode): number => {
      const children = main(step.id).map(visit);
      const row = children.length ? (children[0] + children.at(-1)!) / 2 : rows++;
      places.set(step.id, { depth: depths.get(step.id)!, row });
      return row;
    };
    main(null).forEach(visit);
    // A bushy tree would be far too tall: its branches then share the rows, as below.
    if (rows <= 6) {
      for (const step of steps) if (step.parentId !== null) paths.push({ from: step.parentId, to: step.id, route: [places.get(step.parentId)!, places.get(step.id)!] });
      return { places, paths, rows, depth };
    }
  }

  // Paths that meet again: a path skipping columns gets a stop in each of them, so that
  // it goes around the steps. Each column is then sorted and spread by its neighbours.
  type Stop = Place & { gap: number; before: Stop[]; after: Stop[] };
  const columns: Stop[][] = Array.from({ length: depth + 1 }, () => []), stops = new Map<string, Stop>();
  const stop = (at: number, gap: number) => {
    const made: Stop = { depth: at, row: 0, gap, before: [], after: [] };
    columns[at].push(made);
    return made;
  };
  const join = (a: Stop, b: Stop) => { a.after.push(b); b.before.push(a); };
  const visit = (step: HikeNode) => { stops.set(step.id, stop(depths.get(step.id)!, 1)); main(step.id).forEach(visit); };
  main(null).forEach(visit);
  for (const step of steps) for (const from of hikeParents(step)) {
    const route = [stops.get(from)!], end = stops.get(step.id)!;
    for (let at = route[0].depth + 1; at < end.depth; at++) { const next = stop(at, .6); join(route.at(-1)!, next); route.push(next); }
    join(route.at(-1)!, end);
    paths.push({ from, to: step.id, route: [...route, end] });
  }
  const mean = (list: Stop[], other: number) => list.length ? list.reduce((sum, item) => sum + item.row, 0) / list.length : other;
  const spread = (column: Stop[], wanted: number[]) => {
    // The closest rows to the wanted ones that keep the order and the distances.
    const groups: { sum: number; count: number }[] = [], offsets: number[] = [];
    column.forEach((item, i) => {
      offsets.push(i ? offsets[i - 1] + (column[i - 1].gap + item.gap) / 2 : 0);
      groups.push({ sum: wanted[i] - offsets[i], count: 1 });
      while (groups.length > 1 && groups.at(-2)!.sum / groups.at(-2)!.count > groups.at(-1)!.sum / groups.at(-1)!.count) {
        const last = groups.pop()!;
        groups.at(-1)!.sum += last.sum; groups.at(-1)!.count += last.count;
      }
    });
    let i = 0;
    for (const { sum, count } of groups) for (let n = 0; n < count; n++, i++) column[i].row = sum / count + offsets[i];
  };
  columns.forEach(column => spread(column, column.map((_, i) => i)));
  for (let turn = 0; turn < 12; turn++) {
    const forward = turn % 2 === 0;
    for (const column of forward ? columns : [...columns].reverse()) {
      if (turn < 8) {
        const wanted = new Map(column.map(item => [item, mean(forward ? item.before : item.after, item.row)]));
        column.sort((a, b) => wanted.get(a)! - wanted.get(b)!);
      }
      spread(column, column.map(item => mean(turn < 8 ? (forward ? item.before : item.after) : [...item.before, ...item.after], item.row)));
    }
  }
  const all = columns.flat(), top = Math.min(...all.map(item => item.row));
  for (const item of all) item.row -= top;
  for (const [id, item] of stops) places.set(id, item);
  return { places, paths, rows: Math.max(...all.map(item => item.row)) + 1, depth };
}

export function hikeDifficultyLabel(difficulty: HikeDifficulty, fr: boolean) {
  return { EASY: fr ? "Facile" : "Easy", MEDIUM: fr ? "Moyen" : "Medium", HARD: fr ? "Difficile" : "Hard" }[difficulty];
}
