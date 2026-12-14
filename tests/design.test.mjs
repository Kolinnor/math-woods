import assert from "node:assert/strict";
import test from "node:test";
import { groupRevisions } from "../lib/revision-groups.ts";

function revision(minutesAgo, patch = {}) {
  return {
    pageType: "CONCEPT", pageId: 7, editedById: 12,
    createdAt: new Date(Date.UTC(2026, 11, 14, 14, -minutesAgo)), ...patch
  };
}

test("a burst of edits retains all revisions, in order, within 30 minutes of the newest", () => {
  const rows = [0, 15, 30, 31, 32].map(minute => revision(minute));
  assert.deepEqual(groupRevisions(rows), [rows.slice(0, 3), rows.slice(3)]);
  assert.deepEqual(groupRevisions([]), []);
});

test("an intervening edit to another page, type or author ends a group", () => {
  for (const change of [{ pageType: "PROBLEM" }, { pageId: 8 }, { editedById: 5 }]) {
    const rows = [revision(0), revision(1, change), revision(2)];
    assert.deepEqual(groupRevisions(rows), rows.map(row => [row]));
  }
});

test("unknown authors cannot be assumed to be the same person", () => {
  const rows = [0, 1].map(minutes => revision(minutes, { editedById: null }));
  assert.deepEqual(groupRevisions(rows), rows.map(row => [row]));
});
