# NIDHI

**A private record vault.** Records, folders, tags and `[[links]]` between them —
offline, no account, no server, no telemetry. Everything stays on the device you
opened it on.

One HTML file. Works from `file://` or from GitHub Pages. Nothing is fetched at
runtime.

```bash
git clone https://github.com/drsamonline/NIDHI.git
cd NIDHI
# open index.html in a browser, or serve it:
python3 -m http.server 8080
```

Then press **New record**. To link one record to another, type `[[Its title]]` in
the body; the editor shows what resolves and what is missing.

## What it does today

- **Records** — title, text, folder, tags, created and updated times.
- **Links** — `[[Another record]]` in the body; backlinks are computed both ways
  and a link to a record that does not exist is shown as missing rather than
  dropped.
- **Filing suggestions** — press Suggest in the editor and it proposes a folder
  and tags from the records you already have (tf-idf and cosine, via ml-kit).
  It shows what it compared you against, and it never files anything itself.
- **Search** — ranked, as you type, over titles, text and tags (search-kit).
- **Folders** — inbox, notes, learning, finance, health, relationships.
- **Sealing** — seal a record with a passphrase; the plaintext is removed from the
  device and only the ciphertext is stored (crypto-kit, AES-256-GCM).
- **Export and import** — one JSON file. An import sorts what arrives into new,
  identical and conflicting, then asks about each conflict: merge, keep mine or
  take theirs. Nothing is overwritten without a click.
- **Deletion** — a deleted record leaves a tombstone, so a future sync can carry
  the deletion instead of resurrecting the record.
- **Review** — every record in the learning folder is a flashcard; SM-2
  scheduling (srs-kit) decides what is due. The schedule lives on the record, so
  it survives export, import and merge.
- **Health** — health records as a dated timeline with a severity trend, built on
  case-kit's timeline and summary.
- **Money** — double-entry bookkeeping (app-ledger's rule): a transaction that
  does not balance cannot be posted, money is integer paise, and net worth is
  assets minus liabilities.
- **Sync, optionally** — start the small host on one machine, point both devices
  at it, and records move between them over your own Wi-Fi. No internet, no
  account. The host stores nothing.
- **Language** — English, Hindi, Gujarati (web-kit).
- **Integrity** — `tools/verify.py` writes a hash manifest outside the vault and
  reports added, changed and missing files.
- **Snapshots** — `tools/snapshot.py` writes a verified `.tar.gz` and rotates the
  oldest out past the cap.

## What it does not do yet

Named here rather than in a roadmap, because a list of what is missing is more
useful than a list of what is planned.

- **No conflict-free sync.** Two devices either reconcile by file (export on one,
  import on the other — the app asks about each record that differs), or join a
  room on the local Wi-Fi and merge automatically, newest wins. Both are
  conflict-*aware*. If two devices edit the same record at once you get the newer
  text, not a merge of both paragraphs. There is no CRDT here.
- **No private room.** The host's PIN stops other people *writing* to the room; it
  does not stop them reading it, because the event stream is open to anyone who
  can reach the host. That is lan-kit's design and the app says so rather than
  implying the room is sealed.
- **No CRDT.** There is no conflict-free merge anywhere in this repository.
- **No OCR.** A receipt image can be attached; the amount is typed — the ledger
  form takes the figure by hand, and that is deliberate.
- **No post-quantum cryptography.** No Kyber, no ML-KEM. `crypto-kit` is
  AES-256-GCM, which is the right tool for a file on a disk; a KEM solves a
  different problem.
- **No neural interface.**
- **No published test total.** The suites are counted separately, in
  [`AUDIT_REPORT.md`](AUDIT_REPORT.md), with the date they ran.

## Built from

Nidhi is the 188th repository in the fleet and reuses it rather than reinventing
it. Every kit below is vendored in `kits/`, unmodified.

| Kit | What it supplies |
|---|---|
| [web-kit](https://github.com/drsamonline/web-kit) | storage (IndexedDB + localStorage), theme, English/Hindi/Gujarati |
| [search-kit](https://github.com/drsamonline/search-kit) | inverted index, prefix and fuzzy matching, tf-idf ranking |
| [crypto-kit](https://github.com/drsamonline/crypto-kit) | AES-256-GCM, PBKDF2, sealed envelope |
| [ml-kit](https://github.com/drsamonline/ml-kit) | tf-idf and cosine for the filing suggestions |
| [srs-kit](https://github.com/drsamonline/srs-kit) | SM-2 scheduling for the review view |
| [case-kit](https://github.com/drsamonline/case-kit) | the timeline and summary behind the health view |
| [lan-kit](https://github.com/drsamonline/lan-kit) | the room behind optional two-device sync, and its host |

## Checks

```bash
./tools/run-tests.sh        # every check, and writes AUDIT_REPORT.md
node tests/test-nidhi.js    # the record model alone
node tests/test-suggest.js  # filing suggestions alone
node tests/test-modules.js  # cards, health timeline and ledger
node tests/test-sync.js     # the merge rules and a real host round trip
python3 tools/build.py      # dist/index.html, everything inlined
python3 tools/verify.py write && python3 tools/verify.py check
python3 tools/snapshot.py
node tools/sync-host.js --pin 4821     # the optional sync room
```

`AUDIT_REPORT.md` is generated by the test run and is never edited by hand. What
each claim rests on is in [`CLAIMS.md`](CLAIMS.md).

## Layout

```
index.html            the app, loading kits/ and src/ separately (readable)
dist/index.html       the same app with everything inlined (one file)
src/nidhi.js          the record model: pure, DOM-free, testable in Node
src/suggest.js        filing suggestions: pure, DOM-free, testable in Node
src/cards.js          learning cards over srs-kit
src/timeline.js       the health timeline over case-kit
src/ledger.js         double-entry bookkeeping, integer paise
src/sync.js           merge rules, the wire format, and the lan-kit wrapper
src/app.js            the views and the wiring
src/app.css           layout, on web-kit's design tokens
kits/                 vendored kits, unmodified, with their licences
tests/                the model tests
tools/                build, integrity, snapshot, test runner, sync host
CLAIMS.md             every claim and its check
SPEC.docx             the build specification (v2)
```

## Licence

PolyForm Noncommercial 1.0.0. Free for personal and noncommercial use.
(c) 2026 Dr Sohil Momin. The vendored kits carry the same licence in `kits/`.
