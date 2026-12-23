import { test } from "node:test";
import assert from "node:assert/strict";
import { articleSnapshot, emptyArticle } from "../lib/articles.ts";
import { HIKE_START, canLinkHike, hasFinishedHike, hikeCrossroads, hikeLayout, MAX_HIKE_STEPS, hikeNumber, hikeState, isHikeOpen, parseHikeSteps, sortHike, stepsFromMarkdown, stepsToMarkdown, withHikeStart } from "../lib/hike.ts";

test("An article keeps its pages, and can be turned into a series of steps", () => {
  const markdown = "Avant.\n\n## Un $x^2$\n\nTexte.\n\n### Détail\n\nSuite.\n\n## Deux\n\n```\n## code\n```";
  assert.deepEqual(articleSnapshot({ ...emptyArticle, bodyMarkdown: markdown, steps: undefined }).steps, []);
  const steps = stepsFromMarkdown(markdown);
  assert.deepEqual(articleSnapshot({ ...emptyArticle, bodyMarkdown: markdown, steps }).steps, steps);
  assert.deepEqual(steps.map(s => [s.id, s.title]), [["step-1", ""], ["step-2", "Un $x^2$"], ["step-3", "Deux"]]);
  assert.ok(steps[1].bodyMarkdown.includes("### Détail"));
  assert.ok(steps[2].bodyMarkdown.includes("## code"));
  assert.ok(steps.every(s => s.difficulty === "MEDIUM"));
  assert.deepEqual(steps.map(s => s.parentId), [null, "step-1", "step-2"]);
  assert.equal(stepsToMarkdown(steps), markdown);
  assert.deepEqual(stepsFromMarkdown("  "), []);
  assert.equal(stepsFromMarkdown("Sans titre.").length, 1);
});

const node = (id, parentId, difficulty = "MEDIUM", joins = []) => ({ id, parentId, joins, difficulty });
//        ┌ b ─ c
// start ─┤   └ d
//        └ e
const tree = [node("a", null), node("b", "a", "HARD"), node("c", "b", "EASY"), node("d", "b"), node("e", "a", "EASY")];

test("Steps form a single tree and older hikes stay linear", () => {
  const full = tree.map(step => ({ ...step, title: step.id, bodyMarkdown: "" }));
  assert.deepEqual(parseHikeSteps(full), full);
  const linear = full.map(({ parentId, joins, ...step }) => step);
  assert.deepEqual(parseHikeSteps(linear).map(s => s.parentId), [null, "a", "b", "c", "d"]);
  const [a, b] = full;
  for (const steps of [null, [null], [a, a], [{ ...a, difficulty: "EXTREME" }], [{ ...a, id: "a b" }],
    [a, { ...b, parentId: null }], [a, { ...b, parentId: "b" }], [{ ...a, parentId: "b" }, b], [b, a]]) {
    assert.throws(() => parseHikeSteps(steps));
  }
  assert.deepEqual(sortHike([tree[0], tree[4], tree[1], tree[3], tree[2]]).map(s => s.id), ["a", "e", "b", "d", "c"]);
  assert.deepEqual(parseHikeSteps([{ ...full[0], deadEnd: true }]), [full[0]], "the dead ends of older hikes are ignored");
});

test("Progress follows the branches and survives changes made by the author", () => {
  assert.deepEqual(hikeState(tree, null), { current: "a", completed: [] });
  assert.deepEqual(hikeState(tree, { stepId: "d", completedStepIds: ["a", "b"] }), { current: "d", completed: ["a", "b"] });
  assert.equal(hikeState(tree, { stepId: "d", completedStepIds: ["a"] }).current, "b", "a locked step cannot be reached");
  assert.deepEqual(hikeState(tree, { stepId: "gone", completedStepIds: ["a", "gone"] }), { current: "b", completed: ["a"] });
  assert.deepEqual(hikeState(tree, { stepId: null, completedStepIds: ["a", "b"] }), { current: "a", completed: ["a", "b"] }, "after an adventure, the next one leaves from the start");
  assert.equal(hasFinishedHike(tree, ["a", "b"]), false);
  assert.ok(hasFinishedHike(tree, ["a", "e"]));
});

test("The end of a path leads back to the closest crossroads with something left to try", () => {
  assert.equal(hikeCrossroads(tree, "c", ["a", "b", "c"]).id, "b");
  assert.equal(hikeCrossroads(tree, "c", ["a", "b", "c", "d"]).id, "a");
  assert.equal(hikeCrossroads(tree, "c", tree.map(s => s.id)).id, "b");
  assert.equal(hikeCrossroads([tree[0]], "a", []), null);
});

//        ┌ b ─ c ┐
// start ─┤       ├ f ─ g
//        └ d ────┘
const meeting = [node("a", null), node("b", "a"), node("c", "b"), node("f", "c", "HARD", ["d"]), node("g", "f"), node("d", "a")];

test("Paths can meet again but never loop", () => {
  const full = meeting.map(step => ({ ...step, title: step.id, bodyMarkdown: "" }));
  assert.deepEqual(parseHikeSteps(full), full);
  const joined = (id, joins) => full.map(step => step.id === id ? { ...step, joins } : step);
  for (const steps of [joined("b", ["g"]), joined("b", ["b"]), joined("f", ["c"]), joined("f", ["d", "d"]), joined("f", ["z"]), joined("a", ["g"]), joined("f", "d")]) {
    assert.throws(() => parseHikeSteps(steps));
  }
  assert.ok(canLinkHike(meeting, "b", "d") && canLinkHike(meeting, "a", "f"));
  for (const [from, to] of [["g", "b"], ["c", "f"], ["d", "f"], ["b", "a"], ["b", "b"], ["b", "z"]]) assert.equal(canLinkHike(meeting, from, to), false);
  assert.equal(sortHike(meeting).map(s => s.id).join(""), "abcdfg");
  const f = meeting[3];
  assert.ok(isHikeOpen(f, ["a", "d"]) && isHikeOpen(f, ["a", "b", "c"]) && !isHikeOpen(f, ["a", "b"]));
  assert.equal(hikeCrossroads(meeting, "g", ["a", "b", "c", "f", "g"]).id, "a");
});

test("Paths that meet stay apart from the other steps, even in a large hike", () => {
  const { places, paths } = hikeLayout(meeting);
  assert.equal(places.get("f").depth, 3);
  const around = paths.find(p => p.from === "d" && p.to === "f").route;
  assert.equal(around.length, 3);
  assert.ok(Math.abs(around[1].row - places.get("c").row) > .7);
  const large = Array.from({ length: MAX_HIKE_STEPS }, (_, i) => node("s" + i, i ? "s" + Math.floor((i - 1) / 2) : null, "MEDIUM", i > 20 && i % 7 === 0 ? ["s" + (i - 20)] : []));
  const parsed = parseHikeSteps(large.map(s => ({ ...s, title: "", bodyMarkdown: "" })));
  const time = performance.now(), layout = hikeLayout(parsed);
  assert.ok(performance.now() - time < 500);
  const spots = [...layout.places.values()].sort((a, b) => a.depth - b.depth || a.row - b.row);
  assert.ok(spots.every((p, i) => !i || spots[i - 1].depth !== p.depth || p.row - spots[i - 1].row > .99));
  assert.ok(layout.rows <= 70, "a bushy hike stays of a reasonable height: " + layout.rows);
});

test("Every end of the tree has its own row, the harder paths above", () => {
  const { places, rows, depth } = hikeLayout(tree);
  assert.deepEqual([rows, depth], [3, 2]);
  const row = id => places.get(id).row;
  assert.equal(new Set(["c", "d", "e"].map(row)).size, 3);
  assert.ok(row("b") < row("e") && row("d") < row("c"));
  assert.equal(row("b"), (row("c") + row("d")) / 2);
});

test("The first page comes before the author's steps, without a number of its own", () => {
  const trail = withHikeStart(node(HIKE_START, null, "EASY"), tree);
  assert.deepEqual(trail.map(s => s.parentId), [null, HIKE_START, "a", "b", "b", "a"]);
  assert.equal(tree[0].parentId, null);
  for (const id of ["a", "d"]) assert.equal(hikeNumber(trail, id), hikeNumber(tree, id));
  assert.equal(hikeNumber(tree, "a"), 1);
  assert.equal(hikeState(trail, null).current, HIKE_START);
  assert.equal(isHikeOpen(trail[1], []), false);
  assert.deepEqual(hikeState(trail, { stepId: "b", completedStepIds: ["a"] }), { current: "b", completed: [HIKE_START, "a"] }, "progress saved before this page existed");
  assert.deepEqual(hikeState(trail, { stepId: null, completedStepIds: [HIKE_START, "a"] }), { current: HIKE_START, completed: [HIKE_START, "a"] });
  assert.throws(() => parseHikeSteps([{ ...tree[0], id: HIKE_START, title: "", bodyMarkdown: "" }]));
});
