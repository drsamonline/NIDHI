# Security

## Reporting

Open a private security advisory on this repository, or email the address on the
GitHub profile. Please do not open a public issue for anything that could be
exploited before it is fixed. There is no bounty; there is a prompt reply.

## What this app is

A single-page application that stores your records in your own browser. It has no
server, no accounts and no authentication of its own. Most of the interesting
security questions are therefore about the device it runs on, not about the app.

## The threat model, honestly

**In scope, and defended:**

- *A stolen device.* Records are in the browser's storage, protected by the device's
  own disk encryption and lock screen. Nidhi adds a second layer for individual
  records: **Seal** encrypts a record's text with AES-256-GCM and a key derived from
  your passphrase (PBKDF2, via `crypto-kit`), and the plaintext is removed from the
  device. Sealing needs a secure context — https or localhost — and the app says so
  when it is not available.
- *A malicious record.* Record text is escaped before it is ever rendered, including
  in the Markdown preview, so a record cannot become markup. `tests/test-render.js`
  tries.
- *A malicious import file.* Imported records are validated and reconciled; a folder
  outside the fixed list is refused, and an unreadable record is counted and skipped
  rather than guessed at.
- *A spreadsheet formula in an exported CSV.* A cell beginning `=`, `+`, `-` or `@`
  is defused, using web-kit's guard.

**In scope, and *not* fully defended:**

- *Anyone with your unlocked browser.* They can read the vault, including records you
  have not sealed. There is no app-level login, by design.
- *The sync room.* A PIN gates **writing** to a room, not reading it. On a plain
  http host the event stream is open to anyone who can reach it. `--tls` wraps the
  host in HTTPS with a self-signed certificate, which encrypts the stream in
  transit — the real risk on a shared network. It proves nothing about who is
  hosting, and the browser will warn once. Both the Sync panel and the host's own
  output say which mode you are in.
- *A model provider.* If you enable one, the text you draft from is sent to the
  endpoint you named. With a cloud endpoint that is a disclosure; the Model sheet
  says so before you choose it. The key itself sits in `localStorage`, readable by
  any script on the origin.
- *Attachments.* Sealing encrypts a record's text, **not** its attached files. The
  editor says so next to the file list.

**Out of scope:**

- A compromised operating system, a keylogger, or a malicious browser extension.
- Someone who can run code in your page (XSS from another origin on the same host,
  for instance).

## Supported versions

The latest release on `main`. This is a personal project; there are no backports.
