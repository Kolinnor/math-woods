import test from "node:test";
import assert from "node:assert/strict";
import { buildRecommendationProfile, neglectedProblemParts, scoreProblemRecommendation } from "../lib/recommendations.ts";
import { selectDailyFlashback } from "../lib/daily-problem-flashback.ts";

const now = new Date("2026-12-21T12:00:00Z");
const old = new Date("2026-06-01T12:00:00Z");
const profile = buildRecommendationProfile({ mathLevel: "UNDERGRAD", mathematicalDomains: ["ALGEBRA"], attempts: [], favorites: [] }, now);
const base = {
  id: 1, translationGroupId: "g", difficulty: 38, isConjecture: false, domains: ["ALGEBRA"],
  qualityStatus: "REVIEWED", isExercise: false, createdAt: old
};
const score = (extra) => scoreProblemRecommendation(profile, { ...base, ...extra }, { mathLevel: "UNDERGRAD", now }).score;

test("problems the reader already liked or opened lose weight", () => {
  assert.ok(score({ favorite: true }) < score({}) - 15);
  assert.ok(score({ exposureCount: 1, lastOpenedAt: now }) < score({}));
  assert.ok(score({ exposureCount: 1, lastOpenedAt: new Date("2026-01-01") }) < score({}));
});

test("old problems liked at least once but rarely seen gain weight", () => {
  const hidden = score({ communityLikeCount: 1, communityViewCount: 0 });
  const popular = score({ communityLikeCount: 1, communityViewCount: 30 });
  const unliked = score({ communityLikeCount: 0, communityViewCount: 0 });
  assert.ok(hidden > popular + 10);
  assert.ok(hidden > unliked + 15);
  assert.deepEqual(neglectedProblemParts({ createdAt: now, communityLikeCount: 3, communityViewCount: 0 }, now), []);
  assert.ok(score({ communityLikeCount: 0, communityViewCount: 40 }) < unliked);
});

test("flashback skips today, solved or liked problems and prefers untouched ones", () => {
  const entries = [
    { dateKey: "2026-12-21", translationGroupId: "today" },
    { dateKey: "2026-12-20", translationGroupId: "solved" },
    { dateKey: "2026-12-19", translationGroupId: "started" },
    { dateKey: "2026-12-18", translationGroupId: "fresh" }
  ];
  const options = { todayDateKey: "2026-12-21", seed: "7", excludedGroups: new Set(["solved"]), attemptedGroups: new Set(["started"]) };
  assert.equal(selectDailyFlashback(entries, options)?.translationGroupId, "fresh");
  assert.equal(selectDailyFlashback(entries, { ...options, excludedGroups: new Set(["solved", "fresh"]) })?.translationGroupId, "started");
  assert.equal(selectDailyFlashback(entries.slice(0, 2), options), null);
  assert.deepEqual(selectDailyFlashback(entries, options), selectDailyFlashback(entries, options));
});
