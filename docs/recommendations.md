# Problem recommendations

Math Woods recommendations optimize for a useful next mathematical step, not time spent on the site.

## Current scope

The model powers the recommendation cards on the home page, the recommendation reader in the problem browser, and the
next-problem card shown after a solve. Admins can inspect its full scoring breakdown through:

`GET /api/recommendations/shadow?username=USERNAME&limit=20&language=fr`

Scores and profiles are computed on demand. Model 7 also stores small, user-owned daily batches of problem IDs and selection reasons. It does not persist a hidden user score. Shadow inspection is read-only and never creates batches or impressions.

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

## Short-term difficulty adaptation

The permanent target above changes slowly from declared level and long-term evidence. A separate temporary offset reacts
to recent recommendation outcomes. It is capped between `0` and `-15`, so it can make the next set easier without
rewriting the user's level.

Only a qualified recommendation day can create an automatic penalty: the user must have opened a problem from a
recommendation. A login without a recommendation open has no effect.

| Qualified outcome | Temporary effect |
| --- | ---: |
| Opened, not solved by the end of the day | `-5` |
| Started, not solved by the end of the day | `-7` |
| Blocked or marked too hard | up to `-10` immediately |
| Consecutive qualified days without a solve | penalties accumulate, capped at `-15` |
| Solved a recommended problem | `+5` toward zero |
| Multiple solves that day, or marked too easy | `+8` toward zero |

An unsolved day is evaluated only after that calendar day has ended in the site timezone (`Europe/Paris`). This avoids
classifying an attempt as unsuccessful while the user is still working. Outcomes remain linked to a recommendation for
14 days after its open. After inactivity, the offset decays toward zero by 3 points per complete week.

## Set composition and renewal

Each regular batch contains up to five suitable, distinct problems:

1. two problems within 8 difficulty points of the adjusted target;
2. one confidence-building problem 10–25 points easier;
3. one problem in a different, lower-affinity domain, within 15 points of the target;
4. one archival problem: created at least 60 days ago, currently published and reviewed, liked by at least two distinct people across translations, within 15 points of the target.

The archive and domain-discovery choices are reserved before filling other slots. Missing categories fall back to another suitable candidate; the archive requirements are never weakened to fill a slot. No candidate more than 25 points away is selected. Small pools can produce fewer than five suggestions.

A bounded, seeded variation diversifies similarly ranked candidates; the previous three batches and the current batch are avoided when alternatives exist. The seed includes the user, language, Paris calendar day, model version and renewal request key. A daily batch is shared across the home and browser panels. Concurrent requests use an atomic, duplicate-safe insert, and manual renewals are idempotent.

“Other problems” is available only in the Problems tab. It generates a new batch without changing chronological search results. The home keeps its recommendation cards and automatic daily renewal without showing a manual renewal button. If the pool has no new suitable candidates, the current batch remains and the UI explains that no other suggestions are available. An open, visible page checks for the next Paris day every minute and on returning to the tab.

The current batch ID is kept in the browser URL without adding a history entry. Back navigation can retrieve that exact owned batch during the same day. The reader also remembers its selected problem in session storage. Candidate eligibility is checked again on every server load: solved, dismissed, deleted or unpublished content is removed. Browsing another user's batch ID never grants access to it.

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
- Users cannot directly lower their recommendation target; temporary adjustments come only from recommendation outcomes.
- Conjectures, unrated problems, and problems with difficulty `>= 90` are never candidates.
- User-facing surfaces show problems, never the internal score or confidence.
- Recommendation changes should be checked against real profiles through the shadow endpoint and covered by focused tests.
- Model changes increment `RECOMMENDATION_MODEL_VERSION`.

## Evaluation

Prefer next-day recommendation-open and solve rates, plus explicit too-hard and too-easy feedback. Raw time on site is not
an optimization target. Any future experiment should preserve the no-login-signal rule, the temporary offset cap, and the
candidate eligibility guardrails.

## Verification

The new tables and event type are installed by `20261209190000_recommendation_rotation`; deploy the migration before starting code that uses model 7.

- `node --experimental-strip-types --test tests/recommendation-rotation.test.mjs`
- `RUN_RECOMMENDATION_DB_TESTS=1 node --experimental-strip-types --test tests/recommendation-batches.integration.test.mjs` (local PostgreSQL only)
- `node tests/recommendation-rotation.browser.mjs` (local Next server and PostgreSQL; Chromium and WebKit)

The integration and browser tests create isolated test accounts/problems and remove them afterwards. The browser test covers manual renewal, back navigation after renewal, selected-item restoration, hidden impressions, home cards and mobile overflow.
