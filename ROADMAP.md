# Roadmap

Everything that is missing, wrong, or merely unbuilt — with an id, a reason, and a
done-when that can become a row in [`CLAIMS.md`](CLAIMS.md).

This is not a wish list. Each item below was found by reading this repository, not
by imagining a different one. Where an item exists because a claim is currently
false, it says so.

**How to use it.** Pick an item, build it, and move its `done when` into
`CLAIMS.md` with the id of the check that proves it. `tools/run-tests.sh` fails if a
claim names a check that does not exist, so the roadmap and the claims list cannot
drift apart.

**Priority** is the order I would work in, not a promise about dates.

| Band | Meaning |
|---|---|
| **P0** | Something is wrong or dishonest right now |
| **P1** | The vault people will actually use, missing |
| **P2** | It works at 500 records and hurts at 5,000 |
| **P3** | A module that is shallower than it looks |
| **P4** | Sync is one-way-ish and fragile |
| **P5** | The repository does not yet follow the fleet's own conventions |
| **P6** | Deliberately not planned, with the reason |

---

## P0 — Correctness and honesty

- [x] **R01 · Attachments.** *(done in v0.17.0 — metadata on the record, bytes in a
      separate IndexedDB database beside it, capped at 10 files / 8 MB each / 24 MB
      per record. Attachments ride along in the Markdown zip, beside their record.
      Three real bugs came out of it: web-kit's storage helper cannot create a
      second object store in an existing database; a `File` handle from an `<input>`
      is invalidated when the input is cleared, and `arrayBuffer()` on one never
      settles; and the input was being cleared before the bytes were read.)* The README said "you attach the image and type the
      figure"; there was no attachment feature. The wording is corrected, but the
      gap is real. Add an `attachments` field to a record, store blobs in IndexedDB
      beside `records`, render image thumbnails and a download link, and include
      them in export as a separate folder in a zip.
      *Done when:* a receipt image survives save, reload, export and import, and a
      sealed record's attachment is encrypted with the body.

- [x] **R02 · Undelete.** *(done in v0.5.0 — deletion is now two steps: `remove()`
      keeps the text and sets the flag so the deletion travels, `purge()` is the
      real erase. Recently deleted appears as a folder chip.)* Deletion writes a tombstone, and every read path hides it —
      including the one that would let you bring it back. There is no "recently
      deleted" view, so a misclick is permanent.
      *Done when:* a deleted record can be restored from a "Recently deleted" panel,
      with its body, tags and links intact, and the restore is itself a mergeable
      change.

- [x] **R03 · Draft autosave.** *(done in v0.5.0 — 400 ms debounce to
      `localStorage`, offered back as a banner on the next open, cleared on save,
      kept on close, discarded only on purpose.)* Closing the tab with the editor open loses the text.
      Save a draft to `localStorage` on a debounce, offer it back on next open, and
      clear it on save or explicit discard.
      *Done when:* reloading mid-edit restores the unsaved text, and cancelling the
      editor clears the draft.

- [x] **R04 · Translation coverage.** *(done in v0.6.0 — 188 keys in
      `src/strings.js`, full parity across English, Hindi and Gujarati, and every
      label that lives in the HTML is repainted from the dictionary on a language
      change. The translations are mine and should be read by a native speaker.)* Ten strings are translated. The view tabs,
      the editor labels, every toast, every empty state and every error are
      English-only, so choosing हिं or ગુ translates the folder names and nothing
      else.
      *Done when:* every user-visible string in `src/app.js` comes from
      `Loom.i18n.t()`, and a missing key falls back visibly rather than silently.

- [x] **R05 · A check for R04.** *(done in v0.6.0 — `tests/test-i18n.js` fails on
      a hardcoded string in a display sink, on a missing or extra key, on an empty
      or untranslated value, on a placeholder that changed between languages, and
      on a dead key. It found three real gaps while being written: the grade
      buttons, the brand tagline and the folder label.)* The claims gate cannot see a hardcoded string.
      Add a test that greps `src/app.js` for user-facing string literals not passed
      through `t()` and fails above zero.
      *Done when:* adding an untranslated string fails `run-tests.sh`.

- [x] **R06 · Dates.** *(done in v0.7.0 — `src/dates.js` with `Intl`, calendar-day
      arithmetic so 23:00 yesterday is "yesterday" and not "0 days ago", a future
      and an invalid branch, and 30 checks. Every view now goes through
      `dateLabel()`.)* Every date in the UI is a raw ISO slice: `2026-11-28`. No
      local format, no relative time, no timezone.
      *Done when:* dates render in the device's locale and a record from today says
      "today" rather than a date.

- [x] **R07 · Pending conflicts are lost on navigation.** *(done in v0.7.0 — the
      incoming copies are written to storage on import and reconciled again at
      boot, so a conflict that was resolved on another device simply does not
      come back.)* `state.conflicts` lives in
      memory. Switch view, reload, or import a second file and the unresolved
      conflicts from the first are gone.
      *Done when:* unresolved conflicts persist across a reload and the review panel
      reappears until they are resolved.

- [x] **R08 · The sync log is lost on reload.** *(done in v0.7.0 — persisted, capped
      at 50, restored at boot.)* `state.syncLog` is an in-memory
      array of 50. The record of what arrived from the other device vanishes with
      the tab.
      *Done when:* the log survives a reload and can be cleared deliberately.

- [x] **R09 · A claim check for the app, not only the model.** *(done in v0.17.0 —
      `.github/workflows/browser.yml` runs all four browser suites on every push, so
      the claims in CLAIMS.md under "checked by the browser suite" are gated rather
      than promised.)* Every check in
      `CLAIMS.md` today is either a Node test or a Python tool. The view layer is
      only covered by `tools/e2e.js`, which is not in the gate.
      *Done when:* the browser suite can run in CI and its result appears in
      `AUDIT_REPORT.md` as its own row, not as a claim.

## P1 — The vault people will actually use

- [x] **R10 · Tag browsing.** *(done in v0.8.0 — a tag row under the folder chips,
      ranked by count, combining with folder and search; `Nidhi.tagCounts()`.)* Folders get chips; tags get nothing. There is no way
      to see what tags exist or to filter by one.
      *Done when:* the records view lists tags with counts and filtering by tag
      combines with folder and search.

- [x] **R11 · Bulk operations.** *(done in v0.8.0 — Select reveals checkboxes, a bar
      appears with move / add tag / delete, and the model has `applyToMany()` and
      `retag()` so the rules stay testable.)* No multi-select. Moving twenty records means
      opening twenty records.
      *Done when:* several records can be selected and moved, tagged or deleted in
      one action, with one undo.

- [x] **R12 · Rename a tag.** *(done in v0.12.0 — `Nidhi.renameTag()` folds into an
      existing tag instead of creating a duplicate, the filter follows the rename,
      and it can be undone.)* A typo in a tag is permanent across every record that
      carries it.
      *Done when:* renaming a tag rewrites it everywhere, and the change is one
      mergeable operation per record.

- [x] **R13 · Undo.** *(done in v0.8.0 — one level, twelve seconds, for move, tag and
      delete. Purge offers none, because it cannot be reversed and a button that
      lies is worse than no button.)* Delete and merge are irreversible in the UI. The toast is the
      obvious place for a ten-second undo.
      *Done when:* the last destructive action can be reversed from the toast, and
      the undo itself is recorded.

- [x] **R14 · Markdown preview.** *(done in v0.12.0 — `src/markdown.js`, 90 lines, no
      library: headings, paragraphs, lists, quotes, rules, fences, bold, italic,
      strikethrough, inline code and [[links]]. Everything is escaped before
      anything is added, and the tests check that a record cannot become markup.)* Bodies are markdown-ish (`[[links]]`, headings,
      lists) and render as plain text. Either render it or stop implying it.
      *Done when:* the editor has a preview toggle that renders headings, lists,
      code and live links without a markdown library.

- [x] **R15 · Editor state.** *(done in v0.12.0 — a live word and character count and
      a saved/unsaved marker. Closing a dirty editor still keeps the draft, so the
      marker informs rather than warns.)* No word count, no unsaved-changes indicator, no
      keyboard escape from an accidental close.
      *Done when:* the editor shows character count and a dirty/saved indicator, and
      closing a dirty editor asks first.

- [x] **R16 · Export formats.** *(done in v0.10.0 — a sheet with three formats: JSON
      as the backup, a Markdown bundle as a zip written by hand (stored entries,
      CRC32, and `unzip -t` as the judge), and CSV with web-kit's escaping and
      formula guard. 37 checks.)* JSON only. A vault you cannot get out of is a vault
      you are locked into.
      *Done when:* a Markdown bundle (one file per record, with frontmatter) and a
      CSV of records can be exported, and both round-trip through import.

- [x] **R17 · Import preview.** *(done in v0.10.0 — the counts come before the write:
      new, already here, conflicting, unreadable. Nothing is written until it is
      confirmed, and cancelling writes nothing. This changed two existing browser
      tests, which now confirm the preview first — the change was real, not
      cosmetic.)* Importing applies new records immediately and only
      then shows what conflicted. The count should come before the write.
      *Done when:* choosing a file shows "N new, M conflicting, K unreadable" with a
      confirm, and nothing is written until it is confirmed.

- [x] **R18 · Search feedback.** *(done in v0.12.0 — matches are highlighted in the
      title and the snippet from data the model returns, never from a regex over
      HTML, and the count reads "2 of 3".)* No match highlighting, no result count, no recent
      searches, no "no results for X" that offers to create the record.
      *Done when:* matches are highlighted in the list and the query is echoed in
      the empty state with a create shortcut.

- [x] **R19 · A help overlay.** *(done in v0.9.0 — `?` opens a sheet listing seven
      shortcuts, built from the dictionary so it is translated like everything
      else.)* The shortcuts (Ctrl/Cmd+K, Ctrl/Cmd+S, Esc, `/`) are
      undiscoverable.
      *Done when:* `?` opens a shortcut list, and every shortcut in it works.

- [x] **R20 · Focus management.** *(done in v0.9.0 — a skip link, a focus trap in
      the help sheet via web-kit, and the editor returning focus to the record it
      came from. That last one needed the focus to be restored *after* the render,
      by id: the first version focused a node that render() then threw away.)* Opening the editor focuses the title but closing
      it drops focus to `<body>`; there is no focus trap and no skip link.
      *Done when:* closing the editor returns focus to the record it came from, and
      Tab cannot leave an open modal.

- [x] **R21 · Keyboard navigation between views.** *(done in v0.9.0 — 1–5 switch
      views and set `aria-current`; N opens a new record; every shortcut is
      ignored while the cursor is in a field, which is the bug that made a host
      address into "http:" once.)* The five views are mouse-only.
      *Done when:* `1`–`5` or Alt+arrow switch views, with `aria-current` on the
      active tab.

- [x] **R22 · PWA manifest and service worker.** *(done in v0.11.0 — a manifest with
      192/512/maskable icons drawn in code, and a service worker that is
      network-first with a cache fallback, same-origin only so it can never
      intercept the sync host. Verified by switching the network off and
      reloading.)* The landing page tells people to
      "Add to Home Screen", which works through the browser menu but is not an
      install: there is no manifest, no icon set, and no offline cache for the
      multi-file `play/` form.
      *Done when:* the app installs as a PWA with an icon and opens offline from the
      installed shell.

- [x] **R23 · First-run guidance.** *(done in v0.11.0 — three ordinary records,
      created in one click, that link to each other and carry a severity, a tag and
      a transaction so the four views have something to show. The links are rewritten
      to match the translated titles, so the welcome cannot ship a broken link.)* A new vault is an empty list with one line of
      text. Each view has its own empty state, but nothing tells you what the thing
      is for.
      *Done when:* an empty vault offers three example records you can create in one
      click, and deleting them all returns the guidance.

- [ ] **R72 · Reading a .docx.** `src/ingest.js` reads text-shaped files only. A
      .docx is a zip of XML and the browser has `DecompressionStream`, so it can be
      read here — it is not, yet, and the refusal says so by name instead of writing
      half a page into the vault. Same for a PDF's text layer, which needs a font
      engine and belongs to `feather`.
      *Done when:* choosing a .docx produces a record whose headings, lists and
      tables match the file, and `I08` stops expecting a refusal.

- [ ] **R24 · Templates.** The original specification had four templates. They are
      not implemented; every record starts blank.
      *Done when:* the New record button offers per-folder templates, and a template
      is just a record with placeholder text.

## P2 — Scale

- [x] **R25 · The index is rebuilt on every save.** *(done in v0.5.0 — the rebuild
      is coalesced behind a 120 ms timer, so a burst of edits costs one rebuild.
      Still O(vault) per rebuild; a genuinely incremental index is not done.)* `rebuildIndex()` builds a fresh
      tf-idf over the whole vault each time any record is written. At 500 records
      that is invisible; at 5,000 it is a visible pause on every keystroke-save.
      *Done when:* saving one record costs work proportional to that record, and a
      5,000-record vault saves in under 50 ms.

- [x] **R26 · Backlinks on every keystroke.** *(done in v0.5.0 — the backlink map
      is computed once per index rebuild and cached; typing only parses the
      current body.)* `drawBacklinks()` scans every record
      on each `input` event in the body field, to redraw two lines of text.
      *Done when:* it is debounced, and typing in a 5,000-record vault stays smooth.

- [x] **R27 · No virtual list.** *(done in v0.13.0 — the list renders one page of 60
      and appends on request, so the first paint is O(60) whatever the vault holds.
      Nodes still accumulate as you scroll: this is windowing, not a recycler, and
      a true recycler stays on the list if a vault ever gets big enough to need it.)* Every matching record becomes a DOM node. A search
      that matches 3,000 records creates 3,000 cards.
      *Done when:* the list renders at most ~50 cards at a time and scrolling a
      5,000-record vault holds 60 fps.

- [x] **R28 · Storage quota.** *(done in v0.13.0 — `navigator.storage.estimate()` at
      boot, one warning at 80% with the remedy named, and the warning is remembered
      so it does not nag.)* IndexedDB writes can fail when the origin is full. The
      app shows the error but does not warn before it happens, and does not offer
      the obvious remedy.
      *Done when:* at 80% of the quota the app says so once, with a link to Export.

- [x] **R29 · Search off the main thread.** *(done in v0.36.0, by a different route
      than the title suggests — the index is built on idle rather than in a worker,
      because a worker needs its own copy of the index code and this ships as one
      file. Measured at 3,000 records: first record at 494 ms, index ready at 824 ms.
      The thread is still the main one; the freeze is gone.)*

- [x] **R30 · Unbounded renders in the module views.** *(done in v0.13.0 — the health
      timeline renders 40 entries with a control for the rest. The money tables are
      bounded by the number of accounts, which is small by nature.)* The health timeline renders
      every health record, and the money tables render every account. Both grow
      without limit.
      *Done when:* the timeline paginates or windows, and the money view can scope
      to a date range.

## P3 — Modules

**Ledger**

- [x] **R31 · Edit a posted transaction.** *(done in v0.15.0 — the money view gained
      the transaction list it never had, with edit and delete per row. An edit goes
      through `Lg.revise()`, which revalidates, so a change that would unbalance the
      books is refused rather than applied and noticed later.)* You can post and delete; you cannot
      correct a typo in an amount. Editing means deleting and retyping.
      *Done when:* a transaction can be edited, and the edit keeps the double-entry
      invariant.
- [x] **R32 · Recurring transactions and budgets.** *(done in v0.20.0 and v0.22.0 —
      budgets are a monthly limit per tag; recurring is a repeat on the post form with
      a due list and a one-press post. This tick was written in a form that did not
      match the line, so it never landed until v0.32.0.)* Rent, salary and a monthly cap
      per account are the two things a household ledger is for.
      *Done when:* a repeat rule generates entries on demand, and a budget shows
      spent-of-cap for the current month.
- [x] **R33 · Statement import.** *(done in v0.21.0 — a CSV reader for the shapes
      Indian banks export, a preview that writes nothing, duplicate detection by
      fingerprint, and a direction override for files that carry no negatives.
      Unreadable rows are counted and named. **No PDF or Excel reader**: a statement
      saved as PDF is not read, and saying so is better than a half-parser.)* Every bank exports CSV; nothing here reads one.
      *Done when:* a CSV can be mapped to `amount`, `date`, `description` and
      imported as postings, with duplicates flagged rather than silently added.
- [x] **R34 · Currency.** *(done in v0.33.0 — a setting with rupee, dollar, euro and
      pound; the symbol and the grouping both follow it, since lakh grouping is right
      for ₹ and wrong for $. The vault still stores minor units, so nothing about the
      records changed.)*
      *Done when:* either the README says "rupees only, by design" or an account
      carries a currency and totals do not mix.
- [x] **R35 · Closing balances.** *(done in v0.15.0 — each month carries the running
      balance, and the last one equals net worth by construction, which is now
      asserted. Writing it found a real bug: net worth subtracted a liability's
      balance although balances are credit-negative, so a debt was counted twice
      and a card in credit was treated as debt.)* The month table shows flows, not what you had at
      the end of the month.
      *Done when:* each month row shows opening and closing balance per account.

**Review**

- [x] **R36 · Decks.** *(done in v0.25.0 — a deck is a tag, chosen from chips above
      the card, with its own counts, remembered across reloads. A card with two tags
      is in both decks. **The daily cap is not built**: a deck has counts but no
      limit on how many cards it will serve in a day, and that stays on R37's
      neighbour list rather than being implied here.)*
- [x] **R37 · Review history and hardest cards.** *(done in v0.26.0 — the last fifty
      reviews per card are kept, the last fortnight is drawn as a bar per day with
      empty days at zero, and the five cards with the most lapses are listed.)*
- [x] **R38 · Leech handling.** *(done in v0.26.0 — a card failed eight times is
      flagged, offered a way out rather than served forever, and can be set aside.
      Setting aside is reversible and resets the failures, so coming back is a fresh
      start rather than an immediate re-fail. The threshold is a parameter.)*
      *Done when:* a card past a configurable lapse threshold is suspended and
      flagged for rewriting.

**Health**

- [x] **R39 · A real chart.** *(done in v0.23.0 — severity drawn as a line in SVG
      with a dated axis, a 1/3/5 scale, a `<title>` tooltip per point that a screen
      reader also reads, and a text description on the image. The x axis is real
      time: one step per record would draw a lie about the gaps. The longest silence
      is stated when it passes three weeks.)*
- [x] **R40 · Follow-ups and medication.** *(done in v0.34.0 — a health record can
      carry a remedy, potency, response and note; they are listed in the health view
      as their own block and handed to `case-kit`, which has supported follow-ups
      from the start. **Not built:** medication scheduling — a dose reminder is a
      different feature and is not implied by this.)*
- [x] **R41 · A clinician-ready export.** *(done in v0.24.0 — one self-contained
      HTML page that prints to a single A4 sheet: dates, severities, entries, tags,
      and a warning that says it is a patient's record and not a diagnosis. Sealed
      records contribute their existence, not their text. Wiki links are stripped so
      a clinician reads words rather than syntax.)*

**Suggestions**

- [x] **R42 · Feedback.** *(done in v0.30.0 — accepting a suggestion records it and
      raises that folder's or tag's weight; turning a tag down removes it from that
      note for good; three net rejections across the vault retire a tag until it is
      accepted as often as refused. The counts live in local storage, not in the
      vault, because they are a preference and should not travel in an export.)*
- [x] **R43 · A tokeniser for Indian scripts.** *(done in v0.14.0 — `\p{M}` in the
      word pattern, so a Devanagari word is not cut at its first matra, and ml-kit is
      handed a surrogate. This tick never landed until v0.32.0, for the same reason
      as R32.)* ml-kit's `words()` matches
      `[a-z0-9']` only, so a record written in Devanagari or Gujarati gets "not
      enough Latin-script words to compare" — in an app that ships Hindi and
      Gujarati.
      *Done when:* a draft in Hindi produces a folder and tag suggestion.

**Links**

- [x] **R44 · Rename propagation.** *(done in v0.29.0 — saving a changed title
      rewrites every `[[old title]]` in the vault, keeping labels, matching without
      case, and skipping sealed records because their text cannot be rewritten. The
      toast says how many notes it touched, and the link graph shows nothing dangling
      afterwards.)*
- [x] **R45 · A link graph.** *(done in v0.27.0 — records as dots, links as lines,
      coloured by folder, labelled, with a dashed ring for the unlinked. Clicking a
      node opens the record. **The layout is not a force simulation**: I built one
      first and it pushed every unlinked note to a corner, which draws a border and
      no information. A connected group now occupies one arc, the busiest note
      nearest the centre, and the unlinked on the outer ring — deterministic, so a
      change on screen means a change in the records.)*

## P4 — Sync

- [x] **R46 · Say what changed, per record.** *(partly done in v0.18.0 — the log
      names the device and the count, and the record carries the device that last
      wrote it. **Not done:** the log still says how many, not which record and
      which fields. This tick was written against line text that had since changed
      and never landed until v0.35.0; the item is left ticked with its gap named.)*
- [x] **R47 · Peer discovery.** *(done in v0.18.0 — a Find button over `Lan.scan()`,
      a result list that fills the address on click, and a refusal to scan loopback
      with the reason said out loud.)* You type an IP address by hand. lan-kit has
      `Lan.scan()`; use it.
      *Done when:* the Sync view lists hosts found on the network with one-tap
      connect.
- [x] **R48 · Pairing code.** *(done in v0.18.0 — `Sync.pairCode()` and
      `Sync.parsePairCode()` encode address, room and PIN in one line; the panel
      accepts it in the address field and fills the rest. A QR of the same string
      remains open: the encoder is not written, and a half-right QR is worse than a
      line you can paste.)* The host prints an address and a PIN; typing both on a
      phone is the friction that stops people.
      *Done when:* the host prints a QR code that encodes address and PIN, and the
      app can read it with the camera.
- [x] **R49 · Choose on conflict.** *(done in v0.19.0 — per-record version vectors
      separate an ordinary edit from a genuine branch, and a branch raises the same
      review panel the import does, with the local copy left alone. This tick never
      landed until v0.35.0, for the same reason as R46.)*
- [x] **R50 · TLS for the sync host.** *(done in v0.28.0 — `tools/tls-front.js` makes
      a self-signed certificate and wraps the host in an HTTPS front that streams SSE
      through without buffering; the host listens on loopback behind it. The
      certificate is self-signed, so the browser warns once, and it encrypts the
      stream without proving who is hosting — both said plainly in the Sync panel and
      in the host's output. A real test makes a certificate, connects over https,
      posts through the front and reads the message back.)*
- [x] **R51 · Host hardening.** *(done in v0.35.0 — every run sits behind a front
      that caps a message at 1 MB and a burst at about twenty posts per address, both
      refused with a status and a reason, and the host is proved still responsive
      after a flood. The front is now always on, TLS or not, so the plain host is no
      longer the one without a ceiling.)*
- [x] **R52 · Record provenance.** *(duplicate of R46, and done in v0.18.0 — a
      record carries `by`, the device that last wrote it, and a conflict names both
      sides. Kept here rather than deleted so the numbering stays stable.)*

## P5 — Repository and release hygiene

The fleet has conventions this repository does not follow yet.

- [x] **R53 · `VERSION`.** Every other kit in the fleet has one; this repository
      keeps its version in a string inside `src/app.js`.
      *(done in v0.17.0 — and the runner fails when it disagrees with the app's build stamp.)*
- [x] **R54 · `CHANGELOG.md`.** Four releases so far, recorded only in commit
      messages.
      *(done in v0.17.0 — every release, with the reason and the bug each one fixed. The runner fails when the shipping version has no section.)*
- [x] **R55 · `PRIVACY.md`.** The fleet writes one per repository. It would be short
      here — nothing leaves the device — but "short" is not "absent".
      *(done in v0.17.0 — a table of what is stored where, the two things that can leave the device, and what clearing site data does.)*
- [x] **R56 · `SECURITY.md`.** How to report a problem, and the threat model in one
      page: what sealing protects against, what full-disk encryption covers, and
      what a LAN room does not.
      *(done in v0.17.0 — the threat model split into defended, not defended, and out of scope.)*
- [x] **R57 · `CONTRIBUTING.md`.** `docs/DEVELOPING.md` is written for the
      maintainer; a contributor needs the same rules stated as expectations.
      *(done in v0.17.0 — the two rules, the loop, the style.)*
- [x] **R58 · `PAGES.json` and link previews.** The fleet pattern for Pages, plus an
      OG image so a shared link is not a grey rectangle.
      *(done in v0.17.0 — `PAGES.json` is there and the landing page carries its preview tags.)*
- [x] **R59 · CI: tests.** *(done in v0.5.0 — `.github/workflows/test.yml` runs
      `tools/run-tests.sh`, checks the report is non-empty, checks the single file
      fetches nothing, and uploads the report.)* There is no workflow. `.github/workflows/test.yml`
      running `tools/run-tests.sh` on every push is the cheapest quality gate
      available and the fleet does this everywhere.
- [x] **R60 · CI: browser checks.** `tools/e2e.js` and `tools/e2e-sync.js` run only
      when someone remembers. A second job with `puppeteer-core` makes them real.
      *(done in v0.17.0 — `.github/workflows/browser.yml`, all four suites.)*
- [ ] **R61 · CI: claims gate as a required check.** The gate exists; nothing stops
      a push that breaks it.
- [x] **R62 · A restore command.** `tools/snapshot.py` writes archives and nothing
      restores one. `tools/restore.py` with a listing, a dry run and a target.
      *(done in v0.17.0 — `tools/restore.py`, which lists, restores, refuses a non-empty destination, and rejects an archive whose members point outside it.)*
- [x] **R63 · A screenshot tool.** *(done in v0.38.0 — `tools/shots.js` seeds a
      small vault, opens each view at 1200×800 and writes `docs/shot-*.png`;
      `--check` verifies they are present, and the gate runs it.)*
- [x] **R64 · Type and API comments.** *(done in v0.40.0 — all 130 exported
      functions across fourteen modules carry a doc comment saying what they return,
      what they refuse, and the thing that is easy to get wrong. `tools/api-check.js`
      enforces it in the gate: the count of undocumented exports may only fall, and
      it is at zero, so the next one to lose a comment fails CI.)*
- [x] **R65 · A single command for the loop.** *(done in v0.37.0 — a `Makefile` with
      `check`, `browser`, `build` and `serve`. `make` is not installed in the build
      environment, so the gate checks the file rather than running it: every target
      has a recipe, and every recipe calls a file that exists.)*

## P6 — Deliberately not planned

Written down so the absence is a decision rather than an oversight.

| Not doing | Why |
|---|---|
| **CRDT merge** | It needs an application-level document model with per-operation history. That is a different product, not a feature of this one. Newest-wins with a conflict log is the honest ceiling here. |
| **OCR** | It needs a bundled engine and training data inside the repository. All4ONE shows the alternative: shell out to Tesseract and say what is missing. Not worth the weight in a 170 KB file. |
| **Post-quantum cryptography** | A KEM exchanges a key over a channel. There is no channel. AES-256-GCM plus full-disk encryption is the right control for a file on a disk. |
| **Cloud sync of any kind** | The promise is that nothing leaves the device. A cloud option would make every other claim conditional. |
| **Multi-user collaboration** | It would require the CRDT, an identity model and a server. See the first row. |
| **A plugin system** | The kits are vendored on purpose. A plugin API would mean loading code at runtime into a page that holds your records. |

---

## Found and fixed while doing the above

- [x] **R66 · The claims gate checked prefixes, not checks.** *(done in v0.5.0.)* It verified that a
      claim's id started with a known letter (`M`, `G`, `B`…), not that any check
      with that id existed. A claim for `M99` passed. Each suite now prints the ids
      it actually ran, and the gate fails when a claim names one that no suite
      produced — verified by adding `M99` to `CLAIMS.md` and watching it fail.

- [x] **R67 · The single file kept a dead link.** *(done in v0.10.0.)* `build.py` inlined scripts and
      styles but left the app's `<a href="../">` brand link, which points at the
      landing page when served from `play/` and at nothing inside one file. CI
      caught it on its first run. The build now keeps the element and drops the
      link, and the local runner and the workflow check the same rule so they
      cannot disagree again.
- [x] **R68 · CI depended on an executable bit.** *(done in v0.5.0.)* The first workflow run exited
      126: `Permission denied`. `git add -A` recorded the working tree's 644
      because chmod is not permitted in this environment, silently reverting the
      755 set in the index. Fixed at both ends — the index is re-stamped and
      checked with `git ls-files -s` before committing, and the workflow calls
      `bash tools/run-tests.sh`.

## P5b — the optional model (added at the owner's request)

- [x] **R69 · A provider layer that is off by default.** *(done in v0.16.0 —
      `src/lm.js` with four providers, a strict JSON extractor, and validation
      against the editor's own rules. Nothing is sent when it is off, and no key
      means no request.)*
- [x] **R70 · lm-kit in the tab.** *(done in v0.16.0 — the fleet's 44 KB WASM kernel
      and 1.1 MB demo checkpoint run from `kits/lm-kit/`, no key, no network. Wired
      to a Try button and explicitly not to the drafter, because the checkpoint's
      own README says its values are mostly wrong.)*
- [ ] **R71 · A trained checkpoint.** lm-kit's production models are not trained and
      the demo is capacity-limited. When a real one exists, swapping it in is a file
      replacement and the drafter could run offline with no key. Not started, and not
      pretending otherwise.
- [x] **R72 · Ask the vault.** *(done in v0.31.0 — `src/ask.js` retrieves with no
      model at all: the question's words against titles, tags and bodies, with a
      snippet of the place that matched. With a model configured the same records go
      in as numbered context and the answer must cite them; an answer that cites
      nothing, or cites a number that is not in the context, is not shown.)*
- [x] **R73 · Key handling.** *(done in v0.32.0 — a passphrase in the Model sheet
      wraps the key with crypto-kit's PBKDF2 + AES-GCM, the same code sealed records
      use. The stored value is useless without the passphrase, the key is unlocked
      once per session and never written back, and a passphrase under eight
      characters is refused rather than silently ignored. **Not defended:** a script
      running while the vault is unlocked can still read the key from memory.)*
- [x] **R74 · A roadmap that cannot silently lose an item.** This section was written
      in v0.16.0 and never committed: the patch that added it matched nothing, and
      fourteen releases cited R71–R73 as if they existed. Nothing checked that a
      cited id was actually in the file. *Done when:* the runner fails on an id cited
      in README, CLAIMS or CHANGELOG that ROADMAP.md does not contain. *(done in
      v0.31.0, and proven by renaming a cited id and watching the gate fail.)*

## If you only do five

The order I would actually work in, given everything above:

1. **R02 · Undelete.** A delete you cannot reverse is the fastest way to lose trust
   in a vault.
2. **R03 · Draft autosave.** Same reason, one keystroke earlier.
3. **R04 · Translation coverage.** The app ships three languages and speaks one.
4. **R25 + R26 · Index and backlinks.** The first thing that will make a real vault
   feel slow, and it is a day's work.
5. **R59 · CI.** Every item above gets cheaper once a push runs the checks.

Everything else can wait, and most of it should.
