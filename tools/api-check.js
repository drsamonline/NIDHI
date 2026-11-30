#!/usr/bin/env node
/* Does every exported function say what it does?
 *
 * A module in src/ ends with a return block naming what it exports. This reads that
 * block and checks that each exported function has a doc comment immediately above
 * its definition. It is a blunt check — it does not judge whether the comment is
 * any good — but it stops the exports drifting away from their documentation, which
 * is what actually happens.
 *
 *   node tools/api-check.js           report
 *   node tools/api-check.js --list    also name what is missing
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const SRC = path.resolve(__dirname, "..", "src");
const list = process.argv.includes("--list");
const forceList = process.argv.includes("--list-all");

/* Names the module exports, from `return { ... };` at the end. */
function exportedNames(source) {
  const at = source.lastIndexOf("return {");
  if (at === -1) return [];
  const tail = source.slice(at);
  const end = tail.indexOf("\n  };");
  const block = end === -1 ? tail : tail.slice(0, end);
  const names = [];
  const re = /^\s{4}([A-Za-z_$][\w$]*)\s*:/gm;
  let m;
  while ((m = re.exec(block)) !== null) names.push(m[1]);
  return names;
}

/* Is there a doc comment directly above `function name(`? */
function documented(source, name) {
  const re = new RegExp("function\\s+" + name.replace(/\$/g, "\\$") + "\\s*\\(");
  const m = re.exec(source);
  if (!m) return null;                       /* not a function: a value export */
  const before = source.slice(Math.max(0, m.index - 600), m.index);
  const trimmed = before.replace(/\s+$/, "");
  return /\/\*\*[\s\S]*?\*\/$/.test(trimmed);
}

const files = fs.readdirSync(SRC).filter((f) => f.endsWith(".js")).sort();
let total = 0, missing = [];

files.forEach((file) => {
  const source = fs.readFileSync(path.join(SRC, file), "utf8");
  const names = exportedNames(source);
  const gaps = [];
  names.forEach((name) => {
    const state = documented(source, name);
    if (state === false) gaps.push(name);
    if (state !== null) total++;
  });
  if (gaps.length) missing.push({ file, gaps });
});

/* A ratchet, not a wall: the count may only go down. Writing a hundred comments in
   one go would produce a hundred sentences that say nothing, which is worse than an
   honest gap. The baseline lives beside the code and moves down as modules are
   documented. */
const BASE = path.resolve(__dirname, "..", "docs", "API-BASELINE.json");

const count = missing.reduce((a, x) => a + x.gaps.length, 0);
const update = process.argv.includes("--update");
let baseline = null;
try { baseline = JSON.parse(fs.readFileSync(BASE, "utf8")).undocumented; } catch (e) { baseline = null; }

if (update) {
  fs.mkdirSync(path.dirname(BASE), { recursive: true });
  fs.writeFileSync(BASE, JSON.stringify({
    undocumented: count, documented: total, checked: new Date().toISOString().slice(0, 10)
  }, null, 2) + "\n");
  console.log("baseline set to " + count + " undocumented of " + (total + count));
  process.exit(0);
}

if (!count) {
  console.log("every exported function has a doc comment (" + total + " functions)");
  process.exit(0);
}
if (baseline != null && count <= baseline && !forceList) {
  console.log(count + " undocumented of " + (total + count) + ", at or below the baseline of " + baseline);
  process.exit(0);
}
console.log(count + " of " + (total + count) + " exported functions have no doc comment" +
  (baseline != null ? " (baseline " + baseline + ")" : "") + ":");
missing.forEach((x) => {
  console.log("  " + x.file + ": " + (list || forceList ? x.gaps.join(", ") : x.gaps.length + " missing"));
});
process.exit(1);
