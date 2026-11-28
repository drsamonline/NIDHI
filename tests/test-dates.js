#!/usr/bin/env node
/* Tests for date handling: calendar-day boundaries, invalid input, locales.
 * Run: node tests/test-dates.js
 */
"use strict";
const D = require("../src/dates.js");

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

const NOON = new Date("2026-11-28T12:00:00.000Z");

/* D01 — today, yesterday, and the boundary that gets it wrong */
{
  eq("D01 the same day is today", D.describe("2026-11-28T01:00:00.000Z", NOON).kind, "today");
  eq("D01 late last night is today in local time or yesterday, never days",
    ["today", "yesterday"].includes(D.describe("2026-11-27T20:00:00.000Z", NOON).kind), true);
  const y = D.describe("2026-11-27T12:00:00.000Z", NOON);
  eq("D01 the day before is yesterday", y.kind, "yesterday");
  eq("D01 and it counts one day", y.days, 1);
}

/* D02 — older dates count calendar days, not 24-hour blocks */
{
  eq("D02 three days ago", D.describe("2026-11-25T12:00:00.000Z", NOON).days, 3);
  eq("D02 a week ago", D.describe("2026-11-21T12:00:00.000Z", NOON).days, 7);
  eq("D02 a year ago", D.describe("2025-11-28T12:00:00.000Z", NOON).days, 365);
}

/* D03 — a future timestamp is its own kind, not "days ago -2" */
{
  const f = D.describe("2026-12-05T12:00:00.000Z", NOON);
  eq("D03 future kind", f.kind, "future");
  ok("D03 future days are negative", f.days < 0, String(f.days));
}

/* D04 — junk is reported, never thrown at the view */
{
  eq("D04 empty string", D.describe("", NOON).kind, "invalid");
  eq("D04 null", D.describe(null, NOON).kind, "invalid");
  eq("D04 nonsense", D.describe("last tuesday", NOON).kind, "invalid");
  eq("D04 formatDate of junk is empty", D.formatDate("nope", "en"), "");
}

/* D05 — the locale follows the language, and formatting is not English-only */
{
  eq("D05 english locale", D.locale("en"), "en-IN");
  eq("D05 hindi locale", D.locale("hi"), "hi-IN");
  eq("D05 gujarati locale", D.locale("gu"), "gu-IN");
  eq("D05 unknown language falls back", D.locale("fr"), "en-IN");
  const en = D.formatDate("2026-11-28T12:00:00.000Z", "en");
  const hi = D.formatDate("2026-11-28T12:00:00.000Z", "hi");
  ok("D05 english date is not empty", en.length > 0, en);
  ok("D05 hindi date is not empty", hi.length > 0, hi);
  ok("D05 the two are not the same string", en !== hi, en + " / " + hi);
}

/* D06 — the short form drops the year only within this year */
{
  const thisYear = D.formatShort("2026-03-04T12:00:00.000Z", "en", NOON);
  const lastYear = D.formatShort("2025-03-04T12:00:00.000Z", "en", NOON);
  ok("D06 this year has no year", !/2026/.test(thisYear), thisYear);
  ok("D06 another year keeps it", /2025/.test(lastYear), lastYear);
}

/* D07 — date and time together, for a conflict */
{
  const s = D.formatDateTime("2026-11-28T07:20:00.000Z", "en");
  ok("D07 has a date", /\d/.test(s), s);
  ok("D07 has a time", /:|AM|PM|am|pm/.test(s), s);
  eq("D07 junk is empty", D.formatDateTime("", "en"), "");
}

/* D08 — parse accepts what the app actually stores */
{
  ok("D08 ISO string", D.parse("2026-11-28T06:00:00.000Z") instanceof Date);
  ok("D08 Date object", D.parse(new Date()) instanceof Date);
  ok("D08 epoch number", D.parse(1795000000000) instanceof Date);
  eq("D08 NaN number", D.parse(NaN), null);
  eq("D08 invalid Date object", D.parse(new Date("nope")), null);
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi dates — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
