/* nidhi — the record model.
 *
 * Pure, DOM-free, dependency-free. Everything here is testable in Node with no
 * browser and no storage: the app owns persistence, this file owns the rules.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Nidhi = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.2.0";
  var FOLDERS = ["inbox", "notes", "learning", "finance", "health", "relationships"];
  var MAX_TITLE = 200;
  var MAX_BODY = 200000;

  function nowISO(clock) {
    return (clock ? clock() : new Date()).toISOString();
  }

  /**
   * A record id.
   */
 function rid(opts) {
    opts = opts || {};
    var r = opts.rand || Math.random;
    var t = opts.now || Date.now();
    return "r-" + Number(t).toString(36) + "-" + Math.floor(r() * 1679616).toString(36);
  }

  /**
   * Tags tidied the one way this app tidies them: trimmed, lowercased, de-duplicated.
   */
 function cleanTags(tags) {
    if (typeof tags === "string") tags = tags.split(/[,\s]+/);
    if (!Array.isArray(tags)) return [];
    var out = [];
    tags.forEach(function (t) {
      var v = String(t == null ? "" : t).trim().replace(/^#+/, "").toLowerCase();
      if (v && v.length <= 40 && out.indexOf(v) === -1) out.push(v);
    });
    return out.slice(0, 32);
  }

  /* ---------- create / update ---------- */

  /**
   * A record with every field present and sane, from whatever a caller has.
   */
 function newRecord(input, opts) {
    input = input || {};
    opts = opts || {};
    var folder = FOLDERS.indexOf(input.folder) === -1 ? "inbox" : input.folder;
    var title = String(input.title == null ? "" : input.title).trim().slice(0, MAX_TITLE);
    return {
      id: input.id || opts.id || rid(opts),
      title: title,
      body: String(input.body == null ? "" : input.body).slice(0, MAX_BODY),
      folder: folder,
      tags: cleanTags(input.tags),
      created: input.created || nowISO(opts.clock),
      updated: input.updated || nowISO(opts.clock),
      sealed: false,
      cipher: null
    };
  }

  /**
   * A copy of a record with fields changed and `updated` set. Never mutates.
   */
 function touch(rec, patch, clock) {
    var out = {};
    Object.keys(rec).forEach(function (k) { out[k] = rec[k]; });
    Object.keys(patch || {}).forEach(function (k) {
      if (k === "id" || k === "created") return;
      out[k] = patch[k];
    });
    if (patch && patch.title != null) out.title = String(patch.title).trim().slice(0, MAX_TITLE);
    if (patch && patch.body != null) out.body = String(patch.body).slice(0, MAX_BODY);
    if (patch && patch.tags != null) out.tags = cleanTags(patch.tags);
    if (patch && patch.folder != null) out.folder = FOLDERS.indexOf(patch.folder) === -1 ? out.folder : patch.folder;
    out.updated = nowISO(clock);
    return out;
  }

  /**
   * Every reason a record cannot be saved, named.
   */
 function validate(rec) {
    var errors = [];
    if (!rec || typeof rec !== "object") return { ok: false, errors: ["not a record"] };
    if (!rec.id || typeof rec.id !== "string") errors.push("missing id");
    if (!rec.title || !String(rec.title).trim()) errors.push("title is required");
    if (String(rec.title || "").length > MAX_TITLE) errors.push("title is too long");
    if (FOLDERS.indexOf(rec.folder) === -1) errors.push("unknown folder: " + rec.folder);
    if (!Array.isArray(rec.tags)) errors.push("tags must be an array");
    if (rec.sealed) {
      if (!rec.cipher) errors.push("a sealed record needs a cipher");
      if (rec.body) errors.push("a sealed record must not hold plaintext");
    }
    return { ok: errors.length === 0, errors: errors };
  }

  /* ---------- links ---------- */

  /**
   * The [[link]] targets in a body, in order, without duplicates.
   */
 function parseLinks(body) {
    var out = [];
    var s = String(body == null ? "" : body);
    var re = /\[\[([^\[\]\n]{1,200})\]\]/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      var t = m[1].trim();
      if (t && out.indexOf(t) === -1) out.push(t);
    }
    return out;
  }

  /* title (lowercased) -> [record ids that link to it] */
  /**
   * Which records link to each title.
   */
 function backlinks(records) {
    var byTitle = {}, out = {};
    records = alive(records);
    (records || []).forEach(function (r) {
      byTitle[String(r.title || "").trim().toLowerCase()] = r.id;
    });
    (records || []).forEach(function (r) {
      parseLinks(r.body).forEach(function (t) {
        var target = byTitle[t.toLowerCase()];
        if (!target || target === r.id) return;
        (out[target] = out[target] || []).indexOf(r.id) === -1 && out[target].push(r.id);
      });
    });
    return out;
  }

  /* ---------- renaming ----------
     A title is an address: [[Sugar log]] means that record. Renaming it without
     rewriting the links turns every one of them into a dangling pointer, and the
     link-health report is the only thing that would ever tell you. So the rename
     rewrites them.

     It rewrites the link target and leaves the label alone — [[Old|the log]] becomes
     [[New|the log]] — and it does not touch a sealed record, because its text is not
     available to rewrite and pretending otherwise would corrupt it. */

  /**
   * Rewrite the links to one title in a body, keeping any label. Null when nothing changed.
   */
 function renameLinks(body, from, to) {
    var oldTitle = String(from || "").trim();
    var newTitle = String(to || "").trim();
    if (!oldTitle || !newTitle || oldTitle.toLowerCase() === newTitle.toLowerCase()) return null;

    var changed = false;
    var out = String(body || "").replace(/\[\[([^\[\]\n]{1,200})\]\]/g, function (whole, inner) {
      var bar = inner.indexOf("|");
      var target = (bar === -1 ? inner : inner.slice(0, bar)).trim();
      var label = bar === -1 ? null : inner.slice(bar + 1);
      if (target.toLowerCase() !== oldTitle.toLowerCase()) return whole;
      changed = true;
      return "[[" + newTitle + (label === null ? "" : "|" + label) + "]]";
    });
    return changed ? out : null;
  }

  /* Rename a record and every link that pointed at it. Returns the new record list
     plus what changed, so the app can say "3 links updated" instead of quietly
     rewriting other people's notes. */
  /**
   * Rename a record and rewrite every link that pointed at it. Sealed records are left alone.
   */
 function rename(records, id, newTitle, clock) {
    var list = (records || []).slice();
    var target = null;
    list.forEach(function (r) { if (r.id === id) target = r; });
    if (!target) return { ok: false, records: list, links: 0, error: "no such record" };

    var oldTitle = String(target.title || "");
    var wanted = String(newTitle || "").trim();
    if (!wanted) return { ok: false, records: list, links: 0, error: "a record needs a title" };
    if (wanted === oldTitle) return { ok: true, records: list, links: 0, error: null };

    var links = 0;
    var out = list.map(function (r) {
      var next = r;
      if (r.id === id) next = touch(r, { title: wanted }, clock);
      if (!r.sealed) {
        var rewritten = renameLinks(r.body, oldTitle, wanted);
        if (rewritten !== null) {
          next = touch(next, { body: rewritten }, clock);
          links++;
        }
      }
      return next;
    });

    return { ok: true, records: out, links: links, error: null, from: oldTitle, to: wanted };
  }

  /* ---------- search (fallback; the app prefers search-kit) ---------- */

  /**
   * The records matching a query, a folder and a tag.
   */
 function filter(records, q) {
    records = alive(records);
    var terms = String(q == null ? "" : q).toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return records.slice();
    var scored = [];
    (records || []).forEach(function (r) {
      var title = String(r.title || "").toLowerCase();
      var body = String(r.sealed ? "" : r.body || "").toLowerCase();
      var tags = (r.tags || []).join(" ").toLowerCase();
      var score = 0, hits = 0;
      terms.forEach(function (t) {
        var s = 0;
        if (title.indexOf(t) !== -1) s += 6;
        if (tags.indexOf(t) !== -1) s += 3;
        if (body.indexOf(t) !== -1) s += 1;
        if (s) { score += s; hits += 1; }
      });
      if (hits === terms.length) scored.push({ r: r, score: score });
    });
    scored.sort(function (a, b) {
      return b.score - a.score || String(b.r.updated).localeCompare(String(a.r.updated));
    });
    return scored.map(function (x) { return x.r; });
  }

  /* ---------- export / import ---------- */

  /**
   * The vault as the JSON an import can read back.
   */
 function exportJSON(records, opts) {
    opts = opts || {};
    var clean = (records || []).map(function (r) {
      var c = {};
      Object.keys(r).forEach(function (k) {
        if (r.sealed && k === "body") return;      /* never export sealed plaintext */
        c[k] = r[k];
      });
      return c;
    });
    return JSON.stringify({
      format: "nidhi/records",
      version: 1,
      exported: nowISO(opts.clock),
      count: clean.length,
      records: clean
    }, null, 2);
  }

  /* Import never deletes and never silently overwrites. A record with the same
     id and a newer `updated` replaces; an older one is kept as a separate copy
     so nothing is lost. */
  /* Read an export file. Accepts a Nidhi export or a bare array of records. */
  /* The fields this model owns. Anything else on an incoming record is carried
     through untouched — attachments, a transaction, a card's schedule, a health
     severity, the device that wrote it. Rebuilding a record from the core fields
     alone silently dropped every one of those on import and on sync. */
  var CORE = {
    id: 1, title: 1, body: 1, folder: 1, tags: 1, created: 1, updated: 1,
    sealed: 1, cipher: 1, deleted: 1, deletedAt: 1, purged: 1
  };

  function carryExtra(raw, rec) {
    if (!raw || typeof raw !== "object") return rec;
    Object.keys(raw).forEach(function (k) {
      if (CORE[k]) return;
      rec[k] = raw[k];
    });
    return rec;
  }

  /**
   * An exported file read, or a reason it is not one.
   */
 function parseExport(text) {
    var parsed;
    try { parsed = JSON.parse(text); }
    catch (e) { return { ok: false, error: "not valid JSON", records: [] }; }
    var incoming = Array.isArray(parsed) ? parsed : (parsed && parsed.records);
    if (!Array.isArray(incoming)) return { ok: false, error: "no records array", records: [] };
    return { ok: true, error: null, records: incoming, format: parsed && parsed.format || "bare array" };
  }

  /**
   * Records merged in from an exported file, with what was added, replaced and kept.
   */
 function importJSON(text, existing) {
    var read = parseExport(text);
    if (!read.ok) return { ok: false, error: read.error, added: [], replaced: [], kept: [] };
    var incoming = read.records;

    var byId = {};
    (existing || []).forEach(function (r) { byId[r.id] = r; });
    var added = [], replaced = [], kept = [];

    incoming.forEach(function (raw) {
      var rec = carryExtra(raw, newRecord(raw, { id: raw && raw.id }));
      if (raw && raw.created) rec.created = raw.created;
      if (raw && raw.updated) rec.updated = raw.updated;
      if (raw && raw.sealed && raw.cipher) { rec.sealed = true; rec.cipher = raw.cipher; rec.body = ""; }
      var v = validate(rec);
      if (!v.ok) { kept.push({ id: rec.id, reason: v.errors.join("; ") }); return; }
      var have = byId[rec.id];
      if (!have) { added.push(rec); byId[rec.id] = rec; return; }
      if (String(rec.updated) > String(have.updated)) { replaced.push(rec); byId[rec.id] = rec; }
      else {
        rec.id = rid({ now: Date.parse(rec.updated) || Date.now() });
        rec.title = rec.title + " (imported copy)";
        added.push(rec);
        byId[rec.id] = rec;
      }
    });

    return { ok: true, added: added, replaced: replaced, kept: kept };
  }

  /* ---------- conflict-aware merge ----------
     Field-level, newest wins, tags unioned. Returns the merged record and the
     list of fields that actually differed, so the app can show what changed
     rather than pretending nothing happened. */
  /**
   * Two copies of a record, field by field, newest wins and tags unioned.
   */
 function merge(local, remote) {
    var conflicts = [];
    if (!local) return { record: remote, conflicts: ["remote only"] };
    if (!remote) return { record: local, conflicts: [] };
    if (local.id !== remote.id) return { record: local, conflicts: ["different records"] };
    var newer = String(remote.updated) > String(local.updated) ? remote : local;
    var older = newer === remote ? local : remote;
    var out = {};
    Object.keys(older).forEach(function (k) { out[k] = older[k]; });
    Object.keys(newer).forEach(function (k) { out[k] = newer[k]; });
    ["title", "body", "folder"].forEach(function (k) {
      if (local[k] !== remote[k]) conflicts.push(k);
    });
    out.tags = cleanTags((local.tags || []).concat(remote.tags || []));
    out.created = local.created < remote.created ? local.created : remote.created;
    out.updated = String(local.updated) > String(remote.updated) ? local.updated : remote.updated;
    out.sealed = !!(newer.sealed || older.sealed);
    if (out.sealed) out.body = newer.sealed ? newer.body : "";
    return { record: out, conflicts: conflicts };
  }

  /* ---------- reconcile two copies of a vault ----------
     The merge-on-import path. Nothing is applied here: it sorts the incoming
     records into what is new, what is identical, what cannot be read, and what
     genuinely differs — and for the last group it offers a merged record plus
     the list of fields that disagreed, so the app can ask rather than decide. */
  /**
   * What an incoming set of records means for this vault: new, identical, updated or a branch.
   */
 function reconcile(incoming, existing) {
    var byId = {};
    (existing || []).forEach(function (r) { byId[r.id] = r; });
    var fresh = [], identical = [], conflicts = [], invalid = [], updated = [];

    (incoming || []).forEach(function (raw) {
      var rec = carryExtra(raw, newRecord(raw, { id: raw && raw.id }));
      if (raw && raw.created) rec.created = raw.created;
      if (raw && raw.updated) rec.updated = raw.updated;
      if (raw && raw.deleted) { rec.deleted = true; rec.deletedAt = raw.deletedAt; rec.body = ""; rec.tags = []; }
      if (raw && raw.sealed && raw.cipher) { rec.sealed = true; rec.cipher = raw.cipher; rec.body = ""; }

      var v = validate(rec);
      if (!v.ok) { invalid.push({ id: rec.id, reason: v.errors.join("; ") }); return; }

      var have = byId[rec.id];
      if (!have) { fresh.push(rec); return; }
      if (sameRecord(have, rec)) { identical.push(rec.id); return; }

      /* With vectors on both copies, "we both edited this" and "they edited it
         after me" stop looking the same. Only a genuine branch is a conflict;
         a newer version is simply newer, and is applied without asking. */
      if (hasVV(have) && hasVV(rec)) {
        var cmp = compareVV(rec.vv, have.vv);
        if (cmp === "dominates") { updated.push(rec); return; }
        if (cmp === "dominated" || cmp === "equal") { identical.push(rec.id); return; }
        /* concurrent: fall through to the conflict below */
      }

      var m = merge(have, rec);
      var fields = [];
      ["title", "body", "folder", "tags"].forEach(function (k) {
        var a = JSON.stringify(have[k]), b = JSON.stringify(rec[k]);
        if (a !== b) fields.push(k);
      });
      if (!!have.deleted !== !!rec.deleted) fields.push("deleted");
      conflicts.push({ local: have, remote: rec, merged: m.record, fields: fields });
    });

    return { fresh: fresh, identical: identical, conflicts: conflicts, invalid: invalid, updated: updated };
  }

  /* ---------- version vectors ----------
     A timestamp cannot tell "the other device edited this after me" from "we both
     edited it". A vector can: each device keeps a counter, every write increments
     its own, and two copies are concurrent only when neither one's vector
     dominates the other's. That is the difference between a conflict worth asking
     about and an ordinary edit worth applying. */

  /**
   * Record that a device wrote this record, by bumping its version vector.
   */
 function stamp(rec, deviceId, clock) {
    if (!deviceId) return rec;
    var vv = {};
    Object.keys(rec.vv || {}).forEach(function (k) { vv[k] = Number(rec.vv[k]) || 0; });
    vv[deviceId] = (vv[deviceId] || 0) + 1;
    return touch(rec, { vv: vv }, clock);
  }

  /* "equal" | "dominates" (a is newer) | "dominated" (b is newer) | "concurrent" */
  /**
   * Whether one version vector dominates, is dominated, is equal, or has branched.
   */
 function compareVV(a, b) {
    a = a || {}; b = b || {};
    var keys = {};
    Object.keys(a).forEach(function (k) { keys[k] = 1; });
    Object.keys(b).forEach(function (k) { keys[k] = 1; });
    var aAhead = false, bAhead = false;
    Object.keys(keys).forEach(function (k) {
      var x = Number(a[k]) || 0, y = Number(b[k]) || 0;
      if (x > y) aAhead = true;
      else if (y > x) bAhead = true;
    });
    if (aAhead && bAhead) return "concurrent";
    if (aAhead) return "dominates";
    if (bAhead) return "dominated";
    return "equal";
  }

  /**
   * Does this record carry a version vector?
   */
 function hasVV(rec) {
    return !!(rec && rec.vv && Object.keys(rec.vv).length);
  }

  function sameRecord(a, b) {
    return a.title === b.title && a.body === b.body && a.folder === b.folder &&
      JSON.stringify(a.tags) === JSON.stringify(b.tags) &&
      !!a.deleted === !!b.deleted && String(a.updated) === String(b.updated);
  }

  /* ---------- deletion ----------
     Deleting is two steps, because one step cannot be undone and cannot be
     undone *and* keep the promise that a deletion travels.

       remove()  a tombstone: the flag is set so sync carries the deletion, and
                 the text is KEPT so the record can be brought back.
       purge()   the real delete: the text, tags and cipher are cleared and only
                 the tombstone remains. This is the privacy action.

     Every read path filters tombstones out, so a removed record is invisible
     everywhere except in Recently deleted. */
  /**
   * A tombstone: the record is deleted and the text kept so the deletion can travel and be undone.
   */
 function remove(rec, clock) {
    var out = {};
    Object.keys(rec).forEach(function (k) { out[k] = rec[k]; });
    out.deleted = true;
    out.deletedAt = nowISO(clock);
    out.updated = nowISO(clock);
    return out;
  }

  /**
   * Bring a deleted record back.
   */
 function restore(rec, clock) {
    var out = {};
    Object.keys(rec).forEach(function (k) { out[k] = rec[k]; });
    out.deleted = false;
    out.deletedAt = null;
    out.updated = nowISO(clock);
    return out;
  }

  /**
   * The real erase. No undo, because it cannot be reversed.
   */
 function purge(rec, clock) {
    var out = {};
    Object.keys(rec).forEach(function (k) { out[k] = rec[k]; });
    out.deleted = true;
    out.deletedAt = (rec && rec.deletedAt) || nowISO(clock);
    out.updated = nowISO(clock);
    out.body = "";
    out.cipher = null;
    out.sealed = false;
    out.tags = [];
    out.purged = true;
    return out;
  }

  /* Tombstones, newest deletion first. */
  /**
   * The records that are deleted but not purged.
   */
 function deleted(records) {
    return (records || []).filter(function (r) { return r && r.deleted; })
      .sort(function (a, b) { return String(b.deletedAt || "").localeCompare(String(a.deletedAt || "")); });
  }

  /**
   * The records that are neither deleted nor purged.
   */
 function alive(records) {
    return (records || []).filter(function (r) { return !r.deleted; });
  }

  /* ---------- attachments ----------
     A record can carry files. The metadata lives on the record (so it exports,
     merges and syncs with it); the bytes live beside the vault in IndexedDB,
     because a 2 MB photograph inside a JSON record would make every export and
     every sync payload useless. */

  var MAX_FILES = 10;                     /* per record */
  var MAX_FILE_BYTES = 8 * 1024 * 1024;   /* per file */
  var MAX_TOTAL_BYTES = 24 * 1024 * 1024; /* per record */

  /**
   * A fresh attachment id.
   */
 function fileId(rand) {
    var r = rand || Math.random;
    return "f-" + Date.now().toString(36) + "-" + Math.floor(r() * 1e6).toString(36);
  }

  /* Attach a file to a record. Returns {ok, record, error} — the caller stores
     the bytes; this only decides whether they may be stored at all. */
  /**
   * Add a file's metadata to a record, refusing what is too large or too many.
   */
 function attach(rec, file, opts) {
    opts = opts || {};
    var list = (rec.files || []).slice();
    if (list.length >= MAX_FILES) return { ok: false, record: rec, error: "too many files" };
    var size = Math.round(Number(file && file.size) || 0);
    if (!size) return { ok: false, record: rec, error: "empty file" };
    if (size > MAX_FILE_BYTES) return { ok: false, record: rec, error: "file is larger than 8 MB" };
    var total = list.reduce(function (a, f) { return a + (Number(f.size) || 0); }, 0);
    if (total + size > MAX_TOTAL_BYTES) return { ok: false, record: rec, error: "this record has no room left" };

    var meta = {
      id: file.id || fileId(opts.rand),
      name: String(file.name || "file").slice(0, 120),
      type: String(file.type || "application/octet-stream").slice(0, 100),
      size: size,
      added: opts.clock ? opts.clock().toISOString() : new Date().toISOString()
    };
    list.push(meta);
    return { ok: true, record: touch(rec, { files: list }, opts.clock), error: null, file: meta };
  }

  /**
   * Remove an attachment from a record.
   */
 function detach(rec, id, clock) {
    var list = (rec.files || []).filter(function (f) { return f.id !== id; });
    if (list.length === (rec.files || []).length) return { ok: false, record: rec, error: "no such file" };
    return { ok: true, record: touch(rec, { files: list }, clock), error: null };
  }

  /* Which attachment ids a set of records refers to — used by the sweep that
     clears orphans out of the file store. */
  /**
   * Every attachment id a set of records refers to, for the sweep that clears orphans.
   */
 function fileIds(records) {
    var out = {};
    (records || []).forEach(function (r) {
      (r.files || []).forEach(function (f) { if (f && f.id) out[f.id] = true; });
    });
    return Object.keys(out);
  }

  /* ---------- tags and bulk edits ---------- */

  /* Every tag in use, with how many live records carry it. Sorted by count, then
     alphabetically, so the row a person sees does not jump around between saves. */
  /**
   * Every tag with how many live records carry it, most used first.
   */
 function tagCounts(records) {
    var counts = {};
    alive(records).forEach(function (r) {
      (r.tags || []).forEach(function (g) { counts[g] = (counts[g] || 0) + 1; });
    });
    return Object.keys(counts)
      .map(function (g) { return { tag: g, count: counts[g] }; })
      .sort(function (a, b) { return b.count - a.count || a.tag.localeCompare(b.tag); });
  }

  /* Apply one patch to many records. Returns the new records only — the caller
     saves them — and never touches a record it was not given an id for. */
  /**
   * One change applied to many records.
   */
 function applyToMany(records, ids, patch, clock) {
    var wanted = {};
    (ids || []).forEach(function (id) { wanted[id] = 1; });
    var out = [];
    (records || []).forEach(function (r) {
      if (!wanted[r.id] || r.deleted) return;
      out.push(touch(r, patch, clock));
    });
    return out;
  }

  /* Add or remove one tag across records, keeping the rest of the tag list. */
  /**
   * A record with a tag replaced.
   */
 function retag(records, ids, tag, opts, clock) {
    opts = opts || {};
    /* The editor splits a tag field on commas and spaces, so a bulk add does the
       same — otherwise "follow up" would mean two tags in one place and one tag
       in the other. */
    var clean = cleanTags(tag);
    if (!clean.length) return [];
    return (ids || []).map(function (id) {
      var rec = (records || []).filter(function (r) { return r.id === id; })[0];
      if (!rec || rec.deleted) return null;
      var tags = (rec.tags || []).slice();
      clean.forEach(function (g) {
        tags = tags.filter(function (x) { return x !== g; });
        if (opts.remove !== true) tags.push(g);
      });
      return touch(rec, { tags: tags }, clock);
    }).filter(Boolean);
  }

  /* Rename a tag everywhere it is used. Returns the records that changed, and
     folds into an existing tag rather than creating a duplicate. */
  /**
   * Rename a tag across the vault, folding into an existing one if it is taken.
   */
 function renameTag(records, from, to, clock) {
    var oldTag = cleanTags(from)[0];
    var newTag = cleanTags(to)[0];
    if (!oldTag || !newTag || oldTag === newTag) return [];
    var out = [];
    (records || []).forEach(function (r) {
      if (r.deleted || (r.tags || []).indexOf(oldTag) === -1) return;
      var tags = r.tags.filter(function (g) { return g !== oldTag; });
      if (tags.indexOf(newTag) === -1) tags.push(newTag);
      out.push(touch(r, { tags: tags }, clock));
    });
    return out;
  }

  /* Where a query matches, as data rather than markup: the view escapes each
     piece and wraps the hits, so a search for "<script>" cannot become one. */
  /**
   * A body split into the parts that matched a query and the parts that did not, so highlighting never rebuilds HTML from a regex.
   */
 function highlightParts(text, query) {
    var source = String(text == null ? "" : text);
    var terms = String(query == null ? "" : query).trim().split(/\s+/).filter(Boolean);
    if (!terms.length || !source) return [{ text: source, hit: false }];

    var lower = source.toLowerCase();
    var marks = new Array(source.length);
    terms.forEach(function (term) {
      var t = term.toLowerCase();
      var at = lower.indexOf(t);
      while (at !== -1) {
        for (var i = at; i < at + t.length; i++) marks[i] = true;
        at = lower.indexOf(t, at + t.length);
      }
    });

    var parts = [], cur = "", curHit = !!marks[0];
    for (var i = 0; i < source.length; i++) {
      var hit = !!marks[i];
      if (hit !== curHit && cur) { parts.push({ text: cur, hit: curHit }); cur = ""; }
      curHit = hit;
      cur += source[i];
    }
    if (cur) parts.push({ text: cur, hit: curHit });
    return parts;
  }

  /* ---------- stats ---------- */

  /**
   * How many records, how many tagged, how many deleted.
   */
 function stats(records) {
    records = alive(records);
    var byFolder = {};
    FOLDERS.forEach(function (f) { byFolder[f] = 0; });
    var tagged = 0, sealed = 0, linked = 0, orphan = 0;
    var titles = {};
    records.forEach(function (r) { titles[String(r.title || "").toLowerCase()] = true; });
    records.forEach(function (r) {
      byFolder[r.folder] = (byFolder[r.folder] || 0) + 1;
      if ((r.tags || []).length) tagged++;
      if (r.sealed) sealed++;
      var links = parseLinks(r.body);
      if (links.length) linked++;
      var dead = links.filter(function (t) { return !titles[t.toLowerCase()]; });
      if (!links.length || dead.length) orphan++;
    });
    return { count: records.length, byFolder: byFolder, tagged: tagged, sealed: sealed, linked: linked, orphan: orphan };
  }

  return {
    VERSION: VERSION,
    FOLDERS: FOLDERS,
    MAX_TITLE: MAX_TITLE,
    newRecord: newRecord,
    touch: touch,
    validate: validate,
    parseLinks: parseLinks,
    backlinks: backlinks,
    rename: rename,
    renameLinks: renameLinks,
    filter: filter,
    exportJSON: exportJSON,
    parseExport: parseExport,
    importJSON: importJSON,
    merge: merge,
    reconcile: reconcile,
    remove: remove,
    restore: restore,
    purge: purge,
    deleted: deleted,
    alive: alive,
    stats: stats,
    tagCounts: tagCounts,
    stamp: stamp,
    compareVV: compareVV,
    hasVV: hasVV,
    attach: attach,
    detach: detach,
    fileIds: fileIds,
    fileId: fileId,
    MAX_FILES: MAX_FILES,
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    renameTag: renameTag,
    highlightParts: highlightParts,
    applyToMany: applyToMany,
    retag: retag,
    cleanTags: cleanTags,
    rid: rid
  };
});
