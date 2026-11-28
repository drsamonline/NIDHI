#!/usr/bin/env node
/* Tests for filing suggestions. No browser, no storage, no network.
 * Run: node tests/test-suggest.js
 */
"use strict";
const N = require("../src/nidhi.js");
const S = require("../src/suggest.js");
const ML = require("../kits/ml-kit.js");

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail) { if (cond) { pass++; return; } fail++; failures.push(name + (detail ? " — " + detail : "")); }
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b)); }

const FIXED = () => new Date("2026-11-28T06:00:00.000Z");
const corpus = [
  N.newRecord({ title: "Glucose log November", body: "fasting sugar 96, post meal 128, walked after dinner", folder: "health", tags: "sugar" }, { id: "r-h1", clock: FIXED }),
  N.newRecord({ title: "Blood pressure", body: "morning reading 120 over 80, pulse 68", folder: "health", tags: "bp" }, { id: "r-h2", clock: FIXED }),
  N.newRecord({ title: "Household budget", body: "transport spend up four hundred rupees this month", folder: "finance", tags: "money" }, { id: "r-f1", clock: FIXED }),
  N.newRecord({ title: "Reading list", body: "books to read next, two on statistics", folder: "learning", tags: "books" }, { id: "r-l1", clock: FIXED })
];

/* S01 — a health-shaped draft lands in health */
{
  const r = S.suggest({ title: "Fasting sugar readings", body: "fasting sugar 102, post meal 140 after dinner walk" }, corpus, { ml: ML });
  eq("S01 folder is health", r.folder, "health");
  ok("S01 has confidence", r.folderConfidence > 0, "confidence " + r.folderConfidence);
  ok("S01 cites a basis record", r.basis.length > 0);
  ok("S01 basis names a health record", r.basis.every(b => b.folder === "health"), JSON.stringify(r.basis));
}

/* S02 — a finance-shaped draft lands in finance */
{
  const r = S.suggest({ title: "Transport spend", body: "bus and auto fares, spend up this month" }, corpus, { ml: ML });
  eq("S02 folder is finance", r.folder, "finance");
}

/* S03 — an empty vault suggests nothing but still returns a valid folder */
{
  const r = S.suggest({ title: "First note", body: "something entirely new" }, [], { ml: ML });
  eq("S03 folder defaults to inbox", r.folder, "inbox");
  eq("S03 no basis", r.basis, []);
  ok("S03 says why", r.reason.length > 0);
}

/* S04 — tags reuse the vault's existing vocabulary */
{
  const r = S.suggest({ title: "Sugar note", body: "sugar was 98 this morning" }, corpus, { ml: ML });
  ok("S04 reuses the existing sugar tag", r.tags.indexOf("sugar") !== -1, JSON.stringify(r.tags));
}

/* S05 — a folder outside the allowed list is never returned */
{
  const odd = [N.newRecord({ title: "weird", body: "sugar sugar sugar", folder: "notes" }, { id: "r-x", clock: FIXED })];
  odd[0].folder = "not-a-folder";                     /* force a bad label in */
  const r = S.suggest({ title: "sugar", body: "sugar readings" }, odd, { ml: ML });
  ok("S05 folder is always allowed", S.FOLDERS.indexOf(r.folder) !== -1, r.folder);
}

/* S06 — deterministic: same input, same output */
{
  const a = S.suggest({ title: "Fasting sugar", body: "sugar 100 after dinner" }, corpus, { ml: ML });
  const b = S.suggest({ title: "Fasting sugar", body: "sugar 100 after dinner" }, corpus, { ml: ML });
  eq("S06 same folder twice", a.folder, b.folder);
  eq("S06 same tags twice", a.tags, b.tags);
}

/* S07 — tags are capped and never stopwords */
{
  const r = S.suggest({ title: "the and of a an", body: "the and of a an is are was were to for with by" }, corpus, { ml: ML });
  ok("S07 no stopword tags", r.tags.every(t => !["the", "and", "of", "is", "are"].includes(t)), JSON.stringify(r.tags));
  ok("S07 tag count capped", r.tags.length <= 5);
}

/* S08 — deleted records are not used as evidence */
{
  const withGone = corpus.concat([N.remove(N.newRecord({ title: "Gone", body: "sugar sugar", folder: "finance" }, { id: "r-g", clock: FIXED }))]);
  const r = S.suggest({ title: "Fasting sugar", body: "sugar 100 after dinner" }, withGone, { ml: ML });
  ok("S08 tombstone not cited", r.basis.every(b => b.title !== "Gone"), JSON.stringify(r.basis));
}

/* S09 — sealed records are never read for their text */
{
  const sealed = { ...N.newRecord({ title: "Secret" }, { id: "r-s", clock: FIXED }), sealed: true, cipher: "QUJD", body: "" };
  const r = S.suggest({ title: "Fasting sugar", body: "sugar 100" }, [sealed], { ml: ML });
  eq("S09 sealed record gives no basis", r.basis, []);
}

/* S10 — non-Latin text is reported, not silently ignored */
{
  const r = S.suggest({ title: "रक्त शर्करा", body: "सुबह की रीडिंग" }, corpus, { ml: ML });
  eq("S10 cannot suggest", r.canSuggest, false);
  ok("S10 says why", /Latin/.test(r.reason), r.reason);
  eq("S10 no tags", r.tags, []);
}

/* S11 — the model's own tags survive a round trip through the suggester */
{
  const r = S.suggest({ title: "Sugar note", body: "sugar 98" }, corpus, { ml: ML });
  eq("S11 tags are clean by the model's rules", N.cleanTags(r.tags), r.tags);
}

/* report */
console.log("nidhi filing suggestions — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach(f => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
