import test from "node:test";
import assert from "node:assert/strict";
import { selectUnreviewedReminder } from "../lib/unreviewed-problem-reminder.ts";

const now = new Date("2026-12-21T12:00:00Z");
const hoursAgo = (hours) => new Date(now.getTime() - hours * 3_600_000);

test("only problems waiting more than a day are mentioned", () => {
  const options = { now, todayDateKey: "2026-12-21" };
  assert.equal(selectUnreviewedReminder([{ id: 1, createdAt: hoursAgo(23) }], options), null);
  assert.equal(selectUnreviewedReminder([{ id: 1, createdAt: hoursAgo(25) }], options)?.id, 1);
});

test("the reminder disappears for the day once dismissed", () => {
  const problems = [{ id: 1, createdAt: hoursAgo(72) }];
  assert.equal(selectUnreviewedReminder(problems, { now, todayDateKey: "2026-12-21", dismissedOn: "2026-12-21" }), null);
  assert.equal(selectUnreviewedReminder(problems, { now, todayDateKey: "2026-12-21", dismissedOn: "2026-12-20" })?.id, 1);
});

test("several waiting problems take turns, one per day", () => {
  const problems = [{ id: 1, createdAt: hoursAgo(100) }, { id: 2, createdAt: hoursAgo(80) }, { id: 3, createdAt: hoursAgo(5) }];
  const picks = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]
    .map((todayDateKey) => selectUnreviewedReminder(problems, { now, todayDateKey })?.id);
  assert.deepEqual(new Set(picks), new Set([1, 2]));
  assert.notEqual(picks[0], picks[1]);
});
