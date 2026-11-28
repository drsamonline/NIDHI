# Claims

Every public claim about Nidhi sits next to the check that supports it. If a row
here has no check, the claim comes out — that is the rule, and `tools/run-tests.sh`
fails the build when a claim names an id that no suite produces.

The ids below are the ones the suites print. `M` is the record model
(`tests/test-nidhi.js`), `G` is filing suggestions (`tests/test-suggest.js`),
`C` is learning cards, `H` is the health timeline and `L` is the ledger
(`tests/test-modules.js`), `I` here is translation coverage (`tests/test-i18n.js`), `N` is sync (`tests/test-sync.js`), `I` is integrity (`tools/verify.py`),
`B` is the build, `S` is snapshots.

## What is claimed

| Claim | Check |
|---|---|
| A record keeps its id and creation time when it is edited | `M01`, `M04` |
| An unknown folder is refused and falls back to inbox | `M02` |
| Tags are lowercased, de-duplicated and capped | `M02` |
| A record with no title cannot be saved | `M03` |
| A sealed record may not hold plaintext | `M03`, `M11` |
| `[[Links]]` are parsed and matched case-insensitively | `M05`, `M06` |
| A link to a record that does not exist is reported, not silently dropped | `M06`, `M12` |
| Search ranks a title match above a body match, and requires every term | `M07` |
| Export and import round-trip without changing a record | `M08` |
| An import never silently overwrites: a newer record replaces, an older one is kept as a copy | `M09` |
| Merging two copies of a record is field-level, newest wins, tags unioned, and the fields that differed are listed | `M10` |
| Deleting a record leaves a tombstone that keeps its text, so it can be undone | `M13` |
| A deleted record can be restored whole — text, tags, folder | `M13b` |
| Purging is the real delete: text, tags and cipher are erased, the marker stays | `M13c` |
| The integrity check detects an edit, a deletion and an addition | `I01`, `I02`, `I03`, `I04` |
| The manifest is written outside the vault it measures | `I01` |
| A snapshot is verified before it counts, and the oldest is rotated out past the cap | `S01` |
| Filing suggestions propose a folder from the records already in the vault | `G01`, `G02` |
| A suggestion is never applied without a click, and never returns a folder outside the allowed list | `G05` |
| Tags reuse the vocabulary already in use before inventing new ones | `G04` |
| Suggestions are deterministic for the same input | `G06` |
| Deleted and sealed records are never used as evidence for a suggestion | `G08`, `G09` |
| Text in Devanagari or Gujarati produces no suggestion, and says so | `G10` |
| Importing a vault sorts records into new, identical, conflicting and unreadable | `M14` |
| An import never applies a change to a conflicting record by itself | `M15` |
| A deletion from another device arrives as a conflict, not a silent removal | `M16` |
| A learning-folder record is a card, and a new card is due immediately | `C01`, `C02` |
| Grading a card schedules it with SM-2 and stores the schedule on the record | `C03` |
| A lapse resets the interval and is counted | `C04` |
| Health records become a dated timeline, oldest first | `H01` |
| Severity is clamped to 1..5 and summarised | `H02` |
| A sealed health record contributes its title and never its text | `H03` |
| A transaction that does not balance cannot be posted | `L01`, `L02` |
| Money is integer paise, and rupees are formatted for India | `L06` |
| Net worth is assets minus liabilities, and a deleted transaction stops counting | `L03`, `L04` |
| Two devices in the same room exchange records, and an edit on one arrives on the other | `N01`, `N02` |
| An arriving record is merged field by field, newest wins, tags unioned | `N02` |
| A deletion from another device is applied, not ignored | `N05` |
| Junk on the wire is rejected rather than guessed at | `N04`, `N07` |
| The merge never mutates the caller's vault | `N06` |
| A wrong PIN is refused before the app joins the room | `N08b` |
| An unreachable host, or a bad address, is reported rather than retried silently | `N08b` |
| Every user-visible sentence comes from one dictionary, in three languages | `I01`, `I02` |
| Nothing is left empty, and nothing is left in English in Hindi or Gujarati | `I03` |
| Placeholders survive translation | `I04` |
| No hardcoded string reaches a display sink | `I05` |
| No dictionary key is dead | `I06` |
| The language switcher lists every language the dictionary has | `I07` |
| Folder names are translated, not just the folder keys | `I08` |
| The shipped app is one file with no external local references | `B02`, `B03` |
| The source parses | `B01` |

## What is not claimed

- **Quantum-resistant encryption.** Not implemented. There is no Kyber or ML-KEM
  anywhere in this repository. See SPEC §5.1 in the build specification.
- **Conflict-free sync.** Not implemented. No CRDT. Two devices either reconcile
  by exporting and importing a file (the app asks about each record that
  differs), or join a room on the local Wi-Fi and merge automatically, newest
  wins. That is conflict-*aware*, and it is not the same thing.
- **A private room.** The host's PIN gates posting, not reading: the event
  stream is open to anyone who can reach the host. lan-kit is built that way and
  the app says so rather than implying the room is sealed.
- **OCR, and attachments.** Neither is implemented. A receipt is typed into the ledger
  form; there is no way to attach the image to a record yet.
- **A neural interface.** Not implemented, and not planned.
- **Any percentage of uptime, integrity or recovery.** No such figure is measured
  here, so none is published.
- **A test total.** The suites in this repository are counted separately, in
  `AUDIT_REPORT.md`, with the date they ran. They are never added together.
