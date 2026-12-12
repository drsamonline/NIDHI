# Changelog

Every release, what changed, and why. Versions are build numbers, not promises —
this is a personal vault, not a product with a support contract.

The format follows [Keep a Changelog](https://keepachangelog.com/). Dates are ISO.

## [0.41.0] — 2026-12-12

### Added
- **Read a document.** The vault had one door in — typing, plus a statement reader
  for one shape of file. This is the general door: choose a `.md`, `.txt`, `.html`,
  `.csv` or `.json` file (or paste the text) and its text becomes a record, with the
  same two-step rule the statement reader uses — preview what was understood, write
  only on the second press.
- `src/ingest.js`: the conversion. Markdown and plain text arrive unchanged, a saved
  page keeps its headings, lists, tables and links and loses its scripts, styles,
  navigation and forms, a CSV becomes a table with quoted commas intact, and JSON is
  validated rather than fenced blind. An unsafe link in an imported page stays text.
- A format it cannot read is **refused by name, with the reason** — a PDF needs a
  font engine (`feather` reads those), a `.docx` is a zip of XML and is not read here
  yet (ROADMAP R72), a spreadsheet has many sheets and no single reading order. Half
  a parser writes a record that looks complete and is not.

### Notes
- 45 new checks (`tests/test-ingest.js`, ids `I01`–`I10`), wired into `make check`;
  seven new rows in `CLAIMS.md`, each naming the check that proves it.
- The port of markdown-kit's HTML scanner arrived with its wrapper renamed to the
  name of the function it wrapped, so `fromHtml` called itself until V8 ran out of
  memory. Found by running it, not by reading it; the suite now covers the path.

## [0.40.0] — 2026-11-30

### Added
- **Every exported function in every module now has a doc comment** — 130 of them,
  across fourteen modules. Not a description of the signature: what it returns, what
  it refuses, and the one thing that is easy to get wrong (the credit-negative
  convention, why a repeat rule is computed from its anchor, why a sealed record is
  never rewritten).

### Notes
- `docs/API-BASELINE.json` is at zero undocumented, and the gate fails if it rises.

## [0.39.0] — 2026-11-30

### Added
- **`tools/api-check.js`** — reads each module's export block and checks that every
  exported function has a doc comment above it. It is a ratchet, not a wall: the
  count may only fall, so the gap can be closed a module at a time instead of a
  hundred sentences that say nothing.
- **`ledger.js` is documented** — every export has a comment saying what it returns
  and, where it matters, why: the credit-negative convention, why a liability is
  added rather than subtracted, why a repeat rule is computed from its anchor.

### Notes
- 114 of 244 exported functions are still undocumented, recorded in
  `docs/API-BASELINE.json`. The gate fails if that number goes up.

## [0.38.0] — 2026-11-30

### Added
- **`tools/shots.js`** — refreshes the landing page's screenshots from the running
  app at a fixed size, and `--check` verifies they are present. The set used to come
  from a script that lived in a shell history; it is committed now.

## [0.37.0] — 2026-11-30

### Added
- **A `Makefile`** — `make check` runs the suites, the build, the integrity checks and
  the claims gate; `make browser` runs the four browser suites; `make build` writes
  the single file; `make serve` serves the app.

### Fixed
- Eight roadmap items that were built in v0.17.0 were still listed as outstanding:
  VERSION, CHANGELOG, PRIVACY, SECURITY, CONTRIBUTING, PAGES.json, the CI browser job
  and the restore command. Their ticks were written against line text that had since
  changed, so the replaces matched nothing — the fifth release this has happened.

## [0.36.0] — 2026-11-30

### Changed
- **The search index is built when the browser is idle**, not when the vault opens
  and not on the first keystroke. Measured at 3,000 records: the first record is on
  screen at 494 ms and the index is ready at 824 ms, so the app is usable a third of
  a second before indexing finishes. Querying was never the cost — it is under a
  millisecond; the build is ~350 ms at 2,000 records and up.

### Notes
- This is not a Web Worker. A worker would need its own copy of the index code,
  which in a single self-contained file means inlining search-kit twice. Moving the
  cost off the critical path is the part that mattered.

## [0.35.0] — 2026-11-30

### Added
- **The sync host has a ceiling.** Every run now sits behind a front that refuses a
  message over 1 MB (413) and a burst of more than about twenty posts from one
  address (429, with a `Retry-After`). Reading the stream is not limited, because a
  client holds one open for the whole session.

### Notes
- It stops a runaway loop and a casual flood. It does not stop anyone determined,
  and on a LAN that distinction is stated rather than dressed up.

## [0.34.0] — 2026-11-30

### Added
- **Follow-ups.** A health record can carry what followed: remedy, potency, response
  and a note. They appear in the health view as their own list, and case-kit is
  handed them when the case is built — it has supported them from the start and the
  app ignored them.

## [0.33.0] — 2026-11-30

### Added
- **The currency is a setting.** Rupee, dollar, euro or pound, remembered across
  reloads. Grouping follows the symbol — lakh grouping for ₹, thousands for the
  others, because 1,20,000.00 is not how anyone writes $120,000.00.

### Fixed
- Two roadmap items (R32, R43) were built releases ago and never ticked: the ticks
  were written against line text that had since changed. The runner now fails when a
  commit names an item that is not ticked, and when a ticked item does not say which
  release did it.

## [0.32.0] — 2026-11-30

### Added
- **A model key can be wrapped with a passphrase.** Give one in the Model sheet and
  what is stored is useless without it; you are asked for it once per session, and
  closing the tab forgets it. Same crypto as sealed records — PBKDF2 and AES-256-GCM
  from crypto-kit, not a second implementation.

### Notes
- A passphrase under eight characters is refused rather than accepted and ignored.
- Leave the passphrase empty and the key is stored as typed; the sheet says so.
- It does not stop a script running while the vault is unlocked from reading the key
  from memory. It stops the key being read from storage at rest.

## [0.31.0] — 2026-11-30

### Added
- **Ask the vault.** A question returns the records that answer it, with the place
  that matched. Works with no model, no key and no network.
- With a model configured, the same records are given as numbered context and the
  answer must cite them. **An answer that cites nothing is not shown** — the matches
  are, which is the part that was true anyway.

### Fixed
- The roadmap had lost its model section: R69–R74 were written in v0.16.0, the patch
  that added them matched nothing, and fourteen releases cited ids that were not in
  the file. The section is restored, and the runner now fails on an id cited in
  README, CLAIMS or CHANGELOG that ROADMAP.md does not contain.

## [0.30.0] — 2026-11-30

### Added
- **Suggestion feedback.** Turning a suggestion down teaches the suggester: a tag
  refused for a note is not offered for that note again, and a folder or tag
  accepted weighs more next time. Three net rejections across the vault retires a
  tag until it earns its way back.

## [0.29.0] — 2026-11-30

### Fixed
- **Renaming a record broke every link that pointed at it.** A title is an address,
  so the rename now rewrites `[[old title]]` to the new one across the vault, keeps
  any label (`[[old|the log]]` becomes `[[new|the log]]`), matches without case, and
  leaves sealed records alone because their text is not available to rewrite. The
  toast says how many notes it touched.

## [0.28.0] — 2026-11-30

### Added
- **TLS for the sync host.** `--tls --cert --key` puts an HTTPS front in front of
  the same host, so the event stream is encrypted on the wire. `tools/tls-front.js`
  makes a self-signed certificate for this machine's address.
- The Sync panel and the host's own output now say which mode you are in, and what
  the PIN does and does not protect.

### Notes
- The certificate is self-signed: the browser warns once. It encrypts the stream; it
  does not prove who is hosting.

## [0.27.0] — 2026-11-30

### Added
- **A map of the links.** Records as dots, `[[links]]` as lines, coloured by folder,
  with the connected notes labelled and a dashed ring for the ones nothing points at
  and that point nowhere. Clicking a node opens it.

## [0.26.0] — 2026-11-30

### Added
- **Review history.** The scheduler now keeps the last fifty reviews per card, and
  the review view shows the last fortnight as a bar per day, with the cards that
  keep coming back listed underneath.
- **Leech handling.** A card failed eight times is set aside rather than served
  forever — visibly, with the reason, and with a way back that resets the failures
  instead of returning it due immediately.

## [0.25.0] — 2026-11-30

### Added
- **Decks.** The review queue can be narrowed to a tag, so one subject can be studied
  without the rest. A card with two tags is in two decks, which is right: it belongs
  to both. The chosen deck survives a reload, and the counts above the card follow it.

### Fixed
- The stats line read `undefined unseen` after a deck was chosen: a deck carried the
  counts the card needs except one.

## [0.24.0] — 2026-11-29

### Added
- **A clinician summary.** One printable page from the health timeline — dates,
  severities, entries and tags in order — as a self-contained HTML file that opens
  anywhere and prints to a single A4 sheet. Nothing leaves the device to make it.
- The page says what it is: a patient's own record, not a diagnosis, not medical
  advice, and not verified by anyone. Sealed records contribute their existence and
  not their text.

## [0.23.0] — 2026-11-29

### Added
- **A real chart** for the health trend, drawn by hand in SVG: a line with a dated
  axis, a labelled severity scale and a tooltip on every point. The x axis is real
  time, so three readings in a week and then nothing for a month looks like that
  rather than like steady progress.
- The longest silence between readings is stated under the chart when it is over
  three weeks, because a line drawn across a gap is the chart quietly inventing
  data.

## [0.22.0] — 2026-11-29

### Added
- **Recurring transactions.** Post with a repeat — weekly, monthly, quarterly or
  yearly — and it becomes a rule. The money view lists each rule with what is due
  and posts one transaction per missed period, then advances. Nothing is posted
  automatically: a vault that writes to itself while you are not looking is a
  different kind of app.
- The 31st stays the 31st. A rent due on 31 January falls on 28 February and returns
  to 31 March, because each instance is computed from the rule's anchor rather than
  from the previous date.

## [0.21.0] — 2026-11-29

### Added
- **Bank statement import.** Paste a CSV; the app shows what it understood before it
  writes anything. Handles date/description/amount, separate debit and credit
  columns, `Dr`/`Cr`, parentheses for negatives, lakh grouping and quoted commas.
  Rows it cannot read are counted and named, never guessed at.
- **Duplicates are skipped.** Importing the same statement twice adds nothing: the
  fingerprint is date, amount, direction and the description with case and spacing
  flattened. A deleted record does not block a re-import.
- **A direction override**, because a file with no negative amounts gives no signal
  and a salary would otherwise be read as spending.

## [0.20.0] — 2026-11-28

### Added
- **Budgets.** A monthly limit on a tag — `#groceries`, `#fuel` — with what is spent,
  what is left, and a bar that turns red when it goes past. Budgeted by tag rather
  than by account because there is one expense account and many things you spend on.

### Fixed
- A new toast kept the previous action's **Undo** attached, so "Budget saved" offered
  an undo that would have reversed the transaction posted before it.

## [0.19.0] — 2026-11-28

### Added
- **Version vectors.** Each record carries a counter per device, bumped on every
  local write. Two copies conflict only when neither one's vector dominates the
  other's — so an ordinary edit on the other device is applied, and only a genuine
  branch is held for review. Records written before this fall back to timestamps.

### Changed
- A live conflict now opens the review and leaves the local copy untouched, instead
  of merging newest-wins in the background.

## [0.18.0] — 2026-11-28

### Added
- **Pairing line.** `Sync.pairCode()` encodes address, room and PIN in one string;
  the panel accepts it in the address field and fills the rest. The host prints it.
- **Peer discovery.** A Find button over `lan-kit`'s scan, with a result list that
  fills the address, and a refusal to scan loopback that says why.
- **Device provenance.** A record remembers which device last wrote it, and a
  conflict can name it.

### Fixed
- **Fields were dropped on every import and every sync.** `reconcile()` and
  `importJSON()` rebuilt incoming records through `newRecord()`, which knows only
  the core fields — so attachments, transactions, card schedules, health severities
  and provenance were discarded whenever a record arrived from a file or another
  device. Unknown fields are carried through now, with a regression test (M22).

## [0.17.0] — 2026-11-28

### Added
- **Attachments.** Attach files to a record. Metadata travels with the record; the
  bytes live in a separate IndexedDB database beside it, so exports and sync
  payloads stay small. Ten files per record, 8 MB each, 24 MB total, all refused
  before anything is written. Attachments ride along in the Markdown zip.

### Fixed
- web-kit's storage helper opens the database at version 1 and creates only the
  store it is asked for, so a second object store in the same database can never
  exist. Attachments open their own database instead.
- A `File` handle from an `<input>` is invalidated when the input is cleared, and
  `arrayBuffer()` on one never settles — the file silently never landed. The input
  is now cleared only after the bytes are read.

## [0.16.0] — 2026-11-28

### Added
- **An optional model**, off by default: Ollama on localhost, your own
  OpenAI-compatible key, or the fleet's `lm-kit` demo checkpoint running in the tab
  with no key and no network. When a drafting provider is on, the editor gains a
  *Draft from text* button whose answer is validated against the editor's rules.
- `lm-kit` vendored: 44 KB of WebAssembly, a 1.1 MB checkpoint, a mini-WASI shim.

### Fixed
- Choosing *Off* hid the Save button, because Save lived inside the provider
  fields — the model could be turned on and never off.

## [0.15.0] — 2026-11-28

### Added
- **Edit a posted transaction**, with the transaction list the money view never
  had. An edit is revalidated, so one that would unbalance the books is refused.
- **Closing balances** per month, and the last one equals net worth by construction.

### Fixed
- Net worth subtracted a liability's balance although balances are credit-negative,
  counting a debt twice and treating a card in credit as debt.

## [0.14.0] — 2026-11-28

### Added
- The filing suggester reads **Hindi and Gujarati**: words are found with
  `[\p{L}\p{M}\p{N}']+` and ml-kit is handed a surrogate, so its tf-idf and cosine
  run unchanged. `\p{M}` matters — without it every Devanagari word is cut at its
  first matra.

## [0.13.0] — 2026-11-28

### Added
- The list renders **one page of 60** and appends on request.
- A **storage quota** warning at 80%, with the remedy named.
- The health timeline renders 40 entries with a control for the rest.

### Changed
- The search index is built on the first query rather than on every save.

## [0.12.0] — 2026-11-28

### Added
- **Rename a tag** across the vault, folding into an existing tag.
- **Markdown preview** in the editor, escaping everything before adding anything.
- Word and character count, and a saved/unsaved marker.
- **Search highlighting**, from data the model returns rather than a regex over HTML.

## [0.11.0] — 2026-11-28

### Added
- **First-run guidance**: three ordinary records that link to each other.
- **Installable**: a manifest with icons drawn in code, and a service worker that is
  network-first with a cache fallback, same-origin only.

## [0.10.0] — 2026-11-28

### Added
- **Import preview**: the counts before the write, and nothing written until confirmed.
- **Export formats**: JSON as the backup, a Markdown bundle as a zip written by hand,
  and CSV through web-kit's escaping and formula guard.

## [0.9.0] — 2026-11-28

### Added
- A **help sheet** on `?`, a focus trap, a skip link, and focus returning to the
  record the editor came from.
- **Keyboard**: 1–5 switch views with `aria-current`, `N` opens a record.

## [0.8.0] — 2026-11-28

### Added
- **Tag row** ranked by count, combining with folder and search.
- **Bulk operations**: select, move, tag, delete.
- **Undo** for a move, a tag and a delete — not for a purge, which cannot be reversed.

### Fixed
- The toast's Undo button could never be clicked: the toast is `pointer-events:none`.
- Toggling a checkbox re-rendered the list and destroyed the node just clicked.

## [0.7.0] — 2026-11-28

### Added
- Dates in the reader's locale, counted in calendar days.
- Pending conflicts and the sync log survive a reload.

## [0.6.0] — 2026-11-28

### Added
- **188 strings in English, Hindi and Gujarati**, and `tests/test-i18n.js` to stop a
  literal creeping back into a display sink.

## [0.5.0] — 2026-11-28

### Added
- **Undelete**: deletion keeps the text, `purge()` is the real erase.
- **Draft autosave** and a draft offered back after a reload.
- Continuous integration, and a claims gate that checks the check exists.

## [0.4.0] — 2026-11-28

### Added
- **Sync** between two devices over the local network, with an optional host that
  stores nothing. Merge on arrival, field by field.

### Fixed
- The `/` shortcut stole focus from any field, turning a host address into `http:`.

## [0.3.0] — 2026-11-28

### Added
- **Review**, **Health** and **Money** views over the same records.

## [0.2.0] — 2026-11-28

### Added
- **Filing suggestions** from the vault's own records, via ml-kit.
- **Conflict-aware import**: a review panel naming the fields that differ.

## [0.1.0] — 2026-11-28

### Added
- The record model, the editor, ranked search, backlinks, sealing, export and
  import; integrity and snapshot tools; `CLAIMS.md` and the generated report.

[0.17.0]: https://github.com/drsamonline/NIDHI/compare/v0.16.0...v0.17.0
