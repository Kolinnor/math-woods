# Problem recommendations

Math Woods recommendations optimize for a useful next mathematical step, not time spent on the site.

## Current scope

The model powers the recommendation cards on the home page, the recommendation reader in the problem browser, and the
next-problem card shown after a solve. Admins can inspect its full scoring breakdown through:

`GET /api/recommendations/shadow?username=USERNAME&limit=20&language=fr`

Scores and profiles are computed on demand. Model 8 stores small, user-owned daily batches of problem IDs and selection reasons. It persists the member’s preference separately from the computed estimate. Shadow inspection is read-only and never creates batches or impressions.

## Inputs

- declared mathematics level;
- declared mathematical domains;
- deduplicated attempts across translations;
- solved, blocked, started and review-later states;
- favorites and explicit reactions;
- problem difficulty, domain, quality, type and creation date;
- distinct likes across translations for the archival slot (self-likes and deleted accounts do not qualify).

The model does not use login frequency, general page views, dwell time, cursor activity or inferred abandonment. An open
is counted only when a signed-in user follows a link produced by the recommendation system. Opening the same recommended
translation group repeatedly on one day creates a single daily `OPENED` event.

## Long-term profile and score

The internal profile contains a target difficulty, its confidence, and domain affinities with separate evidence and
confidence values. These are estimates for ranking content, not measures of a person's worth or mathematical ability.

Each user-problem pair receives explainable components for difficulty fit, domain relevance or discovery, review status,
resuming an attempt, favorites, exercise suitability for introductory levels, freshness and repeated-open fatigue.
Difficulty reactions adjust the long-term target gradually; more/less-like-this reactions adjust domain affinities.

Solved, started, blocked and saved-for-later translation groups, and problems authored by the user, are excluded from discovery. Unfinished work remains available in the separate Problems in progress panel. Permanent dismissals also exclude every translation.

## Centre and difficulty range

Model 8 estimates a centre from the declared level and up to eight distinct successes, ordered by
difficulty plus two, weighted by recency (180-day half-life). Each contributes one eighth of its
weighted difference from the starting point. The highest observation can exceed the higher of the
starting point and second observation by at most 12 points. Easy practice can lower an explicit
starting point by at most six points (24 with no declared level). Authored problems are excluded.
The solve date takes priority over later edits to notes. Explicit feedback adds up to ten points in
either direction, fading with a 240-day half-life. “Too easy” can only raise the estimate and
“too hard” can only lower it, including when a suggestion is dismissed.

Five soft targets normally sit at −13, −6, 0, +6 and +13 from the centre. All are bounded to 1–89.
Only the two outer targets on the relevant side widen with recent evidence.

- Opening or reading, impressions and inactivity never count as failures. A recommended start still
  in progress after three Paris calendar days contributes 3 points of downward spread. An explicit
  block or too-hard event contributes 5. Take the maximum per day, fade after one week, expire at
  21 days and cap the total at 12. The second slot moves only after more than three points.
- Distinct solves at least six points above the automatic centre, including solves from search,
  extend the last target by up to 12 points. The fourth target moves only after repeated success.
  Evidence fades between 14 and 28 days. Declaring a preference does not change this threshold.
- The two ends can widen at the same time. Neither moves the centre. Attempts and feedback can
  still influence the separate long-term estimate.

## Manual difficulty preference

The arrow beside “Other problems” in the Problems tab offers easier, harder and automatic.
Each direction adds two points in that direction to a signed account preference (maximum ten
either way) and a further ten to **this batch only**. A first click therefore requests a shift
of twelve. A plain renewal or a new day keeps only the account preference. Automatic clears both.
The declared mathematics level never changes. There is no rating in the client response.

The preference applies across languages. Each batch stores its own temporary boost and the account
preference version. An owned, current batch is required to change the preference. The version
increment and first batch are written in one transaction. Old links cannot undo a later choice.
A reload or refill of the same batch preserves its boost. Ordinary renewals keep their normal
history within that preference version. The reset remains available if a manual choice yields no items.

## Set composition and renewal

A regular batch has up to five distinct recommendations sorted from accessible to challenging.
The reader initially opens the middle item and remembers later choices. The next-problem card
also starts near the middle. Quality, domain affinity, repetition and a seeded variation contribute to
selection at each target. Prefer a new candidate at comparable difficulty. The outer limit remains
25 points from the adjusted centre. Small catalogues may yield fewer than five candidates.

Reserve a suitable place for an archive if available (published, reviewed, at least 60 days old, liked
by two distinct eligible members across translations, within 15 points of the centre), then one for
domain discovery if available. Neither category needs the last place. Missing categories use ordinary
candidates. Refills target the vacant positions, preferring difficulties between their surviving neighbours.

A bounded, seeded variation diversifies similarly ranked candidates; the previous three batches and the current batch are avoided when alternatives exist. The seed includes the user, language, Paris calendar day, model version and renewal request key. A daily batch is shared across the home and browser panels. Concurrent requests use an atomic, duplicate-safe insert, and manual renewals are idempotent.

“Other problems” is available only in the Problems tab. It generates a new batch without changing chronological search results. The home keeps its recommendation cards and automatic daily renewal without showing a manual renewal button. If the pool has no new suitable candidates, the current batch remains and the UI explains that no other suggestions are available. An open, visible page checks for the next Paris day every minute and on returning to the tab.

The current batch ID is kept in the browser URL without adding a history entry. Back navigation can retrieve that exact owned batch during the same day. The reader also remembers its selected problem in session storage. Browsing another user's batch ID never grants access to it.

Every server load checks eligibility again. Solving, starting or dismissing a problem, or removing it from the catalogue, frees its slot. The server fills only the gaps with suitable candidates, respecting temporary pauses and retaining archive and discovery representation where possible. The batch keeps its ID and the other suggestions keep their positions when enough replacements exist. Both panels use the same stored replacements, including on reload. Undoing a dismissal restores the original suggestion if the replacement still occupies that slot. A small pool may leave fewer than five suggestions until more problems qualify.

The home shows all five suggestions, including the archive. The next-problem card uses the same eligible daily selection. Anonymous visitors retain their curated home suggestions.

## Visible impressions and repetition

`SHOWN` is recorded only after a recommendation has been at least half visible for one second in a visible tab. The reader counts its selected heading; the home counts visible cards. Hidden tabs, prefetched data and offscreen suggestions do not count. The server verifies ownership of the batch and membership of the problem.

Impressions are deduplicated by user, translation group and Paris calendar date. Three separate display days without an open pause that group for seven days in newly generated batches. Opens reset the streak; the same day's open wins over an impression. Displays during the pause do not extend it indefinitely. Existing batches remain stable until renewed or the next day.

Impressions are completely excluded from difficulty adaptation, including its inactivity clock. They cannot count as failed attempts or delay recovery. No tracking of dwell time, pointer activity or general page visits is added.

## Event storage

`RecommendationEvent` is append-only at daily granularity and unique by user, date, problem scope, and event type. Events
store the translation group so opening one language and solving another remains one learning sequence. Events older than
90 days are not loaded by the online ranker.

The legacy `ProblemRecommendationExposure` aggregate remains responsible for candidate fatigue. It is now updated only
for genuine recommendation opens and is removed when the translation group is solved.

## Guardrails

- The score is internal and must not be displayed as a user rating.
- A score orders candidates; it is not a probability of success.
- Recommendations must remain language-aware when connected to a user-facing surface.
- Only the authenticated member can change their preference. No arbitrary target can be submitted.
- Conjectures, unrated problems, and problems with difficulty `>= 90` are never candidates.
- User-facing surfaces show problems, never the internal score or confidence.
- Recommendation changes should be checked against real profiles through the shadow endpoint and covered by focused tests.
- Model changes increment `RECOMMENDATION_MODEL_VERSION`.

## Evaluation

Prefer next-day recommendation-open and solve rates, plus explicit too-hard and too-easy feedback. Raw time on site is not
an optimization target. Any future experiment should preserve the no-login-signal rule, the preference and spread caps, and the
candidate eligibility guardrails.

## Verification

Apply `20261219180000_recommendation_difficulty` before starting model 8. Existing accounts default to automatic. Model 7 batches are not reused.

- `node --experimental-strip-types --test tests/recommendation-rotation.test.mjs`
- `RUN_RECOMMENDATION_DB_TESTS=1 node --experimental-strip-types --test tests/recommendation-batches.integration.test.mjs` (local PostgreSQL only)
- `node tests/recommendation-rotation.browser.mjs` (local Next server and PostgreSQL; Chromium and WebKit)

The integration and browser tests create isolated test accounts/problems and remove them afterwards. The browser test covers manual renewal, back navigation after renewal, selected-item restoration, hidden impressions, refilling after a solve, undoing a dismissal, home cards and mobile overflow.
