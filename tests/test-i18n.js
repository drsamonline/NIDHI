#!/usr/bin/env node
/* Translation coverage.
 *
 * The app ships three languages. This test is what stops that from being a
 * claim about the folder names and nothing else: every user-visible sentence
 * lives in src/strings.js, and a literal that creeps back into a display sink
 * fails here.
 *
 * Run: node tests/test-i18n.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const S = require("../src/strings.js");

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

const APP = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
const HTML = fs.readFileSync(path.join(__dirname, "..", "play", "index.html"), "utf8");

const enKeys = Object.keys(S.en).sort();
const langs = ["en", "hi", "gu"];

/* I01 — the dictionary exists and is not a stub */
ok("I01 the dictionary has real content", enKeys.length >= 150, enKeys.length + " keys");

/* I02 — every language has exactly the same keys */
langs.forEach((l) => {
  const keys = Object.keys(S[l]).sort();
  const missing = enKeys.filter((k) => !(k in S[l]));
  const extra = keys.filter((k) => !(k in S.en));
  ok("I02 " + l + " has every key", missing.length === 0, "missing: " + missing.join(", "));
  ok("I02 " + l + " has no unknown key", extra.length === 0, "extra: " + extra.join(", "));
});

/* I03 — nothing is left empty or untranslated */
["hi", "gu"].forEach((l) => {
  const empty = enKeys.filter((k) => !String(S[l][k] || "").trim());
  ok("I03 " + l + " has no empty string", empty.length === 0, empty.join(", "));
  const copied = enKeys.filter((k) => S[l][k] === S.en[k]);
  ok("I03 " + l + " translates every string", copied.length === 0, "identical to English: " + copied.join(", "));
});

/* I04 — placeholders survive translation */
{
  const holders = (str) => (String(str).match(/\{[a-z]+\}/g) || []).sort().join(",");
  const broken = enKeys.filter((k) => ["hi", "gu"].some((l) => holders(S[l][k]) !== holders(S.en[k])));
  ok("I04 placeholders match across languages", broken.length === 0,
    broken.map((k) => k + " en[" + holders(S.en[k]) + "]").join(", "));
}

/* I05 — no sentence is hardcoded into a display sink in app.js */
{
  const sinks = [
    /say\(\s*"/g,
    /textContent\s*=\s*"[^"]/g,
    /placeholder\s*=\s*"/g,
    /confirm\(\s*"/g,
    /prompt\(\s*"/g
  ];
  const offenders = [];
  const lines = APP.split("\n");
  lines.forEach((line, i) => {
    sinks.forEach((re) => {
      re.lastIndex = 0;
      if (re.test(line)) offenders.push((i + 1) + ": " + line.trim().slice(0, 90));
    });
  });
  ok("I05 no hardcoded string in a display sink", offenders.length === 0, offenders.join(" | "));
}

/* I06 — every key in the dictionary is actually used */
{
  const unused = enKeys.filter((k) => {
    const re = new RegExp('["\']' + k.replace(/\./g, "\\.") + '["\']');
    if (re.test(APP) || re.test(HTML)) return false;
    /* folder labels are reached through the folderKeys map, not by literal */
    const viaMap = Object.keys(S.folderKeys || {}).some((f) => S.folderKeys[f] === k);
    if (viaMap) return false;
    /* some keys are built by concatenation — "grade." + key + "Hint" — so the
       prefix is the evidence that the family is in use */
    const prefix = k.split(".").slice(0, -1).join(".");
    if (prefix && (APP.indexOf('"' + prefix + '."') !== -1 || APP.indexOf("'" + prefix + ".'") !== -1)) return false;
    return true;
  });
  ok("I06 no dead keys", unused.length === 0, unused.join(", "));
}

/* I07 — the language switcher offers every language the dictionary has */
{
  const opts = (HTML.match(/<option value="(en|hi|gu)"/g) || []).map((m) => m.slice(-3, -1));
  eq("I07 the switcher lists every language", opts.sort(), langs.slice().sort());
}

/* I08 — the folder labels are translated, not just the folder names */
{
  const mapped = Object.keys(S.folderKeys || {});
  eq("I08 every folder has a label key", mapped.sort(), ["finance", "health", "inbox", "learning", "notes", "relationships"]);
  const missing = mapped.filter((f) => !(S.folderKeys[f] in S.en));
  ok("I08 every folder key exists", missing.length === 0, missing.join(", "));
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi i18n — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
