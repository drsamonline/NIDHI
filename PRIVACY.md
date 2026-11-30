# Privacy

Nidhi is a vault that lives on your device. This page says exactly what is stored,
where, and what leaves — in plain words, because a privacy page nobody can read is
a decoration.

## What is stored, and where

| What | Where | Leaves the device? |
|---|---|---|
| Your records (title, text, folder, tags, dates) | IndexedDB in this browser | No |
| Attachment metadata (name, type, size) | On the record | No |
| Attachment bytes | A second IndexedDB database in this browser | No |
| Which language and theme you chose | `localStorage` | No |
| Unsaved editor drafts | `localStorage` | No |
| Unresolved import conflicts | `localStorage` | No |
| The sync log | `localStorage` | No |
| Your model endpoint and key, if you set one | `localStorage` | No, until you draft |

There is no account, no server of ours, no analytics and no error reporting. The
app makes **no network request of its own** unless you turn on a model provider or
a sync host.

## The two things that can leave

Both are off by default and both say so before you choose them.

**A model provider.** In ✦ Model you can point the app at an OpenAI-compatible
endpoint with your own key, or at Ollama on your own machine. When you press
*Draft from text*, the text of that record — up to 4,000 characters — is sent to
the endpoint you named. Nothing else is: not your other records, not your tags, not
your settings. With Ollama on localhost nothing leaves the machine at all. With
`lm-kit`, nothing leaves the tab.

**A sync host.** If you start `tools/sync-host.js` and join a room, your records are
sent to that host and to the other devices in the room, over your local network. The
host stores nothing and is not ours. A PIN stops other people *writing* to the room;
it does not stop them *reading* it, because the event stream is open to anyone who
can reach the host. Start the host with `--tls` and the stream is encrypted in
transit, which is what protects it on a shared network. That is `lan-kit`'s design,
and both the Sync panel and the host's output state which mode you are in.

## Your key

If you set a model key, it is kept in this browser's `localStorage`, which any script
running on the same origin can read. The Model sheet says this before you type one.
Use a key you can revoke, and revoke it when you are done. Wrapping it with a
passphrase is on the roadmap (R73) and is not built.

## Deleting

Deleting a record moves it to *Recently deleted* and keeps its text so you can undo
the mistake. **Purge** is the real erase: text, tags and any cipher go. Attachments
are removed with the record, and a sweep at start-up clears any file bytes nothing
points at.

Clearing your browser's site data for this origin erases the vault completely. That
is the point — and the reason to keep an export.

## Children

Nidhi is a personal record tool with no accounts, no messaging and no user-generated
content sharing. It collects nothing from anyone.

## Changes

This file is part of the repository, so its history is the history of the claim.
