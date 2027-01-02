# Markdown and LaTeX Editor Regression Log

This file records editor bugs that have already happened in Math Woods. Read it before touching
`components/markdown/MarkdownEditor.tsx`, `lib/latex-ranges.ts`, `lib/markdown.ts`, or the editor CSS in
`app/globals.css`.

The goal is not ceremony. The goal is to stop a new fix from quietly undoing an older fix.

Entries are ordered newest first; add new dated entries above the older ones.

## 2027-01-02 - One line break per Enter in WebKit

At the end of a nonempty line, WebKit could insert two breaks while leaving
the caret on the first new line. This affected both Enter in solutions and
Shift+Enter in chat. Use CodeMirror's insertNewline after Markdown and LaTeX
shortcuts have had their turn. Leave chat submission, titles and input method
composition alone. On Android, CodeMirror can replay Shift+Enter without the
modifier. Only a trusted keypress may submit chat. Handle the opt-in LaTeX
shortcut on the original event, before the modifier is lost. Check repeated line
breaks and chat submission in `tests/editor-line-breaks.browser.mjs` on WebKit, Chromium and emulated Android.

## 2026-12-31 - Link to chapters and other explorations

Keep chapter choices in sync with unsaved edits on every article page. Read
the editors in their current order when opening the picker. A move must only
change the page number, including in captions. Never expose private page names
in the reader. Check the preview, history and translated links in
`tests/exploration-pages.browser.mjs`, and the access checks in
`tests/editor-links.test.mjs` with local PostgreSQL.

## 2026-12-31 - Keep paragraph gaps beside article images

A bold paragraph moved back beside a portrait on preview. Markdown collapsed
three blank lines into one gap, losing 32px at the default size. Preserve
extra block spacing in articles and match bold text and inline math wrapping
in the editor. Compare the next paragraph's position after saving in
`tests/markdown-figures.browser.mjs`, including at the bottom of the float.

## 2026-12-30 - Keep line numbers against the editor frame

Centering a constrained CodeMirror text column inside a wide exploration editor
left a large gap before the line numbers. Size the outer form to fit the reading
column and use the same prose editor styles as problem statements. Keep the
gutter flush with the frame. `tests/markdown-figures.browser.mjs` compares both
editors and checks the saved image, caption and text width against the preview.

## 2026-12-30 - Match exploration editing and reading widths

A saved photo could change size and wrap different lines. CodeMirror used
the whole form, its own type and a shorter image limit. Drafts without a
contents menu also gained the space occupied by actions on the public page.
Share the reading column, text and caption metrics, including the line
height used for a vertical drag. Include the figure number when measuring
captions and keep the source line's height inside the float's padding to
prevent overlap in WebKit. Keep Markdown markers and source lines editable.
Compare both views with and without headings in
`tests/markdown-figures.browser.mjs`.

## 2026-12-30 - Keep text beside moved figures after saving

An image could sit next to a heading, quotation or formula in CodeMirror
but push the entire section below it on preview. The reader cleared those
blocks and also stopped floating at 32rem, just above the width left by the
exploration sidebar on some tablets. Keep ordinary text blocks in the flow,
give quotes room for their border and use native floats unless the author
set a row offset. Exercise drag, save, preview and resizing in both engines
in tests/markdown-figures.browser.mjs.

## 2026-12-30 - Keep the caption link picker open in WebKit

Clicking a search result inside the modal image settings can send focus to
the dialog itself before the button click. Let that focus event pass through
the editor's outside-interaction handler. Keep mouse dismissal elsewhere and
test selection and insertion on mobile WebKit in tests/markdown-figures.browser.mjs.

## 2026-12-30 - Wrap editor text around moved images and their captions

The editor reserved an entire block for a side image, its fallback alt text
and a wrapping toolbar. Float the visible image and caption together in wide
columns. Keep position relative to the column and the paragraph, without
inserting blank lines or splitting formulas. WebKit loses margin offsets when
a shape continues into the next block and can cache the placeholder height
of a lazy image. Enable the editor contour on load. Check for overlap after a
diagonal drag, and undo in one step. See tests/markdown-figures.browser.mjs.

## 2026-12-24 - Reopen saved exploration drafts after a deployment

An editor opened before a deployment could save the draft successfully, then
render an error page when its old webpack runtime tried to load the new
ArticleForm. For saves and previews, compare the editor build only after a
successful write. If it differs, return just the server-generated destination
and use a fresh GET. Never replay a save or reload a form on a conflict.
Only treat a missing `call` as a bundle failure when the throwing frame is
the webpack runtime. Keep the existing cooldown. See
`tests/exploration-draft-save.browser.mjs` and `tests/core.test.ts`.

## 2026-12-24 - Keep image attribution and avoid extra line breaks

Changing a border or resizing rebuilt the image from its URL and alt text,
dropping the optional Markdown title and its library credit. Preserve the
authored suffix during size and border changes. Move and copy the exact image
range. Figure metadata stays in the source fragment, outside the image request.
A Markdown line break next to a block image must not produce an extra blank
line. Keep normal prose breaks, display math and CodeMirror line measurements.
See tests/markdown-figures.test.mjs and tests/markdown-figures.browser.mjs.

## 2026-12-03 - Link suggestions include accessible mathematician drafts

The editor's global link search filtered mathematicians to published entries,
even for admins who can open drafts. Include drafts, pending reviews and entries
needing work for the existing admin-only library search, with a localized status
label. Keep archived entries excluded and preserve the library access gate.
Inserting a link must never publish the target or broaden its reading permissions.
The PostgreSQL suggestion test covers status labels, roles, links and unchanged status.

## 2026-12-02 - Published forum messages must clear their drafts

The reply composer was keyed on the topic's last post number, so server
revalidation could remount it before its success effect removed the saved draft.
A pending autosave and the editor's deferred value notification could also leave
an older draft behind. Keep the composer stable across other users' replies,
read the submitted FormData, pause autosave during submission, and clear the
matching storage snapshot inside the action callback on confirmed success.
Reset the composer and submission token only after success; preserve failed
submissions and newer drafts saved in another tab.

## 2026-12-02 - Copy images as reusable editor content

The image toolbar copied only the storage URL, so pasting produced a link rather
than an image. Copy the exact Markdown image range from the current editor state:
this keeps the caption, optional title, width and border metadata. Do not fetch
or upload the image again, rewrite the document or change the undo history.
Clipboard success/failure is reported in the interface language; denied or missing
clipboard access must not claim success or produce an unhandled rejection.
The image clipboard browser test exercises copying and pasting between real
editors, subsequent image edits, failures and form preservation in Chromium/WebKit.

## 2026-12-02 - Links to future library entries

The explicit mathematician, history and reference filters now allow a missing
destination, just like concepts. Wait for a successful, current search and the
server's available types; errors or stale results never authorize a missing link.
Keep the original title in a validated query parameter, preserve it when reopening
the link, and offer a prefilled creation form on genuinely absent library pages.
Existing entries and access restrictions take precedence over the missing-page UI.
Problems and the All filter still require a selected result. Unit and real-editor
browser tests cover insertion, reopening, failures, permissions and custom labels.

## 2026-11-16 - Problem publication warnings preserve the whole form

The concept-link reminder and mandatory classification checks must compose with
translation-title confirmations. Submit the creation form in a transition without
React's automatic successful-action reset: a warning is not a saved problem.
Preserve title, statement, citations, checkboxes, classification and submitter fields
across retries. Concept links include ordinary Markdown, additional links and
exercise attachments. `tests/problem-publication.browser.mjs` checks the real form
components in Chromium and WebKit; server validation has separate regression tests.

## 2026-11-07 - Multiple concept proof editors keep stable input and drafts

Proof editors report their Markdown to a parent-owned, receipt-protected draft.
Do not feed the changing Markdown back as `initialValue`: that prop is part of
CodeMirror's setup dependencies and would reconstruct the editor on each keystroke,
losing focus, selection and undo state. Freeze it for the lifetime of each proof
editor; remount only for explicit draft recovery. Keep stable proof IDs when
reordering. Read the real editor textareas when submitting or previewing, so the
last keystroke is included even before the parent notification effect runs.
Failed saves must retain the complete list, titles, order and Markdown together.

## 2026-10-13 - Concept aliases shared by translations

Concept link suggestions must match aliases across a translation family before
choosing the reader's preferred language. An alias recorded only on the English
page must still suggest the French translation when available. Keep the matching
alias for ranking, and preserve explicit canonical destinations when reopening links.
Aliases may be saved on several translations of one concept, but never on unrelated
families; alias URL redirects are language dependent and must not be permanent.

## 2026-10-12 - Optional historical context drafts

History has a separate Markdown draft and a receipt-protected options draft.
Hiding the public section must preserve its text. Restore the visibility and
spoiler flags together with a failed edit; otherwise a restored problem history
could accidentally lose its spoiler warning. Only confirmed saves acknowledge
these drafts, and options from a different source baseline are not reapplied.
The editor mounts only when adding history or recovering an existing draft.

## Previous editor regressions to preserve

These are known behavioral fixes that should not be broken when changing live preview logic:

- Markdown live preview should update while typing, not only after the editor loses focus.
- Inline math delimited by single dollars, such as `$x^2$`, should render live when the cursor is outside that range.
- Display math delimited by double dollars, such as `$$x^2$$`, should render live when it is a standalone display range.
- Display math delimited by double dollars should render as centered display math even when it appears after other text
  on the same line.
- Pressing Backspace or Delete next to a rendered math range must delete one delimiter character, not the whole math
  block and not a character inside the math content.
- Pressing Backspace at the start of a line that begins with rendered math, for example before `$salut$ $$salut$$`,
  should delete the previous newline like normal text editing, not create or preserve a phantom extra line.
- Pressing Left, Right, Up, or Down next to a rendered math range should enter the math source, not skip over the whole
  range.
- Markdown headings and bullet points should preview in the editor, but their markup must remain editable when the
  cursor enters the relevant range.
- Right-clicking selected text should open the concept-link menu without losing the selected text.

## 2026-10-12 - Keep discussion reply drafts tied to their original comment

Reply forms use a separate draft key for each original comment. Use confirmed-save
receipts for those keys: a failed reply followed by another successful comment must
not erase the failed draft just because the discussion's reset signal changed.
Only acknowledge the submitted draft after the reply has actually been saved.
The editor's existing token check preserves any text edited after submission.

## 2026-10-08 - Preserve LaTeX commands and keyboard composition (issue #26)

Custom shorthand matched arbitrary suffixes: typing a space after `\iff` or
`\diff` expanded the `iff` suffix and corrupted the command. Word shorthands now
require a token boundary, excluding a preceding backslash, letter, number or
underscore. Keep standalone shortcuts and punctuation triggers working on both
Space and Tab; explicitly configured backslash-prefixed triggers remain supported.

The reported superscript corruption has not been reproduced with ordinary key
input. As a conservative guard, leave text and selection to CodeMirror while
`view.compositionStarted` is true, including the first dead-key/IME update. Do not
insert braces, expand shorthand or run keyboard shortcuts during composition,
and do not retroactively rewrite the committed text. Ordinary `^`/`_` input still
inserts braces; composed input may require the author to enter braces manually.
This guard is not proof that every platform-specific superscript issue is fixed.

Use darker syntax colors on the light editor background, including identifiers,
operators and brackets; preserve the light palette for dim/dark themes. Saved
source and rendered math are unchanged.

Guardrails: core tests cover literal commands, longer identifiers, standalone and
symbol shortcuts, Space/Tab, composition updates and normal superscript input.

## 2026-10-06 - Problem titles in existing solution links

Renaming a problem updated its URL and editor lookup, but existing solution links
kept the old literal Markdown label. At display time, resolve published/listed
problem links (including historical URLs) in a batch and replace a label only if
it matches a recorded title. Read distinct titles from problem revision snapshots;
never guess a missing historical title from a slug or replace custom prose.

Keep authored Markdown and revision history untouched. Preserve destinations,
query strings, fragments, code examples, external links and solution-specific
links. Render replacement titles through the sanitized inline LaTeX renderer.
No persistent cache: later renames are visible on the next page load.

Guardrails: content-slugs tests exercise existing solutions, repeated renames,
custom labels, access restrictions, folds, wiki links, reference-style links,
LaTeX and HTML sanitization through the shared content renderer.

## 2026-09-23 - Edit summaries and Markdown table alignment

Concept/problem summaries were limited to 240 characters only on the server,
turning long explanations into unhandled errors. Share a counter and typed server
validation across concept, problem and solution edits. Keep oversized pasted or
restored drafts intact, block submission with an explicit error, and preserve all
fields on server rejection or concurrent-edit conflicts. Only a successful save
acknowledges the submitted draft; solution summaries use the same receipt guard.

Solution edits now record optional justifications in PROOF revisions, in the same
transaction as the content. Display them only on the solution discussion page
after its visibility checks. Exclude PROOF revisions from generic recent-changes
and profile lists: summaries may reveal solutions, and IDs overlap across types.

Markdown table alignment was lost because sanitization stripped the parser's
align attributes and CSS forced left alignment. Permit only left/center/right on
th/td and let those explicit values override the default; keep unsafe attributes
and arbitrary cell styles disallowed.

Guardrails: recent-error-regressions, editor-draft-receipts and latex-svg tests;
form-feedback.browser and issue-rendering.browser check Chromium and WebKit.

## 2026-09-23 - Preserve KaTeX SVG strokes and vector width (issues #23, #24)

Cancellation lines disappeared from previews and published pages because the HTML
sanitizer removed SVG line elements. Vector accents kept their path but lost the
inline width that overrides KaTeX's width:100% rule; both Chromium and WebKit
measured a zero-width arrow. Formula colors were also stripped.

Allow only the SVG line coordinates/stroke width, a numeric SVG width style and
plain CSS colors needed for these formulas. Keep executable SVG, external resource
references, event handlers and other styles disallowed. Do not change editor input.

Guardrails: tests/latex-svg.test.mjs checks cancellation variants, vectors, colors
and unsafe markup. npm run test:issue-rendering:browser compares rendered SVG
geometry and stroke colors against direct KaTeX in Chromium and WebKit.

## 2026-09-22 - Shared real/imaginary-part and differential macros (PR #22)

The shared KaTeX macro table now renders `\Re` and `\Im` as upright operators,
and provides `\diff` as a thin space followed by an upright d. Both editor previews
and published Markdown use this table. Core rendering checks cover the operator
upright glyphs and differential spacing; source LaTeX remains unchanged.

## 2026-09-22 - Concept alias conflicts preserve the form

A concept alias matching another concept title, alias or historical URL threw an
unhandled error (production report 283, conflicting concept Sphere). Use a typed
alias conflict and return localized feedback from the creation and editing forms.
Keep the namespace checks and transaction rollback; unexpected failures and
authentication/success redirects still propagate.

Creation now dispatches the action manually so a rejected submission does not
reset uncontrolled fields. Preserve confirmation-button values and disable the
form while saving. Editing uses the existing ActionFeedbackForm for the same
preservation and pending behavior.

Guardrails: recent-error regression tests cover all three namespace conflicts and
localized action feedback; the form-feedback browser suite covers preserved input,
confirmation buttons, pending submissions and retry in Chromium and WebKit.

## 2026-09-16 - Link menu refreshes renamed destinations

Reopening a selected concept/problem link built its displayed destination from the
stored slug and never fetched current metadata. Resolve that exact destination on
each opening, without search ranking or language grouping changing the target.
Concept aliases and merged/renamed-page redirects resolve to the canonical page. Problem
lookups retain the editor search's published/listed restriction.

Keep custom link prose intact and offer an explicit "Use the current title as link
text" button. Resolution must not replace ongoing typing or another selection;
requests are abortable and never cached. Search keeps the raw accented query as
well as normalized variants, so renamed accented problem titles remain discoverable.

Guardrails: editor-link target unit tests and the Chromium/WebKit editor-link browser
suite cover renaming, canonical resolution, stable page identity and preserved labels.

Title edits now change concept/problem slugs in the same transaction and reserve
every previous URL as a redirect to the page ID. Returning to an earlier title is
supported; redirects must remain temporary to avoid cached redirect loops. Preserve
subpaths and query parameters, resolve historical wiki links as existing concepts,
and keep rename redirects out of the merged-concept history selector. Creation,
imports, aliases and renaming share a namespace lock to prevent URL reassignment.

## 2026-09-16 - Resolved wiki links and inline submission errors

Concept creation could fail with a duplicate InternalLink constraint when aliases,
redirects or translations converged on the same target and label. Deduplicate after
resolving the destination, retaining links with different labels and missing targets.
The source Markdown is unchanged.

Empty or overlong new solutions now return a localized inline validation message.
The form dispatches manually so rejection preserves the editor and language selection;
pending submissions disable the controls. Authentication and successful-save redirects
still propagate. Concept review also explains stale, non-usable statuses inline, and
the review button is hidden for statuses that cannot be reviewed.

Guardrail: `tests/recent-error-regressions.test.mjs` covers link collisions, form validation,
review eligibility and redirects; the browser check exercises failed submissions and retry.

## 2026-09-13 - Concept aliases support LaTeX

Aliases were rendered as raw text, and the comma-separated parser split formulas
such as `$[a,b]$` into separate aliases. Reuse the shared LaTeX range scanner when
splitting aliases, preserving formula punctuation and display-math newlines.
Keep the existing slug generation and ordinary comma/newline separators.
Concept details, lists, search, linked quote concepts and history use the sanitized
inline Markdown renderer for aliases. The field help documents `$…$` syntax.

Guardrail: `tests/core.test.ts` covers mixed prose/math aliases, supported delimiters,
escaped dollars, multiline display formulas, round trips and sanitized rendering.

## 2026-09-13 - Paste complete HTML figures in JSXGraph fences

Symptom: pasting an HTML/JavaScript figure into a JSXGraph fence failed with a JSON property-name error.
The renderer assumed every fence contained declarative JSON.

Accept full HTML documents and fragments in the existing fence. Preserve scripts, callbacks, controls and source
ordering in an opaque-origin sandboxed iframe; no figure-specific preset or code belongs in the renderer.
Legacy JSON boards retain their validation and rendering. Tolerate a matching pair of outer JSON-starter braces.

Guardrails: HTML stays encoded through Markdown sanitization and runs only in an allow-scripts frame. A trusted CSP
precedes authored markup. Keep same-origin access, site API requests, forms, popups and top navigation blocked.
Only bounded resize, readiness and error messages from the frame's own window can affect its holder.
Editing, refresh, unmount, multiple figures with identical IDs, runtime errors and themes are covered by the browser
suite in Chromium and WebKit, using the actual MathWoods response headers.

Validation: `npm run test:core` and `npm run test:jsxgraph:browser`.

Keep one mount observer per component lifetime: resetting the effect on every html prop change can dispose
a holder just mounted by the old observer and leave it stuck loading. Effect cleanup must release holder markers
as well as pending mounts for React StrictMode's setup/cleanup/setup cycle. The browser suite exercises both paths.

## 2026-09-11 - Historical milestone publication preserves incomplete work

An empty milestone description triggered an uncaught server error during publication.
Descriptions are now optional for stubs, both on creation and edit. The milestone
form uses the same explicit `useActionState` dispatch as references and mathematicians:
validation errors stay in the form without resetting text, dates, images or credits.
Successful submissions still redirect; authentication redirects are rethrown.
Duplicate submission is disabled while saving or uploading. Browser regression checks
exercise a failed save followed by retry with all field values preserved.

## 2026-09-11 - Unified internal link search

The editor searches concepts, problems and accessible Library entries together,
with an optional type filter. Reuse concept/problem suggestion logic; the global
problem search requests published, listed entries. Library suggestions require
admin access while `/library` remains admin-only, and exclude unpublished entries,
hidden references and merged records. Queries are bounded and parameterized;
each translated Library object appears once in the preferred content language.

Selecting a result defines its destination without overwriting the user's label.
Concepts retain wiki links; problems and Library entries use fixed internal paths.
Reopening a selected internal link preserves the target. Only the Concepts filter
allows missing-concept links, after a successful search; errors never count as
evidence that a page is missing. Cancel or Escape never submits the enclosing form.
Aborted searches cannot replace newer results. The results list shows at most five
rows, and changing the displayed text is behind a disclosure.

Guardrails: `npm run test:editor-links` and `npm run test:editor-links:browser`.
Set `MW_PGLITE_MODULE` to an isolated PGlite module path to execute the SQL test.
Browser tests use real CodeMirror in FR/EN, Chromium/WebKit, with mocked search
responses; cover all destinations, editing, keyboard, stale/error responses and
small screens. The green-help regression below remains covered separately.

## 2026-09-11 - Link menu help was clipped horizontally

The green help icons anchored fixed-width tooltips to their own position. In the
scrollable link menu, long help text extended beyond the right edge and caused
horizontal scrolling. Anchor these tooltips to the full field label and constrain
their border-box width to that label. Keep the menu's vertical scrolling and the
shared help behavior outside the link menu unchanged.

Guardrail: `node tests/link-help.browser.mjs` uses the actual help component,
FR/EN text and link menu CSS in Chromium and WebKit at 320, 390 and 1280 px, with
enlarged text. Both help texts must fit without horizontal scrolling on hover
and keyboard focus. This test fails against the former styles.

## 2026-09-08 - Older browsers need a UUID fallback

Production reported `crypto.randomUUID is not a function` in Chrome 79. The
global presence component crashed the page; citation editors and draft-save
receipts also called the unsupported method directly.

Use `browserUUID` for browser identifiers: native UUIDs when available, otherwise
UUID v4 from `crypto.getRandomValues`, never weak random draft tokens. Presence is
optional and stops if cryptography is entirely unavailable. Storage failures
retain a stable in-memory presence ID instead of breaking the page.

Guardrails: `tests/browser-compatibility.test.mjs`, the draft receipt tests, and
`tests/client-runtime.browser.mjs` exercise missing UUID support and blocked
storage. `tests/citation-validation.browser.mjs` disables native UUIDs while
checking FR/EN problem and concept drafts. Server-side `node:crypto` is unchanged.

## 2026-09-07 - Clicking a library editor opened the image picker

Biography and contributions were wrapped in a `<label>`. Its implicit control
was the editor's hidden file input, so the browser forwarded clicks in CodeMirror
to that input and opened the native file chooser. Reference descriptions and
historical stories had the same wrapper.

Use a neutral `.library-editor-field` container with an explicit `ariaLabel` on
the editor, preserving the heading style. Do not wrap a composite MarkdownEditor
in a label: it contains multiple controls. The image toolbar button remains active.

Guardrail: `tests/mathematician-related.browser.mjs` listens to real browser
`filechooser` events in FR/EN. Clicking and typing in biography/contributions must
open none; clicking the explicit image button must open exactly one. The test
failed on the former wrapper before the fix.

## 2026-09-07 - Mathematician links and translated drafts

Moving a related item to another category remounts its Markdown editors. Capture
their actual named form values before reclassification or reordering; React's
initial-value snapshot does not contain subsequent CodeMirror edits. Keep stable
item keys so optional in-text reference links survive manual ordering.

Mathematician introduction, biography and contribution draft keys include both
the person and content language. The pathname alone is shared by FR/EN and could
restore a French draft into a new English translation.

Guardrails: `node --experimental-strip-types tests/mathematician-related.browser.mjs`
exercises real FR/EN editors, reclassification, preserved notes, empty bibliography
drafts, search and isolation of translated local drafts. Related selections are
saved per translation; old unclassified links and notes are migrated intact.

## 2026-09-07 - Reference details without a title must not submit

Production reported three rejected submissions with "A reference needs a title or text."
The shared citation form allowed details without a title, although server validation
requires one. Native form validation now explains the missing title in FR/EN and keeps
the contributor on the form. Entirely empty references remain optional. Draft restoration
also accepts a whitespace-only title so an incomplete draft can still be corrected.

Guardrail: `node tests/citation-validation.browser.mjs` exercises the real problem and
concept forms in both languages: empty rows, details-only submissions, whitespace,
draft restoration, successful correction and removal. Keep server validation strict.

## 2026-09-06 - A conflict is not a successful draft submission

Symptom: submitting a concept proposal after another edit redirected to the conflict
page and deleted both the Markdown draft and its edit summary.

Cause: the editor treated a recent submit marker followed by a changed reset signal
as success. The conflict redirect also changes that signal through `updatedAt`.

Guardrails:

- Concept and problem body editors use `confirmDraftSave`; their reset signals no
  longer authorize deletion. Edit summaries use the same explicit receipt protocol.
- The existing post-save acknowledgement sends only validated draft keys and unique
  submission tokens, after a successful save/proposal. No receipt is emitted by
  conflict or validation-error paths. Cookies never contain the edited content.
- A matching receipt clears only the submitted local draft. Further typing replaces
  its token, so a late receipt cannot erase newer work or a newer draft in another tab.
- Old submit markers are discarded without deleting drafts. Conflicting drafts retain
  the existing restore/discard choice; latest server content remains the default.
- Other Markdown uses (chat, comments, hints) retain their existing reset behavior.

Validation: receipt unit tests and a browser regression using the actual CodeMirror
editor cover a conflict reload, summary restoration, success and edits after submit.

## 2026-09-01 - Image uploads must not create empty paragraphs

Symptom:

- Uploading an image in the middle of a line created a large visual gap before the following text even though the
  author had not inserted an empty line.

Root cause:

- The shared block insertion helper surrounded every inserted block with two line breaks. That paragraph spacing is
  useful for JSXGraph and fold blocks, but unnecessarily added an empty editor line around ordinary images.

Guardrail:

- Keep uploaded images on their own logical line with one line break on either side when adjacent text exists.
- Preserve paragraph spacing for JSXGraph and fold blocks, which rely on block-level Markdown separation.

## 2026-08-13 - JSXGraph source can be folded without changing Markdown

Expected behavior:

- A complete fenced `jsxgraph` block has a small fold control beside its opening line.
- Folding hides only the editor presentation of the block; the complete fenced source remains in the document and is
  still used for saving, undo/redo, copy/paste, search, and rendered output.
- Ordinary Markdown, LaTeX, headings, and non-JSXGraph code blocks do not receive this dedicated fold control.
- Incomplete JSXGraph fences remain fully visible and editable.

## 2026-08-13 - JSXGraph must recover after an unchanged Server Component refresh

Symptom:

- An interactive graph could occasionally remain on `Loading interactive graph...` after an unrelated action on the
  same page, notably marking a problem as solved.

Root cause:

- The action refreshed the Server Component tree without changing the rendered Markdown string.
- React could consequently restore a fresh JSXGraph placeholder while the client effect, keyed only by that unchanged
  string, had no reason to run again.

Guardrail:

- Observe the rendered Markdown subtree and initialize every new JSXGraph placeholder exactly once, including a
  placeholder reintroduced by a Server Component refresh.
- Dispose boards and pending mounts when their holder leaves the subtree. Resize callbacks must also stop touching a
  board after disposal.
- A stalled module load must leave the loading state after a finite delay and expose an error instead of spinning
  forever.

## 2026-08-12 - Heading markers must remain visible and editable

Symptom:

- A heading such as `##### Examples` was replaced by a preview widget when the cursor reached the end or left the line.
- Backspace at the end of the heading could then collide with the replacement widget instead of deleting the final
  character normally.
- Heading shortcuts appeared to add invisible Markdown because the inserted `#` markers immediately disappeared.

Guardrail:

- Keep heading source, including every leading `#`, visible at all times.
- Heading shortcuts may still apply heading typography, but must not replace the heading line with a widget or hide its
  `HeaderMark` nodes.
- A caret at either edge of a heading must retain ordinary character-by-character editing behavior.

## 2026-08-05 - Focus events must not dispatch during a CodeMirror update

Symptom:

- Editing a problem could occasionally throw `Calls to EditorView.update are not allowed while an update is in progress`.
- The recorded stack originated from a focus handler on the editor DOM while CodeMirror was synchronizing its view.

Root cause:

- Preview focus was updated synchronously by overlapping CodeMirror and host-level `focusin`/`focusout` handlers.
- A browser focus event can fire while CodeMirror is updating its DOM, making a nested `view.dispatch` illegal.

Guardrail:

- Coalesce preview-focus changes and dispatch them in a microtask after the current CodeMirror update completes.
- Keep only one editor-level focus handler; do not add a second host listener that dispatches the same effect.
- Text edits, selection commands, LaTeX normalization and preview restoration keep their existing transaction paths.

## 2026-08-04 - Missing concept links must lead to a contribution page

Expected behavior:

- A wiki link whose target does not exist remains red, but opens a helpful missing-concept state instead of the
  generic 404 page.
- Preserve the original wiki-link target in the URL so the contribution page and new-concept form can show the
  intended title rather than only a normalized slug.
- Existing concepts and aliases still resolve to their real concept pages.
- Signed-out readers can see the explanation and are sent through sign-in before creating the concept.

## 2026-08-04 - Image borders are optional per image

Expected behavior:

- Rendered Markdown images have no border by default.
- Each image preview exposes a `Border` checkbox that updates only that image.
- Resizing an image must preserve its border choice, and changing the border must preserve its width.
- Keep the setting in Math Woods image URL metadata and remove that metadata from the URL sent to the browser.
- Existing Markdown images and the older `#mw-width-N` syntax must remain valid and borderless by default.

## 2026-08-04 - Collapsible sections remain ordinary editor source

Syntax:

```md
:::fold Section title
Markdown, wiki links and LaTeX remain available here.
:::
```

Guardrail:

- The shared Fold toolbar inserts the source block and selects its placeholder title. If text is selected, preserve it
  as the body of the new section.
- Keep the complete block visible and editable in CodeMirror. Do not replace it with a widget or hide its body in the
  live editor; collapsing happens only in rendered Markdown through native `details` and `summary` elements.
- A fold marker inside a fenced code block stays literal. An unclosed fold also stays literal rather than swallowing the
  rest of the document.
- Fold bodies use the normal Markdown, wiki-link, image and KaTeX rendering pipeline. Inline-only Markdown rendering
  must not interpret fold blocks.
- Nested fold blocks are intentionally unsupported in this first version.

## 2026-08-02 - Exercise question markers must match the rendered page

Symptom:

- Ordered question markers such as `1)` appeared bold in the live editor but not on the rendered problem page.
- Compact sub-question markers such as `1)a)` were not recognized as question structure.

Guardrail:

- Keep the saved Markdown unchanged; recognize question markers for editor decoration and normalize only the temporary
  Markdown passed to the server renderer.
- Support both `1)a)` and `1) a)` without treating marker-like text inside inline or fenced code as a question.
- Do not implement this by changing CodeMirror list replacement behavior or by rewriting the active editor document.

## 2026-07-31 - Local drafts must not hide newer server edits

Symptom:

- A concept or problem changed by another contributor displayed the new text in its viewer, but opening the editor
  could silently restore an older local browser draft instead.

Root cause:

- Markdown drafts stored their own update time, but not the server value from which they were created.
- Draft restoration treated every value different from the current server content as recoverable, even when the server
  had changed after that draft was written.

Guardrail:

- Persist the initial server value with new local drafts and compare it when the editor is reopened.
- Edit pages should also provide the server update time so legacy drafts can be recognized as stale.
- When a local draft conflicts with newer server content, show the latest server version by default and preserve an
  explicit option to restore or discard the local draft. Never silently overwrite either version.

## 2026-07-27 - Heading shortcuts must not capture Shift-only symbols

Symptom:

- The default heading shortcuts used `Shift+1` through `Shift+6`.
- On common QWERTY layouts, those combinations type `!`, `@`, `#`, `$`, `%`, and `^`, so the editor intercepted
  essential symbols. In particular, `Shift+4` could not type the dollar delimiter needed for LaTeX.

Guardrail:

- Default heading shortcuts must use `Ctrl+1` through `Ctrl+6`, never a Shift-only combination.
- Keep application defaults, Prisma defaults, and existing saved default values aligned through a migration.
- Tests must verify that `Ctrl+number` selects the heading level and that `Shift+4` remains available for `$`.
- Users may still configure a different explicit shortcut in settings.

## 2026-07-27 - Multi-line display selections must remove the active preview before deletion

Symptom:

- Selecting everything inside a multi-line `$$...$$` range, while leaving both delimiters in place, then pressing
  Backspace could leave the old KaTeX preview squeezed into a one-character-wide column.
- The Markdown deletion itself was correct: the document became `$$$$`. The corruption was a stale editor layout,
  not saved text.

Root cause:

- An active display-math range intentionally showed raw source plus a secondary KaTeX widget anchored at the closing
  delimiter.
- That secondary widget remained mounted while the multi-line selection was deleted. CodeMirror could measure it
  against the collapsed post-deletion line before removing it.

Guardrail:

- While a non-empty selection crosses a line break inside a LaTeX range, keep only the raw highlighted source and do
  not mount the secondary active display preview.
- Keep the active preview for cursor-only edits and single-line selections.
- Preserve the existing one-state global preview suppression after transactions that remove line breaks.

## 2026-07-23 - Inline KaTeX should share the surrounding text scale

Symptom:

- Inline variables in rendered content appeared raised and oversized beside ordinary prose, especially lowercase
  symbols such as `$d$` after text set in Spectral.

Root cause:

- KaTeX's bundled stylesheet applies `font-size: 1.21em` to every `.katex` root. Compact editor and title contexts
  already overrode that enlargement, but full rendered Markdown did not, so its math was 21% larger than its prose.

Guardrail:

- Keep the global `.katex` root at `font-size: 1em` so inline and display formulas inherit the scale of their context.
- Do not compensate with a global `vertical-align` nudge; that can misalign fractions, subscripts, display math, and
  live editor widgets. Let KaTeX's own struts handle the baseline after the font sizes match.

## 2026-07-23 - Link targets must keep concepts and problems distinct

Expected behavior:

- The editor link menu defaults to concepts and can switch explicitly to existing problems.
- Concept links keep the `[[target|label]]` syntax used by concept backlinks, aliases, missing-page links, and
  translation routing.
- Problem links use an internal Markdown link, `[label](/problems/slug)`, so a concept and a problem may share a slug
  without resolving to the wrong content type.
- Concept links remain blue. Problem links use the site's orange-red accent in rendered Markdown and on their visible
  label in the live editor, while keeping ordinary Markdown-link editing behavior.
- Problem mode must resolve an existing suggestion before enabling insertion. It must not offer the concept-specific
  missing-page creation flow.

Guardrail:

- Do not make every wiki-link target infer its type from the slug. That would be ambiguous and would change existing
  concept-link semantics.
- Switching the menu type must not remount CodeMirror or alter the selected source range before the user confirms.

## 2026-07-20 - Rendered display math must not add a blank line after itself

Symptom:

- Markdown with three consecutive source lines (`text`, `$$...$$`, `text`) rendered a large empty vertical gap
  between the displayed equation and the following text, even though the source contained no blank line.

Root cause:

- With `breaks: true`, Marked emitted a `<br />` after the protected display-math token.
- KaTeX already renders `.katex-display` as a block, so that trailing break created an additional empty line and its
  default display margin made the gap more noticeable.

Guardrail:

- Remove only the generated `<br />` immediately following a display-math token before restoring its KaTeX HTML.
- Keep inline math and explicit Markdown paragraph breaks unchanged.
- Keep rendered `.prose-math .katex-display` margins compact; do not change CodeMirror display decorations for this
  viewer-only issue.

## 2026-07-20 - Backspace at a rendered wiki-link boundary must delete one bracket

Symptom:

- Pressing Backspace immediately after a rendered `[[target|label]]` preview did nothing, making the link appear
  undeletable from its right edge.

Root cause:

- The complete wiki-link source was hidden behind a CodeMirror replacement widget.
- Boundary-aware deletion existed for rendered LaTeX ranges, but not for rendered wiki-links.

Guardrail:

- Backspace immediately after a rendered wiki-link must delete only its final `]`.
- Delete immediately before a rendered wiki-link must delete only its first `[`. Selections and ordinary cursor
  positions must keep CodeMirror's native deletion behavior.
- Wiki-link-like text inside Markdown code spans or fences must not receive this special handling.

## 2026-07-19 - KaTeX should follow compact text sizing

Symptom:

- Markdown and live LaTeX could stay visually large inside compact UI, even when the surrounding text used a smaller
  font size.

Root cause:

- The shared rendered Markdown wrapper used an absolute `rem` size, so it ignored its container's local text scale.
- KaTeX's default `1.21em` size also enlarged live previews relative to CodeMirror's source text.

Guardrail:

- Keep rendered Markdown font sizing relative to its container (`em` or `inherit`) so its KaTeX scales with compact UI.
- Keep live KaTeX previews at the editor line's inherited font size. Do not restore KaTeX's default enlargement inside
  CodeMirror.

## 2026-07-19 - JSXGraph fences stay source-editable

Guardrail:

- The shared Graph toolbar inserts a fenced `jsxgraph` JSON block at the selection with clean surrounding line breaks.
- Keep JSXGraph fences as ordinary source in CodeMirror. Do not turn them into block decorations or normalize their
  internal lines; the interactive board is mounted only in rendered Markdown.
- LaTeX detection must continue to ignore fenced code, including JSXGraph expression strings.

## 2026-07-18 - Autosave responses must not remount an active editor

Symptom:

- While typing in an autosaved exploration block, the caret or selected text could lose focus at apparently random
  moments.

Root cause:

- The autosave server action could return the freshly saved Markdown as a new `initialValue` prop.
- `MarkdownEditor` recreates its CodeMirror instance when `initialValue` changes, so the network response destroyed the
  active selection. The variable request duration made the interruption look random.

Guardrail:

- Autosaved Markdown fields must keep their initialization value stable for the lifetime of the mounted field.
- Switching to another block should mount a new field normally; an autosave response for the current block must not
  replace its active CodeMirror instance.
- Do not solve this by changing LaTeX preview decorations or Markdown parsing.

## 2026-07-17 - Temporary LaTeX suppression should resume automatically

Symptom:

- After some edits near display math, every live LaTeX preview could remain visible as raw highlighted source until the
  user clicked elsewhere in the editor.

Root cause:

- The multi-line deletion guard correctly suppressed all replacement previews for the dangerous post-deletion state,
  but it relied on a later edit, selection, or focus transaction to rebuild them.

Guardrail:

- Keep the global one-state suppression when a transaction removes a newline; it protects CodeMirror from stale
  one-character-wide line measurements.
- Schedule a dedicated, non-history transaction after the guarded layout has had time to settle so previews return
  automatically. Do not make restoration depend on a user click or unrelated edit.
- Continue deriving live-preview decorations from a `StateField`; the scheduling plugin must only request restoration,
  not own or mutate decorations directly.

## 2026-07-17 - Inline dollar autoclose must not be parsed as a display range

Symptom:

- Pressing `$` once to open inline math could unexpectedly move surrounding text onto new lines.
- The issue only appeared when non-whitespace text followed the cursor and another `$$` delimiter existed later in the
  document, which made it difficult to reproduce consistently.

Root cause:

- Inline dollar autoclose temporarily inserts `$$` with the cursor between the two characters.
- Before the user typed the inline formula, the display parser could pair that temporary `$$` with a later display
  delimiter across multiple lines. The display-line normalizer then treated the false range as genuine and rewrote the
  document with line breaks.

Guardrail:

- Mark the transaction that creates a fresh inline autoclose pair and skip display-line normalization for that
  transaction only.
- Do not disable normalization for the second `$` that promotes the pair toward `$$$$`/`$$...$$`, selected-text inline
  wrapping, ordinary edits inside a completed display range, or display-math keyboard shortcuts.
- Keep the parser and normalizer behavior for genuine `$$...$$` ranges unchanged.

## 2026-07-17 - Standalone display previews should remain vertically compact

Symptom:

- Consecutive source lines containing standalone `$$...$$` ranges appeared separated by large blank vertical areas in
  the live editor, even though the Markdown contained no blank logical lines.

Root cause:

- Display previews intentionally remained inline CodeMirror replacement decorations to avoid earlier block-measurement
  failures, but their root `<span>` was changed to `display: block` in CSS.
- CodeMirror places inline widget buffers before and after non-editable replacement widgets. Turning only the widget
  into a CSS block split those buffers and the widget across anonymous line boxes; explicit widget margin and padding
  increased the resulting height further.

Guardrail:

- Keep the root element of a non-block CodeMirror display widget inline-level (`inline-block`). Do not simulate a block
  by setting that root to `display: block`.
- Center an inactive standalone display preview with a line decoration on its existing CodeMirror source line. Do not
  apply that centering to mixed-content lines or while the range is being edited as raw source.
- Do not reintroduce `block: true` CodeMirror decorations or a full-width inline widget. Keep vertical margin at zero
  and use only compact padding so consecutive display lines remain close without touching.
- Do not put `overflow-x: auto` on the shrink-to-fit display widget itself: some browsers expose a tiny native
  scrollbar under short formulas. Let the editor scroller handle genuinely oversized content.

## 2026-07-03 - Multi-line deletion near LaTeX should suppress all previews briefly

Symptom:

- Selecting multiple visual/logical lines near inline LaTeX such as `$P'$`, then deleting the selection, could recreate
  the one-character-per-line layout collapse below the edit.
- The issue was easier to trigger in longer editor content than in short isolated snippets.

Root cause:

- The existing newline-deletion guard only suppressed LaTeX replacement previews on the cursor's joined line.
- During a multi-line deletion, CodeMirror can still measure nearby lower LaTeX replacement widgets while the document
  height and line wrapping are being recomputed.

Guardrail:

- When a transaction removes a newline, temporarily render all LaTeX ranges as raw source/highlighted tokens instead of
  replacement previews, not only ranges on the cursor line.
- This suppression should last only for that post-deletion editor state; previews may return on the next ordinary
  edit/focus transaction.

## 2026-07-02 - MarkdownEditor must not be wrapped in a label

Symptom:

- Clicking anywhere inside the Markdown editor, or even moving over the editor area in some browser states, behaved as
  though the toolbar Image button had been clicked.
- This made concept/problem definitions impossible to edit because the browser kept activating the hidden file input.

Root cause:

- Several forms wrapped `<MarkdownEditor />` or `<LazyMarkdownEditor />` in a `<label>`.
- After image uploads were added, the editor contained a hidden `<input type="file">`; a label activates labelable
  controls inside it, so the whole editor area became a file-upload trigger.

Guardrail:

- Do not wrap `MarkdownEditor` or `LazyMarkdownEditor` in `<label>`. Use a neutral wrapper such as
  `<div className="grid gap-2">` plus a visual `<span className="text-sm font-medium">...</span>`.
- If the editor needs an accessible label in the future, pass an explicit prop and use `aria-labelledby`/`aria-label`
  on the editor host rather than an enclosing HTML label.

## 2026-06-30 - Markdown display math should render on its own centered line

Symptom:

- In rendered Markdown, text like `Before $$x^2$$ after` could keep the display equation inside the same paragraph
  flow even though double-dollar math is meant to read as a centered display equation.
- A previous fix only centered KaTeX display text with CSS; it did not force mixed-line `$$...$$` ranges onto their own
  rendered line.

Guardrail:

- Server-side Markdown rendering may split display math tokens onto standalone Markdown lines before `marked` parses the
  document.
- Do not apply that block splitting to `renderInlineMarkdown`, because problem titles and compact labels still need an
  inline-safe representation.
- Do not use this server-rendering rule as a reason to turn mixed-line `$$...$$` live-editor previews into CodeMirror
  block decorations; non-standalone display ranges in the editor must keep the shrink-to-fit inline-display fallback.

## 2026-06-30 - Mixed-line `$$...$$` should become standalone in the editor

Symptom:

- The rendered Markdown path split `Before $$x^2$$ after` correctly, but the live editor still only showed a fully
  centered block when the double-dollar range was already alone on its source line.

Guardrail:

- When a complete display math range is typed or pasted on a mixed line, normalize the Markdown source so the display
  range becomes its own line, for example `Before $$x^2$$ after` becomes `Before`, `$$x^2$$`, `after`.
- This lets the standalone display preview use the same source-line shape as rendered Markdown without adding blank
  lines or relying on CodeMirror `block: true` decorations.
- Do not make mixed-line display previews use a CodeMirror block decoration before the source has been normalized.

## 2026-06-30 - Avoid block decorations for display math in the editor

Symptom:

- Deleting near a rendered `$$...$$` block could make the next paragraph collapse into a one-character-wide column.
- A temporary attempt to force blank lines around display math avoided some adjacency cases but introduced a new bug:
  after typing `$$0=0$$`, moving to the next line, and typing a character, the character appeared on the third line.

Guardrail:

- The editor-side display math normalizer may put mixed-line `$$...$$` ranges on their own source line, but it must not
  add physical blank lines around display math.
- This normalization must happen in a CodeMirror transaction filter, before the editor renders/measures the dangerous
  intermediate state; doing it later from an update listener can leave stale one-character-wide measurements behind.
- Display math previews should be visually block-like through the widget's CSS, but they must not use CodeMirror
  `block: true` replacement decorations.

## 2026-06-28 - Display LaTeX preview must not use plugin-provided block decorations

Symptom:

- Opening `/problems/new` could throw `RangeError: Block decorations may not be specified via plugins`.
- A related CodeMirror measurement error, `No tile at position ...`, could appear immediately before or after it.

Root cause:

- Standalone `$$...$$` previews were rendered as block replacement decorations from a `ViewPlugin`.
- CodeMirror forbids block decorations from plugin decoration sources because they can affect vertical layout after the
  editor has already planned viewport geometry.

Guardrail:

- Live Markdown/LaTeX decorations must be provided by the direct `EditorView.decorations.from(...)` facet through a
  `StateField`, not by `ViewPlugin` decoration output.
- Inline preview widgets may remain inline replacements, but display math widgets that use `block: true` must stay in
  the direct decoration field.

## 2026-06-28 - Raw LaTeX source should remain readable while editing

Expected behavior:

- When a LaTeX range is being edited as raw source, commands such as `\operatorname` and `\longrightarrow` should be
  visually distinct from braces, numbers, operators, and identifiers.
- This highlighting is only an editor aid. It must not affect saved Markdown, server rendering, KaTeX output, or
  copy/paste behavior.

Guardrail:

- Syntax coloring should be implemented with CodeMirror marks over the active raw LaTeX range.
- Do not color hidden/replaced KaTeX preview widgets, and do not change the LaTeX parsing rules just to improve colors.

## 2026-06-28 - `$$...$$` should always preview as display math

Symptom:

- `$x$` rendered in the live editor, but `$$x$$` stayed as raw dollar text when it appeared on a line with other text,
  for example `2x + 1 $$2x+1$$`.
- A later inline fallback made `$$x$$` preview in the middle of a line, but as inline math rather than an Obsidian-like
  centered display equation.

Root cause:

- Display math ranges were skipped entirely unless the `$$...$$` range was alone on its visual line.
- The inline fallback avoided broken block layout, but it made double-dollar syntax behave differently depending on
  surrounding text.

Guardrail:

- Do not skip non-standalone `$$...$$` ranges.
- Double-dollar ranges should render as block/display KaTeX even when they appear after other text on the same line,
  matching Obsidian-style editing.
- Do not use CodeMirror `block: true` decorations for live display math previews; even standalone display replacements
  can destabilize line measurement when nearby text is edited.
- Non-standalone `$$...$$` ranges should use an inline replacement widget styled as a shrink-to-fit display preview.
  Using a CodeMirror block decoration or a 100%-wide inline widget in the middle of a line can collapse measurement and
  stack surrounding text one character per visual line.
- In development, mixed-line display previews should publish diagnostics to `window.__mathWoodsEditorDiagnostics`.
  Static diagnostics record why a range used the inline-display fallback; DOM diagnostics warn if the mounted widget
  drifts away from the expected shrink-to-fit CSS or becomes nearly as wide as its CodeMirror line.
- Display math widgets must still come from the direct `EditorView.decorations.from(...)` `StateField`, not from
  plugin-provided decorations.

## 2026-06-28 - Ordered list markers wrapped as `1` then `)`

Symptom:

- In the live editor, lines starting with ordered-list syntax such as `1)` or `3)` could render as `1` on one visual
  line and `)` on the next.
- This was especially visible near LaTeX blocks, because users often write problem parts after a displayed formula.
- The raw text was still correct, but the live preview looked corrupted while editing.

Root cause:

- CodeMirror's Markdown parser identifies `1)` and similar prefixes as list markers.
- Math Woods replaces Markdown list markers with `MarkdownListMarkWidget`.
- The widget CSS used `width: 1ch`, which is enough for a bullet but too narrow for ordered markers such as `1)`,
  `10)`, or `3.`.

Guardrail:

- `.cm-md-list-mark` must allow `width: max-content` and `white-space: nowrap`.
- Do not reintroduce a fixed `1ch` width for all list markers. If bullets need fixed visual sizing, split bullet and
  ordered-list styling into separate classes.

## 2026-06-28 - Arrow keys skipped rendered LaTeX ranges

Symptom:

- Pressing Left or Right beside a rendered `$...$`, `$$...$$`, `\(...\)`, or `\[...\]` preview jumped over the whole
  math range as if it were an atomic object.
- Pressing Up or Down from a neighboring line could also skip a rendered display math range instead of entering it.
- This made ordinary cursor navigation feel wrong, especially for display math blocks.

Root cause:

- Live LaTeX previews are CodeMirror replacement decorations while the cursor is outside the math range.
- CodeMirror's default arrow movement can move across a replacement decoration boundary without entering the hidden
  source text.

Guardrail:

- Left/Right at a rendered LaTeX boundary should move the cursor just inside the source range and set preview focus so
  the source becomes editable.
- Up/Down from an adjacent line to a line containing rendered LaTeX should also enter the source range when the target
  logical line contains math.
- Once the cursor is inside the source range, native character-by-character cursor movement should take over.
- Do not solve this by removing replacement widgets or by making LaTeX previews permanently editable text.
