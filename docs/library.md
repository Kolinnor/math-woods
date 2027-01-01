# Math Woods Library

## Library access

Visitors and signed-in readers can browse published entries, quotes and the Euclid map from the main navigation. Only searchable references appear in the public catalogue. Library URLs remain excluded from the sitemap and pages are marked noindex.

Contributions, drafts, presentation history, editor search APIs and catalogue exports still require a trusted member (MODERATOR), ADMIN or OWNER account. Each restricted page and server action checks access independently.

The Images tab and `/library/images` require the OWNER role. This restriction
covers the image catalogue and its search and pagination. It does not change
the visibility of illustrations on individual entries or source selection in
the Markdown editor.

Existing entry visibility and editing rules still apply. Era management and homepage curation remain restricted to ADMIN and OWNER. Public citations in problems and concepts, their per-page exports, and verified-member reference suggestions through the contribution interface remain available.

The Library replaces the separate mathematician and known problem-source interfaces. The four public sections under `/library` cover

- historical milestones
- mathematicians
- quotes
- references, including books, papers, lecture notes, videos, channels, websites, competitions, and databases.

The production baseline before this work is commit `2cdb58a`. It is considered the known working version. The Library migration is additive: legacy source columns and tables remain in the database during the transition.

## Localization

Canonical identity is stored once. Localized editorial text is stored in translation tables keyed by the entry and language. The reader first receives the requested language, then English, then French, then any available translation.

Reference metadata such as DOI, ISBN, authors, publication year, and canonical title is shared. Only the displayed title and descriptive text are translated.

## Publication workflow

Trusted members may create a draft and submit it for review. Drafts stay in their creator's workspace. Submitted entries enter the trusted-contributor review queue. A trusted contributor may publish another member's submission or request changes with a written note. Admins and the owner may self-review when necessary. Admins may archive entries, and archived entries remain discoverable from the contribution workspace so they can be restored.

Published entries stay public while trusted contributors edit them. Ordinary members cannot directly alter a published record.

Concurrent edits use the entry's `updatedAt` timestamp. A stale form is rejected instead of silently overwriting a more recent edit. Saving a draft after requested changes retains the review note; resubmitting clears it and notifies reviewers again.

## Discovery and languages

The Library homepage has a cross-catalogue search. Individual catalogues have their own filters and bounded pagination, so their first render does not grow with the whole database. The curated homepage queries full selection lists only for admins editing that selection.

Readers receive the requested translation when it exists. A fallback translation is marked with its language code, including on Library links embedded in problem and concept pages. Editors choose the English or French translation explicitly; opening a missing translation starts with empty localized fields and cannot copy fallback text into the wrong language by accident.

## Mathematician names

The form exposes one **Name** in the selected content language. **Other names**
is optional and collapsed, with one real alias, pseudonym or transliteration per
line (20 names maximum, 160 characters each). Aliases are shared across languages;
case, accents and typographic apostrophe variants need not be entered separately.
Cards, page titles and selection lists use the requested language, then the usual
translation fallback. Other names are collapsed on the detail page.

Search matches aliases and translated names. Nonblocking suggestions show similar
entries with dates and portraits; homonyms remain valid and are never merged
automatically. The suggestion API requires a trusted-member account and
retains entry visibility rules. The server ranks a compact index for this small
catalogue; biographies are not loaded and the client receives at most five suggestions.

Migration `20260906190000_mathematician_aliases` adds an empty array without changing
existing names, translations or slugs. The legacy name remains a fallback and search
term; editing the new single field only updates the selected translation. Historical
differences between names are not automatically classified as aliases. Missing alias
fields from older forms preserve the stored aliases. Errors preserve form inputs;
concurrent changes retain the existing `updatedAt` protection.

Validation: `npm run test:mathematician-names` covers search, aliases, localized edits,
legacy forms and stale writes. Apply the migration before running the updated app.

## References

See the [editorial and technical decisions on references](references/README.md) (French)
for examples of works, editions, video citations and the distinction between an external
source and a Math Woods summary.

Problem references default to free text with an optional URL. Choosing a catalogue
record is optional. Both kinds share stable citation keys, passages, notes and an
optional per-problem spoiler flag. They participate in local drafts, proposals,
revision history, conflict detection and rollback. Missing citations in a legacy
snapshot mean unknown rather than an empty list. Catalogue metadata propagates
between translations while localized text and divergent passages remain intact.
See [problem citation maintenance and tests](problem-references.md).

A reference is globally unique. Deduplication prefers DOI, then ISBN, then URL, then normalized title, author, and year. A problem or concept links to the reference and stores only contextual information:

- role (`SOURCE`, `FURTHER_READING`, `PROOF`, or `ATTRIBUTION`);
- optional resource title and direct URL, page, chapter, timestamp, or other locator;
- a short note;
- the primary-source marker for problems.

Reference exports are available as BibTeX and JSON. Custom sources such as a mathematical channel use the same catalogue and may have a pictogram; they do not need to pretend to be a book or article.

## Works, editions and bibliography

The bibliographic form starts with title, type, authors, year and optional link.
Typing an author name suggests mathematician records. The name remains plain text
unless the contributor chooses a match. The four collapsed sections cover edition
details, images and credits, alternative titles and advanced bibliographic fields.
Problem citation details also remain closed after selecting a catalogue reference.

An optional `workId` links a book edition to a general book record. Only published,
searchable, unmerged general books can be selected as new parents. Existing archived
parents are preserved. Transactional validation prevents self-links, nested editions
and concurrent cycles. No existing records are automatically relinked by migration
`20260905210000_reference_editions`; all new fields are nullable.

Cite an internal book of Euclid's Elements by its exact passage, for example
“Book II, proposition 4”. A reader can also follow an optional link to the
Book II summary. Separate records are appropriate for identifiable editions,
translations or physically published volumes. Optional fields cover edition,
published volume, translators, editors, journal, issue and article/chapter pages.
Search groups public editions under their work, including matches on edition ISBN or
translator. Editions remain searchable independently if their parent becomes unavailable.

Books can share a series through the optional `collectionTitle`. The detail page
lists up to twelve other published records with that exact series title. The series
link opens a catalogue search. A separately authored chapter uses an ARTICLE record
with its own authors and an optional `containerId` pointing to a general BOOK.
A published, searchable parent supplies the book title in the chapter's BibTeX
entry (`@incollection`). Series, editions and contributions are independent of
summary pages.

### Independent presentation pages

Choose **Add a section** in the contents to write an independent summary with a free
title. For the Elements, use one record and add Book II from that record. Its URL
ends with `?lang=en&part=book-2`. Renaming it or adding a French translation
preserves the key. Unnumbered pages receive a stable generated key. Each language
has its own history and revision number. The library's JSON export includes those
pages and their translations. The catalogue search includes summary titles only
where presentation searches are already enabled.

Migration `20261214220000_reference_pages_and_passages` leaves all previous
presentations, citations, revision authors and timestamps in place. The existing
record history uses `pageId = null`. A Markdown heading such as `## Livre I`
continues to work with its previous URL. There is no bulk splitting or renaming.
When the entire presentation describes Book I, it can remain there unchanged.

To move an existing numbered section, open it and choose **Create a page from
this section**. Confirm the move in the editor. A single transaction checks the
source version, saves the complete previous presentation in the record history,
removes that section only and creates the first page revision. Duplicate headings
or concurrent changes abort the transfer. Each translation can be moved separately.
Trusted members can open the original history from the page. A citation alone creates
no page. Readers can follow summary links on visible citations to published catalogue pages.

### Bibliographic exports

Supplied BibTeX is parsed with `@retorquere/bibtex-parser`, limited to one entry per
record and retained verbatim as the import source. “Import into fields” presents
individual changes; populated fields are unchecked until explicitly selected.
Structured fields determine display and export, including the current citation key.
The original key fills a blank citation key. Syntax errors block saving with an inline message and preserve input;
missing bibliographic metadata produces warnings and does not block a simple reference.
Export generates `book`, `article` or `misc` entries from the
structured fields, escapes plain text and protects title capitalization. Translators
are included in `translator` for BibLaTeX and `note` for classic BibTeX styles.
Exports omit merged/unsearchable records and reject invalid entries, duplicate keys,
missing cross-reference targets and cycles instead of silently
producing a broken file. Missing fields are reported in `.bib` comments. JSON includes
edition metadata and the parent work slug. Work hierarchy is not automatically mapped
to BibTeX `crossref`: an edition is exported with its own bibliographic data.

Additional imported fields survive export. Original TeX spelling is reused when it
still represents the current structured value; changed or cleared fields supersede
the source. String macros are expanded so separately imported records cannot collide.
The trusted-member JSON export includes generated `bibtex` and separate `originalBibtex`.

Migration `20260905230000_concept_citations` marks existing records for a one-time
upgrade. `npm run bibliography:check` previews it; `npm run bibliography:upgrade`
fills missing structured metadata from valid original BibTeX without replacing
populated values. Later intentional blanks stay blank. Malformed originals are
reported by ID for manual review. The deployment script runs both commands after
migrations; the original BibTeX remains stored.

Problem and concept pages expose public, per-page exports in a closed “Export
references” section: `…/export?format=bibtex` and `…/export?format=json`. Only the
page’s citations and required published BibTeX dependencies are exported. JSON v1
separates bibliographic metadata from each page’s text, URL, locator, note and role.
Free citations use `@misc` with a note, without invented titles, authors or years.
Hidden problem citations are filtered using the same access rules as reading the
page; exports are never publicly cached. Unavailable catalogue records fall back to
the saved free citation. The full Library export requires a trusted-member account and includes only published,
searchable, unmerged references; unpublished parent works are not exposed.

Validation: `npm run test:bibliography`; the database case uses only the isolated
`CITATION_TEST_DATABASE_URL` on local port 55436.

## Migration

Migration `20260902170000_add_library`:

1. creates the Library tables without deleting legacy data;
2. publishes and translates existing mathematician records;
3. converts known problem sources and their pictograms into references;
4. converts remaining free-form problem origins into references;
5. converts concept bibliography rows into references;
6. links the migrated records back to their problems and concepts.

The old URLs permanently redirect to their Library equivalents. The old database fields can be removed only in a later migration, after the migrated production data has been inspected.

## Reference editing

Use **Write an overview** or **Edit overview** to edit the text directly. **Edit**
in the contents opens the selected section. An embedded section stays in its
original document until a contributor explicitly requests a transfer. Its edits
are recorded in that document’s history. Overview saves compare the source
translation timestamp under the same record lock as transfers and page edits.

**Edit bibliographic record** in the sidebar opens the catalogue form. This form
omits the overview entirely. Older forms that explicitly send the text still
work, including an intentional deletion submitted as an empty string.
Admins and the owner can also correct
pending references, which appear in their management catalogue. This permission
does not change the mathematician or history workflows, nor open the Library to
other accounts. Other people's private drafts remain private.

Editing a pending, published or archived reference offers **Save changes** and
**Cancel**. Saving preserves its status and review metadata, including for legacy
forms that still submit the draft/review intents. Publication and restoration remain
separate actions. `updatedAt` protects corrections against concurrent edits and
reviews. The form explains that catalogue changes affect citations throughout the
site; passages and notes belong to the individual citation.

Validation: `tests/reference-editing.test.mjs` exercises permissions, the actual
update action, status preservation and stale-write rejection with mocked DB/auth.

## Catalogue title validation

Catalogue titles are checked on proposal, creation, editing and publication.
Complete BibTeX entries, isolated fields such as `author = {...}` and punctuation
fragments such as `}` must be corrected before a record can be saved or published.
Publication checks every translated title and refuses a concurrent edit. These
checks do not validate the factual existence of a resource and do not restrict
free citations on problems or concepts. Validation errors preserve proposal inputs.

## Deliberately deferred


- Full revision history for Library entries. Stale-write protection and reviewer attribution exist now, but a later migration should preserve every published revision before the legacy fields are removed.
- Edit proposals against already-published Library entries from ordinary members. For the first release, published records are edited by trusted contributors while verified members can suggest references.
- Automatic network lookup from DOI or ISBN; pasted BibTeX already supports reviewed import.
