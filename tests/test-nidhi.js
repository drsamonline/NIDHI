#!/usr/bin/env node
/* Tests for the nidhi record model. No browser, no storage, no network.
 * Run: node tests/test-nidhi.js
 */
"use strict";
const N = require("../src/nidhi.js");

let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, detail) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (detail ? " — " + detail : ""));
}
function eq(name, a, b) {
  ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b));
}

const FIXED = () => new Date("2026-11-28T06:00:00.000Z");

/* T01 — defaults */
{
  const r = N.newRecord({ title: "  Blood pressure log  ", body: "120/80" }, { clock: FIXED, id: "r-a" });
  eq("T01 id honoured", r.id, "r-a");
  eq("T01 title trimmed", r.title, "Blood pressure log");
  eq("T01 folder defaults to inbox", r.folder, "inbox");
  eq("T01 timestamps set", r.created, "2026-11-28T06:00:00.000Z");
  eq("T01 not sealed", r.sealed, false);
}

/* T02 — unknown folder falls back, tags are cleaned */
{
  const r = N.newRecord({ title: "x", folder: "../../etc", tags: "Alpha, beta #GAMMA alpha" }, { clock: FIXED });
  eq("T02 unknown folder -> inbox", r.folder, "inbox");
  eq("T02 tags cleaned and deduped", r.tags, ["alpha", "beta", "gamma"]);
}

/* T03 — validation */
{
  const good = N.newRecord({ title: "ok" }, { clock: FIXED });
  ok("T03 valid record passes", N.validate(good).ok);
  const bad = N.newRecord({ title: "   " }, { clock: FIXED });
  ok("T03 empty title fails", !N.validate(bad).ok && N.validate(bad).errors.indexOf("title is required") !== -1);
  const leaky = { ...good, sealed: true, cipher: "abc", body: "secret" };
  ok("T03 sealed record with plaintext fails", !N.validate(leaky).ok);
}

/* T04 — touch never changes id or created */
{
  const r = N.newRecord({ title: "a", body: "b" }, { clock: FIXED, id: "r-1" });
  const later = () => new Date("2026-11-28T07:00:00.000Z");
  const t = N.touch(r, { id: "r-999", created: "1999", title: "c" }, later);
  eq("T04 id preserved", t.id, "r-1");
  eq("T04 created preserved", t.created, "2026-11-28T06:00:00.000Z");
  eq("T04 title updated", t.title, "c");
  eq("T04 updated advanced", t.updated, "2026-11-28T07:00:00.000Z");
}

/* T05 — link parsing */
{
  eq("T05 links extracted", N.parseLinks("see [[Alpha]] and [[Beta note]] and [[Alpha]]"), ["Alpha", "Beta note"]);
  eq("T05 empty body", N.parseLinks(""), []);
  eq("T05 multiline not matched", N.parseLinks("[[a\nb]]"), []);
}

/* T06 — backlinks */
{
  const a = N.newRecord({ title: "Alpha" }, { id: "r-a" });
  const b = N.newRecord({ title: "Beta", body: "links to [[alpha]]" }, { id: "r-b" });
  const c = N.newRecord({ title: "Gamma", body: "[[Beta]] and [[Nowhere]]" }, { id: "r-c" });
  const bl = N.backlinks([a, b, c]);
  eq("T06 case-insensitive backlink", bl["r-a"], ["r-b"]);
  eq("T06 backlink to beta", bl["r-b"], ["r-c"]);
  ok("T06 dead link creates no backlink", !bl["Nowhere"]);
}

/* T07 — filter ranks title above body */
{
  const recs = [
    N.newRecord({ title: "unrelated", body: "mentions glucose once" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "Glucose log", body: "readings" }, { id: "r-2", clock: FIXED }),
    N.newRecord({ title: "third", body: "nothing here" }, { id: "r-3", clock: FIXED })
  ];
  const out = N.filter(recs, "glucose");
  eq("T07 title match first", out.map(r => r.id), ["r-2", "r-1"]);
  eq("T07 empty query returns all", N.filter(recs, "").length, 3);
  eq("T07 all terms must match", N.filter(recs, "glucose readings").map(r => r.id), ["r-2"]);
}

/* T08 — export/import round trip */
{
  const recs = [
    N.newRecord({ title: "One", body: "[[Two]]", tags: "x" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "Two", body: "b" }, { id: "r-2", clock: FIXED })
  ];
  const json = N.exportJSON(recs, { clock: FIXED });
  const back = N.importJSON(json, []);
  eq("T08 format tag", JSON.parse(json).format, "nidhi/records");
  eq("T08 all added", back.added.length, 2);
  eq("T08 bodies identical", back.added.map(r => r.body), ["[[Two]]", "b"]);
}

/* T09 — import never silently overwrites */
{
  const existing = [N.newRecord({ title: "Old", body: "v1" }, { id: "r-1", clock: FIXED })];
  const newer = { ...existing[0], title: "New", updated: "2026-11-29T00:00:00.000Z" };
  const r1 = N.importJSON(JSON.stringify({ records: [newer] }), existing);
  eq("T09 newer replaces", r1.replaced.length, 1);
  eq("T09 replacement title", r1.replaced[0].title, "New");

  const older = { ...existing[0], title: "Stale", updated: "2026-01-01T00:00:00.000Z" };
  const r2 = N.importJSON(JSON.stringify({ records: [older] }), existing);
  eq("T09 older is added as a copy", r2.added.length, 1);
  ok("T09 stale copy keeps its text", r2.added[0].title.indexOf("Stale") === 0);
  ok("T09 stale copy gets a new id", r2.added[0].id !== "r-1");
}

/* T10 — merge is field-level with a conflict list */
{
  const local = N.newRecord({ title: "L", body: "local body", tags: "a", folder: "notes" }, { id: "r-1", clock: FIXED });
  const remote = { ...N.newRecord({ title: "R", body: "remote body", tags: "b", folder: "health" }, { id: "r-1", clock: FIXED }),
                   updated: "2026-11-28T09:00:00.000Z" };
  const m = N.merge(local, remote);
  eq("T10 newest body wins", m.record.body, "remote body");
  eq("T10 tags unioned", m.record.tags, ["a", "b"]);
  eq("T10 conflicts listed", m.conflicts.sort(), ["body", "folder", "title"]);
  eq("T10 newest folder wins", m.record.folder, "health");
  eq("T10 created is the earliest", m.record.created, "2026-11-28T06:00:00.000Z");
}

/* T11 — sealed records never export plaintext */
{
  const sealed = { ...N.newRecord({ title: "Secret" }, { id: "r-s", clock: FIXED }), sealed: true, cipher: "QUJD", body: "" };
  const out = JSON.parse(N.exportJSON([sealed], { clock: FIXED }));
  eq("T11 cipher kept", out.records[0].cipher, "QUJD");
  ok("T11 no body field", out.records[0].body === undefined);
}

/* T12 — stats */
{
  const recs = [
    N.newRecord({ title: "A", body: "[[B]]", folder: "health", tags: "t" }, { id: "r-1" }),
    N.newRecord({ title: "B", folder: "health" }, { id: "r-2" }),
    N.newRecord({ title: "C", body: "[[Missing]]", folder: "finance" }, { id: "r-3" })
  ];
  const s = N.stats(recs);
  eq("T12 count", s.count, 3);
  eq("T12 by folder", s.byFolder.health, 2);
  eq("T12 tagged", s.tagged, 1);
  eq("T12 dead link counted as orphan", s.orphan, 2);
}

/* T13 — deletion is a tombstone, and every read path hides it */
{
  const a = N.newRecord({ title: "Keep" }, { id: "r-1", clock: FIXED });
  const b = N.newRecord({ title: "Drop", body: "text", tags: "x" }, { id: "r-2", clock: FIXED });
  const gone = N.remove(b, () => new Date("2026-11-28T08:00:00.000Z"));
  ok("T13 tombstone flagged", gone.deleted === true);
  eq("T13 tombstone keeps the id", gone.id, "r-2");
  eq("T13 tombstone drops plaintext", gone.body, "");
  eq("T13 tombstone drops tags", gone.tags, []);
  eq("T13 alive hides it", N.alive([a, gone]).length, 1);
  eq("T13 filter hides it", N.filter([a, gone], "").length, 1);
  eq("T13 stats ignore it", N.stats([a, gone]).count, 1);
}

/* T14 — reconcile sorts an import into new, identical, conflicting and broken */
{
  const local = [
    N.newRecord({ title: "Same", body: "unchanged" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "Edited", body: "v1" }, { id: "r-2", clock: FIXED })
  ];
  const incoming = [
    { ...local[0] },
    { ...local[1], body: "v2", updated: "2026-11-29T00:00:00.000Z" },
    N.newRecord({ title: "Brand new" }, { id: "r-3", clock: FIXED }),
    { id: "r-4", title: "", folder: "inbox", tags: [] }
  ];
  const r = N.reconcile(incoming, local);
  eq("T14 identical spotted", r.identical, ["r-1"]);
  eq("T14 fresh spotted", r.fresh.map(x => x.id), ["r-3"]);
  eq("T14 conflict spotted", r.conflicts.map(c => c.local.id), ["r-2"]);
  eq("T14 conflicting field named", r.conflicts[0].fields, ["body"]);
  eq("T14 merged takes the newer body", r.conflicts[0].merged.body, "v2");
  eq("T14 invalid rejected", r.invalid.map(x => x.id), ["r-4"]);
}

/* T15 — reconcile never applies anything by itself */
{
  const local = [N.newRecord({ title: "Keep", body: "mine" }, { id: "r-1", clock: FIXED })];
  const incoming = [{ ...local[0], body: "theirs", updated: "2026-11-30T00:00:00.000Z" }];
  const before = JSON.stringify(local);
  N.reconcile(incoming, local);
  eq("T15 the input is untouched", JSON.stringify(local), before);
}

/* T16 — a deletion travels as a conflict, not as a silent removal */
{
  const local = [N.newRecord({ title: "Doomed", body: "x" }, { id: "r-1", clock: FIXED })];
  const remote = { ...N.remove(local[0], () => new Date("2026-11-29T00:00:00.000Z")) };
  const r = N.reconcile([remote], local);
  eq("T16 one conflict", r.conflicts.length, 1);
  ok("T16 deletion named as a field", r.conflicts[0].fields.indexOf("deleted") !== -1, JSON.stringify(r.conflicts[0].fields));
}

/* report */
console.log("nidhi record model — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach(f => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
