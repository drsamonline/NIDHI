#!/usr/bin/env node
/* Tests for the clinician summary: what goes in, what must not, and the warning
 * that has to stay.
 * Run: node tests/test-clinician.js
 */
"use strict";
const C = require("../src/clinician.js");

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
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b)); }

const mk = (d, sev, title, body, extra) => Object.assign({
  folder: "health", title, body: body || "", created: d + "T06:00:00Z", severity: sev, tags: ["headache"]
}, extra || {});

/* R01 — the entries, in order */
{
  const e = C.entries([
    mk("2026-11-05", 2, "Better", ""),
    mk("2026-11-01", 3, "Headache", "worse at night"),
    { folder: "notes", title: "not health", created: "2026-11-02T00:00:00Z" },
    mk("2026-11-03", 4, "Gone", "", { deleted: true })
  ]);
  eq("R01 only health entries", e.length, 2);
  eq("R01 in date order", e.map(x => x.date), ["2026-11-01", "2026-11-05"]);
  eq("R01 a deleted record is left out", e.some(x => x.title === "Gone"), false);
  eq("R01 the severity is kept", e[0].severity, 3);
  eq("R01 the body is kept", e[0].body, "worse at night");
  eq("R01 a missing severity is null, not zero", C.entries([mk("2026-11-01", undefined, "x")])[0].severity, null);
  eq("R01 a severity over five is clamped", C.entries([mk("2026-11-01", 9, "x")])[0].severity, 5);
}

/* R02 — a sealed record does not leak its text */
{
  const sealed = C.entries([mk("2026-11-01", 3, "Private", "the text", { sealed: true, cipher: "abc" })])[0];
  eq("R02 the entry is listed", sealed.title, "Private");
  eq("R02 but the text is not", sealed.body, "");
  ok("R02 and it says so", sealed.sealed === true);

  const html = C.report([mk("2026-11-01", 3, "Private", "the text", { sealed: true })]);
  ok("R02 the ciphertext is not in the page", html.indexOf("the text") === -1);
  ok("R02 the page says it is sealed", /sealed/.test(html));
}

/* R02b — the vault's own syntax does not reach the page */
{
  const e = C.entries([mk("2026-11-01", 3, "See [[Reading list]]", "as in [[Sugar log|the log]]")])[0];
  eq("R02b a wiki link in the title loses its brackets", e.title, "See Reading list");
  eq("R02b and in the body, keeping the label", e.body, "as in the log");
  const html = C.report([mk("2026-11-01", 3, "See [[Reading list]]", "")]);
  ok("R02b no double brackets reach the page", html.indexOf("[[") === -1);
}

/* R03 — the page, and the warning that must never go */
{
  const html = C.report([mk("2026-11-01", 3, "Headache", "worse at night")], { name: "S. Momin" });
  ok("R03 it is a whole document", /^<!doctype html>/i.test(html) && /<\/html>$/.test(html));
  ok("R03 with a title", /<title>/.test(html));
  ok("R03 the name is on it", /S\. Momin/.test(html));
  ok("R03 the date range is stated", /2026-11-01 to 2026-11-01/.test(html));
  ok("R03 the entry is in the table", /Headache/.test(html));
  ok("R03 with its severity", /3\/5/.test(html));
  ok("R03 and its text", /worse at night/.test(html));

  ok("R03 the disclaimer is present", html.indexOf(C.DISCLAIMER) !== -1 || /not a diagnosis/.test(html));
  ok("R03 it says it is not medical advice", /not medical advice/.test(html));
  ok("R03 it explains the severity scale", /1 \(mild\) to 5 \(severe\)/.test(html));
  ok("R03 it says nobody verified it", /verified by anyone other than the person/.test(html));

  ok("R03 no scripts", !/<script/i.test(html));
  ok("R03 no external resources", !/(src|href)=["']https?:/i.test(html));
  ok("R03 and it prints", /@media print/.test(html));
}

/* R04 — the page is escaped, because a record is user text */
{
  const nasty = C.report([mk("2026-11-01", 3, '<script>alert(1)</script>', '<img onerror=x>')]);
  ok("R04 a script tag in a title is escaped", nasty.indexOf("<script>alert") === -1);
  ok("R04 a tag in the body is escaped", nasty.indexOf("<img onerror") === -1);
  ok("R04 and the text is still readable", /&lt;script&gt;/.test(nasty));

  const quotes = C.report([mk("2026-11-01", 3, 'He said "hi" & left', "")]);
  ok("R04 quotes and ampersands are escaped", /&quot;hi&quot; &amp; left/.test(quotes));

  const named = C.report([mk("2026-11-01", 3, "x", "")], { name: '<b>bold</b>' });
  ok("R04 the name is escaped too", named.indexOf("<b>bold</b>") === -1);
}

/* R05 — an empty vault still produces an honest page */
{
  const html = C.report([]);
  ok("R05 an empty report is still a document", /^<!doctype html>/i.test(html));
  ok("R05 it says there is nothing", /No health entries/.test(html));
  ok("R05 and still carries the disclaimer", /not a diagnosis/.test(html));
  ok("R05 with no average to report", !/average severity/.test(html));
  ok("R05 and no date range", !/ to /.test(html.match(/<p class="meta">[^<]*/)[0]));

  const one = C.report([mk("2026-11-01", 3, "Only", "")]);
  ok("R05 one entry is singular", /1 entry\b/.test(one), one.match(/<p class="meta">[^<]*/)[0]);
}

/* R06 — the summary of the summary is right */
{
  const html = C.report([
    mk("2026-11-01", 4, "a", ""),
    mk("2026-11-02", 2, "b", ""),
    mk("2026-11-03", undefined, "c", "")
  ], { today: "2026-11-29" });
  ok("R06 the average ignores entries with no severity", /average severity 3\.0\/5/.test(html),
     html.match(/average severity [^ ]*/)[0]);
  ok("R06 the generated date is the one given", /generated 2026-11-29/.test(html));
  ok("R06 an entry with no severity shows a dash", /<td class="s">—<\/td>/.test(html));
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi clinician — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
