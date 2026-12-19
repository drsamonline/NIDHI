/* test-node.js — every suite in tests/, one count.
 *
 *   node test-node.js
 *
 * The suites were written one per feature and each prints its own "N passed". Nothing ran them
 * together, so the README could not state a count and a checker had nothing to compare — the same
 * gap that made gate-kit report "states no N passed count" for this repository.
 *
 * It runs each file as a child process, sums what they report, and prints the total once. A file
 * that exits non-zero or prints no count is a failure, not a skip.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const dir = path.join(__dirname, "tests");
const files = fs.readdirSync(dir).filter((f) => /^test-.*\.js$/.test(f)).sort();

let passed = 0, failed = 0;
const problems = [];

for (const file of files) {
  const run = spawnSync(process.execPath, [path.join(dir, file)], { encoding: "utf8", timeout: 300000 });
  const output = String(run.stdout || "") + String(run.stderr || "");
  const counts = [...output.matchAll(/(\d+)\s+passed/g)].map((m) => Number(m[1]));
  const failures = [...output.matchAll(/(\d+)\s+failed/g)].map((m) => Number(m[1]));
  const last = counts.length ? counts[counts.length - 1] : null;
  if (run.status !== 0) problems.push(file + " exited " + run.status);
  if (last === null) problems.push(file + " printed no count");
  passed += last || 0;
  failed += failures.length ? failures[failures.length - 1] : 0;
}

console.log("\n  " + files.length + " file(s)");
problems.forEach((p) => console.log("  - " + p));
console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed === 0 && problems.length === 0 ? 0 : 1);
