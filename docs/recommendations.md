# Problem recommendations

Math Woods recommendations optimize for a useful next mathematical step, not time spent on the site.

## Current scope

The model powers the recommendation cards on the home page, the recommendation reader in the problem browser, and the
next-problem card shown after a solve. Admins can inspect its full scoring breakdown through:

`GET /api/recommendations/shadow?username=USERNAME&limit=20&language=fr`

Scores and profiles are computed on demand. Model 10 stores small, user-owned selections of problem IDs and selection reasons for six hours. It persists the member’s preference separately from the computed estimate. Shadow inspection is read-only and never creates batches or impressions.

This version adapts [Thomas Lejeune’s PR #44](https://github.com/Kolinnor/math-woods/pull/44). A duration measured from creation gives readers a predictable amount of time with their selection, even across midnight.

## Inputs

- declared mathematics level;
- declared mathematical domains;
- deduplicated attempts across translations;
- solved, blocked, started and review-later states;
- favorites and explicit reactions;
- problem difficulty, domain, quality, type and creation date;
- distinct likes and readers across translations, excluding authors and deleted accounts.

A signed-in reader opening an unsolved, listed, published problem updates a private aggregate shared across translations.
This includes visits from search and direct links. Guests, the author and the guided tour are excluded. The counter
increments at most once in twelve hours. Only a recommendation link records a daily `OPENED` event and starts the
window for attributing subsequent attempts to a recommendation. Reading alone never affects estimated difficulty.

## Long-term profile and score

The internal profile contains a target difficulty, its confidence, and domain affinities with separate evidence and
confidence values. These are estimates for ranking content, not measures of a person's worth or mathematical ability.

Each user-problem pair receives explainable components for difficulty fit, domain relevance or discovery, review status,
resuming an attempt, favorites, exercise suitability for introductory levels, freshness and repeated-open fatigue.
Difficulty reactions adjust the long-term target gradually; more/less-like-this reactions adjust domain affinities.

Solved, started, blocked and saved-for-later translation groups, and problems authored by the user, are excluded from discovery. Unfinished work remains available in the separate Problems in progress panel. Permanent dismissals also exclude every translation.

## Centre and difficulty range

Model 10 estimates a centre from the declared level and up to eight distinct successes, ordered by
difficulty plus two, weighted by recency (180-day half-life). Each contributes one eighth of its
weighted difference from the starting point. The highest observation can exceed the higher of the
starting point and second observation by at most 12 points. Easy practice can lower an explicit
starting point by at most six points (24 with no declared level). Authored problems are excluded.
The solve date takes priority over later edits to notes. Explicit feedback adds up to ten points in
either direction, fading with a 240-day half-life. “Too easy” can only raise the estimate and
“too hard” can only lower it, including when a suggestion is dismissed.

The first four positions always stay below 60. Their usual targets sit at −13, −6, 0 and +6
from a centre capped at 53 before applying the account preference. This leaves room for a
progression and lets even the strongest readers lower all four targets on the first click.
These targets stay within 1–59. The final target uses the full adjusted estimate plus 13,
up to 89. A selection can contain no more than one problem rated 60 or above, always last,
including when a short selection grows or a problem is regraded.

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
Each click shifts the target by 12 points, bounded to 1–89. The account stores the full
difference from the automatic estimate. That difference persists across renewals, expiry,
devices and languages while the estimate continues to adapt. Automatic clears the difference.
The declared mathematics level never changes. There is no rating in the client response.

An owned, current batch is required to change the preference. The version increment and first
batch are written in one transaction. Old links cannot undo a later choice. Ordinary renewals
keep their normal history within that preference version. The reset remains available if a
manual choice yields no items.

## Set composition and renewal

A regular batch has up to five distinct recommendations sorted from accessible to challenging.
The reader initially opens the middle item and remembers later choices. The next-problem card
also starts near the middle. Quality, domain affinity, repetition and a seeded variation contribute to
selection at each target. Prefer a new candidate at comparable difficulty. Candidates below 60 must be
within 25 points of the third target. Those rated 60 or above must be within 25 points of the
full adjusted estimate. Small catalogues may yield fewer than five candidates.

Reserve a suitable place for an archive if available (published, reviewed, at least 60 days old, liked
by at least one eligible member across translations, within 15 points of the centre), then one for
domain discovery if available. Neither category needs the last place. Missing categories use ordinary
candidates. Refills target the vacant positions, preferring difficulties between their surviving neighbours.

A bounded, seeded variation diversifies similarly ranked candidates. The previous three batches and the current batch are avoided when alternatives exist. The seed includes the user, language, model and preference versions. Automatic renewals use the preceding batch ID so concurrent requests agree. Manual renewals use a unique request key for safe retries.

“Other problems” is available only in the Problems tab. It generates a new batch without changing chronological search results. If the pool has no new suitable candidates, the current batch remains and the UI explains that no other suggestions are available. The home and browser share the batch. Expiry is checked on a new visit or when returning to the tab. An open statement stays in place during reading.

The current batch ID is kept in the browser URL without adding a history entry. Back navigation can retrieve that exact owned batch within six hours of creation. Refills and reloads leave the deadline unchanged. Expired links resolve to the current selection. The reader also remembers its selected problem in session storage. Browsing another user's batch ID never grants access to it.

Every server load checks eligibility again. Solving, starting or dismissing a problem, or removing it from the catalogue, frees its slot. The server fills only the gaps with suitable candidates, respecting temporary pauses and retaining archive and discovery representation where possible. The batch keeps its ID and the other suggestions keep their positions when enough replacements exist. Both panels use the same stored replacements, including on reload. Undoing a dismissal restores the original suggestion if the replacement still occupies that slot. A small pool may leave fewer than five suggestions until more problems qualify.

The home shows all five suggestions, including the archive. The next-problem card uses the same selection. Anonymous visitors retain their curated home suggestions.

## Community counts and past daily problems

Reviewed problems at least 30 days old gain visibility when liked but seldom opened or attempted. Already opened or liked problems receive a personal penalty. PostgreSQL counts distinct readers per translation group across opens and attempts. A dismissal with zero opens contributes no view. Only totals are cached for one hour per server process, with one shared query during concurrent refreshes. User eligibility, dismissals and preferences are checked live.

A full saved batch rechecks only its five problems. Generating or repairing a batch fetches lightweight ranking fields for the pool, then text and author details for just the selected items.

After solving today's problem, a member may see a past daily problem in the same slot. A stable per-member, per-day ordering favours unattempted problems. Only reviewed, published, listed problems in the requested language qualify. Authored, solved, liked and dismissed groups are excluded across translations. PostgreSQL returns a single candidate. Today's original card remains accessible.

## Visible impressions and repetition

`SHOWN` is recorded only after a recommendation has been at least half visible for one second in a visible tab. The reader counts its selected heading; the home counts visible cards. Hidden tabs, prefetched data and offscreen suggestions do not count. The server verifies ownership of the batch and membership of the problem.

Impressions are deduplicated by user, translation group and Paris calendar date. Three separate display days without a recommendation open pause that group for seven days in newly generated batches. A recommendation open resets the streak and takes priority over an impression on the same day. Displays during the pause do not extend it indefinitely. Existing batches remain stable until renewed or expired.

Impressions are completely excluded from difficulty adaptation, including its inactivity clock. They cannot count as failed attempts or delay recovery. No tracking of dwell time, pointer activity or general page visits is added.

## Event storage

`RecommendationEvent` is append-only at daily granularity and unique by user, date, problem scope, and event type. Events
store the translation group so opening one language and solving another remains one learning sequence. Events older than
90 days are not loaded by the online ranker.

The `ProblemRecommendationExposure` aggregate tracks repeated problem visits and dismissals. It is removed when the translation group is solved.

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

Model 10 requires `20261223170000_permanent_recommendation_offset` to widen the allowed
account offset to ±88. Existing account offsets are preserved. Earlier batches expire on upgrade.
New batches leave the legacy `difficultyBoost` column at zero.

- `node --experimental-strip-types --test tests/recommendation-rotation.test.mjs`
- `RUN_RECOMMENDATION_DB_TESTS=1 node --experimental-strip-types --test tests/recommendation-batches.integration.test.mjs` (local PostgreSQL only)
- `node tests/recommendation-rotation.browser.mjs` (local Next server and PostgreSQL; Chromium and WebKit)

The integration and browser tests create isolated test accounts/problems and remove them afterwards. The browser test covers manual renewal, back navigation after renewal, selected-item restoration, hidden impressions, refilling after a solve, undoing a dismissal, home cards and mobile overflow.
