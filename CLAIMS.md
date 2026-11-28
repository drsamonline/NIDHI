# Claims

Every public claim about Nidhi sits next to the check that supports it. If a row
here has no check, the claim comes out — that is the rule, and `tools/run-tests.sh`
fails the build when a claim names an id that no suite produces.

The ids below are the ones the suites print. `M` is the record model
(`tests/test-nidhi.js`), `I` is integrity (`tools/verify.py`), `B` is the build,
`S` is snapshots.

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
| Deleting a record leaves a tombstone, and every read path hides it | `M13` |
| The integrity check detects an edit, a deletion and an addition | `I01`, `I02`, `I03`, `I04` |
| The manifest is written outside the vault it measures | `I01` |
| A snapshot is verified before it counts, and the oldest is rotated out past the cap | `S01` |
| The shipped app is one file with no external local references | `B02`, `B03` |
| The source parses | `B01` |

## What is not claimed

- **Quantum-resistant encryption.** Not implemented. There is no Kyber or ML-KEM
  anywhere in this repository. See SPEC §5.1 in the build specification.
- **Conflict-free sync.** Not implemented. No CRDT, no merge across devices, no
  `lan-kit` wiring yet. The merge rules exist and are tested; the transport does not.
- **OCR.** Not implemented. Receipts are typed, and the image is attached.
- **A neural interface.** Not implemented, and not planned.
- **Any percentage of uptime, integrity or recovery.** No such figure is measured
  here, so none is published.
- **A test total.** The suites in this repository are counted separately, in
  `AUDIT_REPORT.md`, with the date they ran. They are never added together.
