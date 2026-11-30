#!/usr/bin/env node
/* Tests for the nidhi record model. No browser, no storage, no network.
 * Run: node tests/test-nidhi.js
 */
"use strict";
const N = require("../src/nidhi.js");

let pass = 0, fail = 0;
const ran = new Set();
const failures = [];

function ok(name, cond, detail) {
  const m = String(name).match(/^([A-Z]\d+[a-z]?)\b/);
  if (m) ran.add(m[1]);
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (detail ? " — " + detail : ""));
}
function eq(name, a, b) {
  ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b));
}

const FIXED = () => new Date("2026-11-28T06:00:00.000Z");

/* M01 — defaults */
{
  const r = N.newRecord({ title: "  Blood pressure log  ", body: "120/80" }, { clock: FIXED, id: "r-a" });
  eq("M01 id honoured", r.id, "r-a");
  eq("M01 title trimmed", r.title, "Blood pressure log");
  eq("M01 folder defaults to inbox", r.folder, "inbox");
  eq("M01 timestamps set", r.created, "2026-11-28T06:00:00.000Z");
  eq("M01 not sealed", r.sealed, false);
}

/* M02 — unknown folder falls back, tags are cleaned */
{
  const r = N.newRecord({ title: "x", folder: "../../etc", tags: "Alpha, beta #GAMMA alpha" }, { clock: FIXED });
  eq("M02 unknown folder -> inbox", r.folder, "inbox");
  eq("M02 tags cleaned and deduped", r.tags, ["alpha", "beta", "gamma"]);
}

/* M03 — validation */
{
  const good = N.newRecord({ title: "ok" }, { clock: FIXED });
  ok("M03 valid record passes", N.validate(good).ok);
  const bad = N.newRecord({ title: "   " }, { clock: FIXED });
  ok("M03 empty title fails", !N.validate(bad).ok && N.validate(bad).errors.indexOf("title is required") !== -1);
  const leaky = { ...good, sealed: true, cipher: "abc", body: "secret" };
  ok("M03 sealed record with plaintext fails", !N.validate(leaky).ok);
}

/* M04 — touch never changes id or created */
{
  const r = N.newRecord({ title: "a", body: "b" }, { clock: FIXED, id: "r-1" });
  const later = () => new Date("2026-11-28T07:00:00.000Z");
  const t = N.touch(r, { id: "r-999", created: "1999", title: "c" }, later);
  eq("M04 id preserved", t.id, "r-1");
  eq("M04 created preserved", t.created, "2026-11-28T06:00:00.000Z");
  eq("M04 title updated", t.title, "c");
  eq("M04 updated advanced", t.updated, "2026-11-28T07:00:00.000Z");
}

/* M05 — link parsing */
{
  eq("M05 links extracted", N.parseLinks("see [[Alpha]] and [[Beta note]] and [[Alpha]]"), ["Alpha", "Beta note"]);
  eq("M05 empty body", N.parseLinks(""), []);
  eq("M05 multiline not matched", N.parseLinks("[[a\nb]]"), []);
}

/* M06 — backlinks */
{
  const a = N.newRecord({ title: "Alpha" }, { id: "r-a" });
  const b = N.newRecord({ title: "Beta", body: "links to [[alpha]]" }, { id: "r-b" });
  const c = N.newRecord({ title: "Gamma", body: "[[Beta]] and [[Nowhere]]" }, { id: "r-c" });
  const bl = N.backlinks([a, b, c]);
  eq("M06 case-insensitive backlink", bl["r-a"], ["r-b"]);
  eq("M06 backlink to beta", bl["r-b"], ["r-c"]);
  ok("M06 dead link creates no backlink", !bl["Nowhere"]);
}

/* M07 — filter ranks title above body */
{
  const recs = [
    N.newRecord({ title: "unrelated", body: "mentions glucose once" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "Glucose log", body: "readings" }, { id: "r-2", clock: FIXED }),
    N.newRecord({ title: "third", body: "nothing here" }, { id: "r-3", clock: FIXED })
  ];
  const out = N.filter(recs, "glucose");
  eq("M07 title match first", out.map(r => r.id), ["r-2", "r-1"]);
  eq("M07 empty query returns all", N.filter(recs, "").length, 3);
  eq("M07 all terms must match", N.filter(recs, "glucose readings").map(r => r.id), ["r-2"]);
}

/* M08 — export/import round trip */
{
  const recs = [
    N.newRecord({ title: "One", body: "[[Two]]", tags: "x" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "Two", body: "b" }, { id: "r-2", clock: FIXED })
  ];
  const json = N.exportJSON(recs, { clock: FIXED });
  const back = N.importJSON(json, []);
  eq("M08 format tag", JSON.parse(json).format, "nidhi/records");
  eq("M08 all added", back.added.length, 2);
  eq("M08 bodies identical", back.added.map(r => r.body), ["[[Two]]", "b"]);
}

/* M09 — import never silently overwrites */
{
  const existing = [N.newRecord({ title: "Old", body: "v1" }, { id: "r-1", clock: FIXED })];
  const newer = { ...existing[0], title: "New", updated: "2026-11-29T00:00:00.000Z" };
  const r1 = N.importJSON(JSON.stringify({ records: [newer] }), existing);
  eq("M09 newer replaces", r1.replaced.length, 1);
  eq("M09 replacement title", r1.replaced[0].title, "New");

  const older = { ...existing[0], title: "Stale", updated: "2026-01-01T00:00:00.000Z" };
  const r2 = N.importJSON(JSON.stringify({ records: [older] }), existing);
  eq("M09 older is added as a copy", r2.added.length, 1);
  ok("M09 stale copy keeps its text", r2.added[0].title.indexOf("Stale") === 0);
  ok("M09 stale copy gets a new id", r2.added[0].id !== "r-1");
}

/* T10 — merge is field-level with a conflict list */
{
  const local = N.newRecord({ title: "L", body: "local body", tags: "a", folder: "notes" }, { id: "r-1", clock: FIXED });
  const remote = { ...N.newRecord({ title: "R", body: "remote body", tags: "b", folder: "health" }, { id: "r-1", clock: FIXED }),
                   updated: "2026-11-28T09:00:00.000Z" };
  const m = N.merge(local, remote);
  eq("M10 newest body wins", m.record.body, "remote body");
  eq("M10 tags unioned", m.record.tags, ["a", "b"]);
  eq("M10 conflicts listed", m.conflicts.sort(), ["body", "folder", "title"]);
  eq("M10 newest folder wins", m.record.folder, "health");
  eq("M10 created is the earliest", m.record.created, "2026-11-28T06:00:00.000Z");
}

/* T11 — sealed records never export plaintext */
{
  const sealed = { ...N.newRecord({ title: "Secret" }, { id: "r-s", clock: FIXED }), sealed: true, cipher: "QUJD", body: "" };
  const out = JSON.parse(N.exportJSON([sealed], { clock: FIXED }));
  eq("M11 cipher kept", out.records[0].cipher, "QUJD");
  ok("M11 no body field", out.records[0].body === undefined);
}

/* T12 — stats */
{
  const recs = [
    N.newRecord({ title: "A", body: "[[B]]", folder: "health", tags: "t" }, { id: "r-1" }),
    N.newRecord({ title: "B", folder: "health" }, { id: "r-2" }),
    N.newRecord({ title: "C", body: "[[Missing]]", folder: "finance" }, { id: "r-3" })
  ];
  const s = N.stats(recs);
  eq("M12 count", s.count, 3);
  eq("M12 by folder", s.byFolder.health, 2);
  eq("M12 tagged", s.tagged, 1);
  eq("M12 dead link counted as orphan", s.orphan, 2);
}

/* T13 — deleting is a tombstone that keeps the text, so it can be undone */
{
  const a = N.newRecord({ title: "Keep" }, { id: "r-1", clock: FIXED });
  const b = N.newRecord({ title: "Drop", body: "text", tags: "x" }, { id: "r-2", clock: FIXED });
  const gone = N.remove(b, () => new Date("2026-11-28T08:00:00.000Z"));
  ok("M13 tombstone flagged", gone.deleted === true);
  eq("M13 tombstone keeps the id", gone.id, "r-2");
  eq("M13 tombstone KEEPS the text", gone.body, "text");
  eq("M13 tombstone keeps the tags", gone.tags, ["x"]);
  eq("M13 deletion time recorded", gone.deletedAt, "2026-11-28T08:00:00.000Z");
  eq("M13 alive hides it", N.alive([a, gone]).length, 1);
  eq("M13 filter hides it", N.filter([a, gone], "").length, 1);
  eq("M13 stats ignore it", N.stats([a, gone]).count, 1);
  eq("M13 the deleted list shows it", N.deleted([a, gone]).map(r => r.id), ["r-2"]);
}

/* T13b — restoring brings the record back whole */
{
  const rec = N.newRecord({ title: "Back", body: "the text", tags: "a, b", folder: "notes" }, { id: "r-1", clock: FIXED });
  const gone = N.remove(rec, FIXED);
  const back = N.restore(gone, () => new Date("2026-11-29T00:00:00.000Z"));
  eq("M13b not deleted", back.deleted, false);
  eq("M13b body intact", back.body, "the text");
  eq("M13b tags intact", back.tags, ["a", "b"]);
  eq("M13b folder intact", back.folder, "notes");
  eq("M13b deletion marker cleared", back.deletedAt, null);
  eq("M13b updated moves forward", back.updated, "2026-11-29T00:00:00.000Z");
  eq("M13b it is visible again", N.alive([back]).length, 1);
}

/* T13c — purging is the real delete: the text goes, the tombstone stays */
{
  const rec = N.newRecord({ title: "Gone for good", body: "private text", tags: "secret" }, { id: "r-1", clock: FIXED });
  const gone = N.remove(rec, FIXED);
  const purged = N.purge(gone, () => new Date("2026-12-01T00:00:00.000Z"));
  eq("M13c body cleared", purged.body, "");
  eq("M13c tags cleared", purged.tags, []);
  eq("M13c cipher cleared", purged.cipher, null);
  ok("M13c marked purged", purged.purged === true);
  ok("M13c still a tombstone", purged.deleted === true);
  ok("M13c the deletion still travels", N.deleted([purged]).length === 1);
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
  eq("M14 identical spotted", r.identical, ["r-1"]);
  eq("M14 fresh spotted", r.fresh.map(x => x.id), ["r-3"]);
  eq("M14 conflict spotted", r.conflicts.map(c => c.local.id), ["r-2"]);
  eq("M14 conflicting field named", r.conflicts[0].fields, ["body"]);
  eq("M14 merged takes the newer body", r.conflicts[0].merged.body, "v2");
  eq("M14 invalid rejected", r.invalid.map(x => x.id), ["r-4"]);
}

/* T15 — reconcile never applies anything by itself */
{
  const local = [N.newRecord({ title: "Keep", body: "mine" }, { id: "r-1", clock: FIXED })];
  const incoming = [{ ...local[0], body: "theirs", updated: "2026-11-30T00:00:00.000Z" }];
  const before = JSON.stringify(local);
  N.reconcile(incoming, local);
  eq("M15 the input is untouched", JSON.stringify(local), before);
}

/* T16 — a deletion travels as a conflict, not as a silent removal */
{
  const local = [N.newRecord({ title: "Doomed", body: "x" }, { id: "r-1", clock: FIXED })];
  const remote = { ...N.remove(local[0], () => new Date("2026-11-29T00:00:00.000Z")) };
  const r = N.reconcile([remote], local);
  eq("M16 one conflict", r.conflicts.length, 1);
  ok("M16 deletion named as a field", r.conflicts[0].fields.indexOf("deleted") !== -1, JSON.stringify(r.conflicts[0].fields));
}

/* M17 — tag counts are ranked and ignore tombstones */
{
  const recs = [
    N.newRecord({ title: "a", tags: "x, y" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "b", tags: "x" }, { id: "r-2", clock: FIXED }),
    N.newRecord({ title: "c", tags: "x, z" }, { id: "r-3", clock: FIXED }),
    N.remove(N.newRecord({ title: "d", tags: "z, z2" }, { id: "r-4", clock: FIXED }), FIXED)
  ];
  const c = N.tagCounts(recs);
  eq("M17 ranked by count", c.map(x => x.tag), ["x", "y", "z"]);
  eq("M17 counts are right", c[0].count, 3);
  eq("M17 tombstones do not count", c.filter(x => x.tag === "z2"), []);
}

/* M18 — one patch, many records, nothing else touched */
{
  const recs = [
    N.newRecord({ title: "a", folder: "notes" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "b", folder: "notes" }, { id: "r-2", clock: FIXED }),
    N.newRecord({ title: "c", folder: "notes" }, { id: "r-3", clock: FIXED })
  ];
  const later = () => new Date("2026-11-29T00:00:00.000Z");
  const out = N.applyToMany(recs, ["r-1", "r-3"], { folder: "finance" }, later);
  eq("M18 only the chosen ids", out.map(r => r.id), ["r-1", "r-3"]);
  eq("M18 the patch applied", out.map(r => r.folder), ["finance", "finance"]);
  eq("M18 the caller's array is untouched", recs.map(r => r.folder), ["notes", "notes", "notes"]);
  eq("M18 ids survive", out[0].id, "r-1");
  eq("M18 an unknown id is ignored", N.applyToMany(recs, ["nope"], { folder: "finance" }, later).length, 0);
  eq("M18 a tombstone is ignored",
    N.applyToMany([N.remove(recs[0], FIXED)], ["r-1"], { folder: "finance" }, later).length, 0);
}

/* M19 — retag adds, removes and never duplicates */
{
  const recs = [
    N.newRecord({ title: "a", tags: "x, y" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "b", tags: "x" }, { id: "r-2", clock: FIXED })
  ];
  eq("M19 adds to many", N.retag(recs, ["r-1", "r-2"], "z", {}, FIXED).map(r => r.tags),
    [["x", "y", "z"], ["x", "z"]]);
  eq("M19 removes", N.retag(recs, ["r-1"], "x", { remove: true }, FIXED)[0].tags, ["y"]);
  eq("M19 no duplicate", N.retag(recs, ["r-2"], "x", {}, FIXED)[0].tags, ["x"]);
  eq("M19 an empty tag is refused", N.retag(recs, ["r-1"], "  ", {}, FIXED).length, 0);
  eq("M19 the tag is cleaned", N.retag(recs, ["r-2"], "#Big  Tag", {}, FIXED)[0].tags, ["x", "big", "tag"]);
}

/* M20 — renaming a tag moves every record and folds into one already in use */
{
  const recs = [
    N.newRecord({ title: "a", tags: "sugar, log" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "b", tags: "sugar" }, { id: "r-2", clock: FIXED }),
    N.newRecord({ title: "c", tags: "bp" }, { id: "r-3", clock: FIXED }),
    N.remove(N.newRecord({ title: "d", tags: "sugar" }, { id: "r-4", clock: FIXED }), FIXED)
  ];
  const out = N.renameTag(recs, "sugar", "glucose", FIXED);
  eq("M20 two live records changed", out.map(r => r.id), ["r-1", "r-2"]);
  eq("M20 the old tag is gone", out.map(r => r.tags.join(",")), ["log,glucose", "glucose"]);
  eq("M20 a tombstone is left alone", N.renameTag(recs, "sugar", "x", FIXED).length, 2);
  eq("M20 folding into an existing tag does not duplicate",
    N.renameTag(recs, "sugar", "log", FIXED)[0].tags, ["log"]);
  eq("M20 renaming to itself changes nothing", N.renameTag(recs, "sugar", "sugar", FIXED).length, 0);
  eq("M20 an empty target is refused", N.renameTag(recs, "sugar", "  ", FIXED).length, 0);
  eq("M20 the caller's array is untouched", recs[0].tags, ["sugar", "log"]);
}

/* M21 — attachments: metadata on the record, with limits that are refused early */
{
  const rec = N.newRecord({ title: "Photo note" }, { id: "r-1", clock: FIXED });
  const one = N.attach(rec, { name: "shot.jpg", type: "image/jpeg", size: 2048 }, { clock: FIXED });
  ok("M21 a file attaches", one.ok, JSON.stringify(one.error));
  eq("M21 the metadata is on the record", one.record.files.length, 1);
  eq("M21 the name is kept", one.record.files[0].name, "shot.jpg");
  eq("M21 the type is kept", one.record.files[0].type, "image/jpeg");
  eq("M21 the caller's record is untouched", rec.files, undefined);
  ok("M21 an id is given", /^f-/.test(one.record.files[0].id), one.record.files[0].id);

  ok("M21 a file over the cap is refused", !N.attach(rec, { name: "big.bin", size: N.MAX_FILE_BYTES + 1 }).ok);
  ok("M21 an empty file is refused", !N.attach(rec, { name: "zero.bin", size: 0 }).ok);

  let many = rec;
  for (let i = 0; i < N.MAX_FILES; i++) many = N.attach(many, { name: "f" + i + ".txt", size: 10 }).record;
  const over = N.attach(many, { name: "one-too-many.txt", size: 10 });
  ok("M21 the count is capped", !over.ok && over.error === "too many files", over.error);

  const gone = N.detach(one.record, one.record.files[0].id, FIXED);
  ok("M21 detaching removes it", gone.ok && gone.record.files.length === 0);
  ok("M21 detaching something absent is refused", !N.detach(one.record, "f-nope").ok);
  eq("M21 the ids a vault refers to", N.fileIds([one.record, rec]).length, 1);
}

/* M22 — a record that arrives keeps everything this model does not own */
{
  const mine = N.newRecord({ title: "Photo note", body: "text" }, { id: "r-1", clock: FIXED });
  const incoming = {
    ...mine,
    files: [{ id: "f-1", name: "a.png", type: "image/png", size: 9 }],
    tx: { amount: 45000, from: "bank", to: "expense", date: "2026-11-01" },
    severity: 4,
    srs: { reps: 2, ease: 2.5 },
    by: "dev-abc"
  };

  const fresh = N.reconcile([incoming], []).fresh[0];
  eq("M22 attachments survive reconcile", fresh.files.length, 1);
  ok("M22 a transaction survives reconcile", !!fresh.tx && fresh.tx.amount === 45000, JSON.stringify(fresh.tx));
  eq("M22 a health severity survives reconcile", fresh.severity, 4);
  ok("M22 a card schedule survives reconcile", !!fresh.srs, JSON.stringify(fresh.srs));
  eq("M22 the device that wrote it survives reconcile", fresh.by, "dev-abc");

  const imported = N.importJSON(JSON.stringify({ records: [incoming] }), []).added[0];
  ok("M22 the same is true of an import", !!imported.files && !!imported.tx && imported.severity === 4 && imported.by === "dev-abc",
    JSON.stringify({ files: !!imported.files, tx: !!imported.tx, sev: imported.severity, by: imported.by }));

  /* the core fields are still this model's, not the file's */
  const junk = N.reconcile([{ ...incoming, folder: "nowhere", title: "" }], []).invalid;
  eq("M22 a bad folder is still refused", junk.length, 1);

  /* and a tombstone still erases the text */
  const dead = N.reconcile([{ ...incoming, deleted: true, deletedAt: "2026-11-28T00:00:00Z" }], []).fresh[0];
  eq("M22 a deletion still clears the body", dead.body, "");
}

/* M23 — version vectors tell a branch from a later edit */
{
  const F = () => new Date("2026-11-28T06:00:00Z");
  const base = () => N.newRecord({ title: "x", body: "v0" }, { id: "r-1", clock: F });

  eq("M23 equal vectors", N.compareVV({ a: 1 }, { a: 1 }), "equal");
  eq("M23 one side ahead", N.compareVV({ a: 2 }, { a: 1 }), "dominates");
  eq("M23 and the other way", N.compareVV({ a: 1 }, { a: 2 }), "dominated");
  eq("M23 a genuine branch", N.compareVV({ a: 2, b: 1 }, { a: 1, b: 2 }), "concurrent");
  eq("M23 a device the other has never seen", N.compareVV({ a: 1, b: 1 }, { a: 1 }), "dominates");
  eq("M23 empty against empty", N.compareVV({}, {}), "equal");

  const once = N.stamp(base(), "devA", F);
  eq("M23 a write increments its own counter", once.vv, { devA: 1 });
  eq("M23 and again", N.stamp(once, "devA", F).vv, { devA: 2 });
  eq("M23 another device adds its own", N.stamp(once, "devB", F).vv, { devA: 1, devB: 1 });
  eq("M23 the original is untouched", base().vv, undefined);

  /* a later edit on the other device is not a conflict */
  const mine = N.stamp(base(), "devA", F);
  const later = N.stamp(N.stamp(N.newRecord({ title: "x", body: "edited" }, { id: "r-1", clock: F }), "devA", F), "devB", F);
  const r1 = N.reconcile([later], [mine]);
  eq("M23 a version that dominates is applied, not asked about", r1.updated.length, 1);
  eq("M23 with no conflict raised", r1.conflicts.length, 0);

  const r2 = N.reconcile([mine], [later]);
  eq("M23 a version already known is ignored", r2.identical.length, 1);
  eq("M23 with no conflict either", r2.conflicts.length, 0);

  /* two devices editing independently is a conflict */
  const aEdit = N.stamp(N.newRecord({ title: "x", body: "A" }, { id: "r-1", clock: F }), "devA", F);
  const bEdit = N.stamp(N.newRecord({ title: "x", body: "B" }, { id: "r-1", clock: F }), "devB", F);
  const r3 = N.reconcile([bEdit], [aEdit]);
  eq("M23 a branch is a conflict", r3.conflicts.length, 1);
  eq("M23 with both copies kept", [r3.conflicts[0].local.body, r3.conflicts[0].remote.body], ["A", "B"]);

  /* records written before vectors existed still work, the old way */
  const oldLocal = N.newRecord({ title: "x", body: "old local" }, { id: "r-2", clock: F });
  const oldRemote = N.newRecord({ title: "x", body: "old remote" }, { id: "r-2", clock: F });
  oldRemote.updated = "2026-11-29T00:00:00.000Z";
  eq("M23 without vectors the old rule still applies", N.reconcile([oldRemote], [oldLocal]).conflicts.length, 1);
}

/* M24 — renaming rewrites the links that pointed at the old title */
{
  const recs = [
    { ...N.newRecord({ title: "Sugar log", body: "the log" }, { id: "a", clock: FIXED }), folder: "notes" },
    { ...N.newRecord({ title: "Reading list", body: "see [[Sugar log]] and [[Sugar log|the log]]" }, { id: "b", clock: FIXED }), folder: "notes" },
    { ...N.newRecord({ title: "Other", body: "[[sugar LOG]] here" }, { id: "c", clock: FIXED }), folder: "notes" },
    { ...N.newRecord({ title: "Untouched", body: "[[Something else]]" }, { id: "d", clock: FIXED }), folder: "notes" }
  ];
  const r = N.rename(recs, "a", "Glucose log", FIXED);
  ok("M24 the rename succeeds", r.ok, r.error);
  eq("M24 the record is renamed", r.records[0].title, "Glucose log");
  eq("M24 two records had links", r.links, 2);
  eq("M24 a plain link is rewritten", r.records[1].body, "see [[Glucose log]] and [[Glucose log|the log]]");
  eq("M24 a label is kept", r.records[1].body.indexOf("|the log]]") !== -1, true);
  eq("M24 a link in another case is rewritten", r.records[2].body, "[[Glucose log]] here");
  eq("M24 an unrelated record is untouched", r.records[3].body, "[[Something else]]");
  eq("M24 the caller's list is untouched", recs[1].body, "see [[Sugar log]] and [[Sugar log|the log]]");

  const sealed = [{ ...N.newRecord({ title: "Sugar log", body: "" }, { id: "a", clock: FIXED }), folder: "notes" },
                  { ...N.newRecord({ title: "Hidden", body: "x" }, { id: "b", clock: FIXED }), folder: "notes", sealed: true, cipher: "abc" }];
  sealed[1].body = "[[Sugar log]]";
  const s2 = N.rename(sealed, "a", "Glucose log", FIXED);
  eq("M24 a sealed record is not rewritten", s2.records[1].body, "[[Sugar log]]");
  eq("M24 and is not counted", s2.links, 0);

  eq("M24 renaming to the same title changes nothing", N.rename(recs, "a", "Sugar log", FIXED).links, 0);
  ok("M24 an empty title is refused", !N.rename(recs, "a", "  ", FIXED).ok);
  ok("M24 an unknown record is refused", !N.rename(recs, "nope", "X", FIXED).ok);

  eq("M24 renameLinks rewrites one link", N.renameLinks("a [[Old]] b", "Old", "New"), "a [[New]] b");
  eq("M24 and leaves a different one", N.renameLinks("a [[Other]] b", "Old", "New"), null);
  eq("M24 a link inside a sentence keeps the sentence", N.renameLinks("see [[Old]] for more", "Old", "New"), "see [[New]] for more");
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi record model — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach(f => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
