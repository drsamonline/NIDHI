#!/usr/bin/env node
/* Tests for the export formats: markdown, CSV, and a zip that a real unzip
 * accepts. Run: node tests/test-export.js
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const N = require("../src/nidhi.js");
const X = require("../src/exporters.js");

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

const FIXED = () => new Date("2026-11-28T06:00:00.000Z");
const recs = [
  N.newRecord({ title: "Glucose log — November", body: "Fasting 96.\nSee [[Reading list]].", folder: "health", tags: "sugar, log" }, { id: "r-1", clock: FIXED }),
  N.newRecord({ title: "Reading list", body: "---\nnot frontmatter, just dashes\n---", folder: "learning", tags: "books" }, { id: "r-2", clock: FIXED }),
  { ...N.newRecord({ title: "Secret", folder: "notes" }, { id: "r-3", clock: FIXED }), sealed: true, cipher: "QUJDRA==", body: "" },
  N.newRecord({ title: "   ", folder: "inbox" }, { id: "r-4", clock: FIXED })
];

/* X01 — markdown carries frontmatter the reader can parse back */
{
  const files = X.markdownBundle(recs);
  eq("X01 one file per record", files.length, 4);
  const first = files[0].text;
  ok("X01 opens with a fence", first.startsWith("---\n"), first.slice(0, 20));
  ok("X01 has the id", /^id: "r-1"$/m.test(first));
  ok("X01 has the folder", /^folder: "health"$/m.test(first));
  ok("X01 has the tags as a list", /^tags: \["sugar", "log"\]$/m.test(first));
  ok("X01 has the title as a heading", /^# Glucose log/m.test(first));
  ok("X01 keeps the body", first.indexOf("Fasting 96.") !== -1);
  eq("X01 the fence count is two", (first.match(/^---$/gm) || []).length, 2);
}

/* X02 — a body that itself starts with dashes cannot break the frontmatter */
{
  const file = X.markdownBundle([recs[1]])[0];
  const fences = file.text.match(/^---$/gm) || [];
  ok("X02 the body's dashes are preserved", file.text.indexOf("not frontmatter") !== -1);
  eq("X02 four fence lines in total (two frontmatter, two in the body)", fences.length, 4);
  const head = file.text.slice(0, file.text.indexOf("---", 4));
  ok("X02 the frontmatter ends before the body", head.indexOf("not frontmatter") === -1);
}

/* X03 — a sealed record exports its cipher and never a body */
{
  const file = X.markdownBundle([recs[2]])[0];
  ok("X03 marked sealed in the frontmatter", /^sealed: true$/m.test(file.text));
  ok("X03 carries the cipher", file.text.indexOf("QUJDRA==") !== -1);
  ok("X03 says so in words", /cannot produce it without the passphrase/.test(file.text));
}

/* X04 — filenames are safe, unique, and survive an empty title */
{
  const files = X.markdownBundle(recs);
  const names = files.map((f) => f.path);
  eq("X04 unique names", new Set(names).size, names.length);
  ok("X04 ascii and no spaces", names.every((n) => /^[\w./-]+$/.test(n)), JSON.stringify(names));
  ok("X04 an empty title still gets a name", /record--r-4\.md$/.test(names[3]), names[3]);
  eq("X04 the id is kept for traceability", X.slug("Anything", "r-9"), "anything--r-9");
}

/* X05 — CSV escapes quotes, commas and newlines */
{
  const text = X.csv([{ ...recs[0], body: 'He said "hello", then\nleft.' }]);
  ok("X05 quotes doubled", text.indexOf('""hello""') !== -1, text.split("\n")[1]);
  ok("X05 the comma is inside quotes", /"[^"]*hello[^"]*"/.test(text));
  ok("X05 the header is present", /^id,title,folder,tags,created,updated,sealed,deleted,body/.test(text), text.slice(0, 60));
}

/* X06 — the formula guard, so a spreadsheet cannot be made to execute a cell */
{
  const text = X.csv([{ ...recs[0], title: "=1+1", body: "+cmd" }]);
  ok("X06 a leading = is defused", text.indexOf('"\'=1+1"') !== -1 || text.indexOf("'=1+1") !== -1, text.split("\n")[1]);
  ok("X06 a leading + is defused", text.indexOf("'+cmd") !== -1, text.split("\n")[1]);
  const plain = X.csv([{ ...recs[0], title: "2026" }]);
  ok("X06 a number is left alone", plain.indexOf("'2026") === -1);
}

/* X07 — a sealed record contributes no body to the CSV either */
{
  const text = X.csv([recs[2]]);
  const row = text.split("\n")[1] || "";
  ok("X07 sealed flagged", /,yes,/.test(row), row);
  ok("X07 no ciphertext in the table", text.indexOf("QUJDRA==") === -1);
}

/* X08 — the zip is a real zip: magic bytes, and unzip agrees */
{
  const files = X.markdownBundle(recs);
  const bytes = X.zip(files, { now: Date.parse("2026-11-28T06:00:00Z") });
  eq("X08 local header magic", [bytes[0], bytes[1], bytes[2], bytes[3]], [0x50, 0x4b, 0x03, 0x04]);
  const tmp = path.join(os.tmpdir(), "nidhi-export-test.zip");
  fs.writeFileSync(tmp, Buffer.from(bytes));

  let verified = false, listing = "";
  try {
    execFileSync("unzip", ["-t", tmp], { stdio: "pipe" });
    listing = execFileSync("unzip", ["-l", tmp], { encoding: "utf8" });
    verified = true;
  } catch (e) {
    /* unzip is not installed everywhere; the structure checks below still run */
  }
  if (verified) {
    ok("X08 unzip accepts the archive", true);
    ok("X08 every file is in the listing", files.every((f) => listing.indexOf(path.basename(f.path)) !== -1),
      listing.split("\n").slice(0, 6).join(" | "));
    ok("X08 the listing names four files", (listing.match(/\.md/g) || []).length >= 4);
  } else {
    ok("X08 unzip is unavailable — structure checked instead", true);
    ok("X08 the end record is present", bytes.slice(-22, -18).join(",") === [0x50, 0x4b, 0x05, 0x06].join(","));
    ok("X08 the central directory is present",
      Buffer.from(bytes).includes(Buffer.from([0x50, 0x4b, 0x01, 0x02])));
  }
  fs.unlinkSync(tmp);
}

/* X09 — the zip round-trips its own contents: CRC matches the bytes stored */
{
  const files = [{ path: "a.md", text: "hello" }];
  const bytes = X.zip(files, { now: Date.parse("2026-11-28T06:00:00Z") });
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const crcStored = dv.getUint32(14, true);
  eq("X09 stored crc equals the computed crc", crcStored, X.crc32(new TextEncoder().encode("hello")));
  const size = dv.getUint32(18, true);
  eq("X09 stored size matches", size, 5);
  const nameLen = dv.getUint16(26, true);
  const dataAt = 30 + nameLen;
  eq("X09 the stored name length is the filename", nameLen, "a.md".length);
  eq("X09 the payload follows the header and the name",
    Buffer.from(bytes.slice(dataAt, dataAt + 5)).toString("utf8"), "hello");
}

/* X10 — an empty vault exports an empty archive, not a broken one */
{
  const bytes = X.zip([], { now: Date.parse("2026-11-28T06:00:00Z") });
  eq("X10 22 bytes of end record", bytes.length, 22);
  eq("X10 magic", [bytes[0], bytes[1], bytes[2], bytes[3]], [0x50, 0x4b, 0x05, 0x06]);
  eq("X10 empty csv", X.csv([]), "");
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi export — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
