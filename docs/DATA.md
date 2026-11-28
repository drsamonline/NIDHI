# Data

What a record is, how it is stored, and what the merge rules do to it.

## The record

A record is a plain JSON object. Nothing is hidden in a binary format, and an
export is the same object you would get from reading storage directly.

```json
{
  "id": "r-mx00luom-dgjo",
  "title": "Itch, forearm",
  "body": "Worse after 9pm, better in the morning.\nSee [[Sulphur 30 — notes]].",
  "folder": "health",
  "tags": ["skin"],
  "created": "2026-11-28T06:00:00.000Z",
  "updated": "2026-11-28T06:20:00.000Z",
  "sealed": false,
  "cipher": null
}
```

| Field | Type | Notes |
|---|---|---|
| `id` | string | `r-` + base36 time + base36 random. Never changes, never reused. |
| `title` | string | Trimmed, capped at 200 characters. Required: a record with no title cannot be saved. |
| `body` | string | Capped at 200 000 characters. Markdown-ish text; `[[Title]]` makes a link. |
| `folder` | string | One of `inbox`, `notes`, `learning`, `finance`, `health`, `relationships`. Anything else falls back to `inbox`. |
| `tags` | string[] | Lowercased, de-duplicated, leading `#` stripped, max 32 tags of 40 characters. |
| `created` | ISO string | Set once. `touch()` refuses to change it. |
| `updated` | ISO string | Rewritten on every save. |
| `sealed` | boolean | When true, `body` is empty and `cipher` holds the base64 envelope. |
| `cipher` | string \| null | crypto-kit's sealed envelope: version, iterations, salt, iv, ciphertext. |

### Fields some records carry

| Field | Used by | Meaning |
|---|---|---|
| `deleted` / `deletedAt` | everything | A tombstone. Every read path filters it out; sync still carries it. |
| `srs` | review | `{ease, interval, reps, lapses, due, last}` — srs-kit's card state. |
| `reviewed` | review | When the card was last graded. |
| `severity` | health | 1–5, clamped. Feeds the timeline and the sparkline. |
| `tx` | money | `{amount, from, to, date, note}` — integer paise. |
| `meta.accounts` | money | Account name → type (`asset`, `liability`, `income`, `expense`, `equity`). |

## Sealed records

Sealing is a one-way move at the record level:

1. The body is encrypted with a passphrase (AES-256-GCM, PBKDF2-SHA256, 250 000
   iterations, via crypto-kit).
2. `body` is set to `""`, `sealed` to `true`, `cipher` to the envelope.
3. The plaintext is gone from the device — it is not cached anywhere.

A sealed record still contributes its **title**, folder, tags and dates to the
list, the timeline and the search index. Only the body is hidden. That is a
deliberate trade: sealing one paragraph should not make the record invisible.

`validate()` enforces the invariant — a record marked `sealed` with a non-empty
body fails validation, so the app cannot save a half-sealed record.

## Deletion is two steps

**Deleting** sets `deleted: true`, `deletedAt`, and leaves the id in place. The
text, tags and cipher are **kept**, because a delete you cannot undo is the
fastest way to lose trust in a vault. The record disappears from every read path
— `alive()`, `filter()`, `stats()`, `backlinks()` — and appears under **Recently
deleted**, where it can be restored whole.

**Purging** is the real delete: `purge()` clears the body, tags and cipher and
sets `purged: true`. The tombstone remains, because a sync peer that never heard
about the deletion would otherwise resurrect the record on the next merge. The
marker is the only way "this was deleted" can travel.

So the privacy action is Purge, not Delete, and the UI says so on both buttons.

A tombstone that has been purged can still be restored as an empty record, but
the app refuses: `purged` is checked before restoring, because bringing back a
blank shell of a record is worse than saying it is gone.

## The export file

```json
{
  "format": "nidhi/records",
  "version": 1,
  "exported": "2026-11-28T06:20:00.000Z",
  "count": 2,
  "records": [ … ]
}
```

`parseExport()` also accepts a bare array of records, so a hand-edited file works.
Anything else is refused with a reason rather than partially imported.

Sealed records export their `cipher` and **not** their body — the export never
contains plaintext that the vault itself does not hold.

## Three ways records meet

There are three paths by which records from two places meet, and they share the
same rules.

### 1. Import with review (`importJSON`)

An older, simpler path: a newer record replaces, an older one is copied beside it.
Kept for the file workflow, but the app now uses the next one.

### 2. Reconcile (`Nidhi.reconcile`) — what the import button uses

Sorts the incoming set into four buckets and **applies nothing**:

```js
{ fresh: [...], identical: [ids], conflicts: [{local, remote, merged, fields}], invalid: [...] }
```

The app adds `fresh`, shows each conflict with the fields that differ and both
timestamps, and waits for a click: **Merge**, **Keep mine**, or **Take theirs**.

### 3. Merge (`Nidhi.merge`) — the field-level rule

Used by the conflict review and by sync. Given two copies of the same id:

- **newest wins per field.** `title`, `body`, `folder` come from whichever copy
  has the later `updated`.
- **tags are unioned**, then cleaned. A tag you added on the phone is not lost
  because the laptop saved afterwards.
- **`created` is the earliest** of the two, so a record does not appear to have
  been created when it was edited.
- **the fields that disagreed are returned**, so the UI can say *which* part
  conflicted rather than only *that* something did.

`updated` on the merged record is set to the merge time by the sync path, so the
next device sees a genuinely newer version rather than bouncing the same record
back and forth.

### What none of them do

Two people editing the same paragraph at the same moment get the newer paragraph,
not a blend of both. There is no CRDT, no operational transform, no per-character
history. If that matters for a record, keep it out of the merge window or accept
the conflict log.

## Money is integer paise

No floats anywhere in the ledger. `450.50` is stored as `45050`. `toPaise()`
parses what a person types (`450`, `450.5`, `1,20,000`, `₹450`) and returns `null`
for anything that is not money, including three decimal places.

`rupees()` formats for India: `12000000` → `1,20,000.00`.

A transaction posts two entries, always:

```js
postings: [
  { account: from, debit: 0,      credit: amount },
  { account: to,   debit: amount, credit: 0 }
]
```

Debits equal credits by construction — that is the rule app-ledger is built on,
and it is why a transaction that does not balance cannot be posted at all.

## Search

`search-kit` builds an inverted index over `title`, `body` and `tags` for live
records. Sealed records are indexed by title and tags only, since their body is
empty by the time the index is built. If search-kit is missing or throws, the app
falls back to `Nidhi.filter()`, which is a plain scored substring match — slower
and dumber, but it never returns nothing at all.
