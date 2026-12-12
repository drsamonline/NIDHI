#!/usr/bin/env node
/* Tests for reading a document into a record: the formats it converts, the ones it
 * refuses, and the two properties that make an imported record trustworthy — the
 * text is the file's own, and a refusal names its reason.
 * Run: node tests/test-ingest.js
 */
"use strict";
const I = require("../src/ingest.js");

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

/* I01 — the extension decides, not the content sniffing */
{
  eq("I01 .md is markdown", I.ext("notes.MD"), "md");
  eq("I01 no extension", I.ext("README"), "");
  eq("I01 dotted name", I.ext("report.final.v2.html"), "html");
}

/* I02 — plain text and markdown pass through unchanged: an import that reformats
   prose is an import nobody can check against the original */
{
  const r = I.read("note.md", "# Title\n\nSome **bold** text.\n");
  ok("I02 ok", r.ok);
  eq("I02 format", r.format, "md");
  eq("I02 title from the heading", r.title, "Title");
  ok("I02 body kept verbatim", r.markdown.indexOf("Some **bold** text.") !== -1);
  const t = I.read("plain.txt", "just words\n");
  eq("I02 .txt format", t.format, "txt");
  eq("I02 .txt title falls back to the first line", t.title, "just words");
}

/* I03 — HTML: structure in, chrome out */
{
  const r = I.read("page.html",
    "<h2>Head</h2><p>Some <b>bold</b> and <a href=\"https://x.test\">a link</a>.</p>" +
    "<ul><li>one</li><li>two</li></ul>" +
    "<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>" +
    "<script>alert(1)</script><style>.a{color:red}</style><nav>home</nav>");
  ok("I03 ok", r.ok);
  ok("I03 heading", r.markdown.indexOf("## Head") !== -1);
  ok("I03 bold", r.markdown.indexOf("**bold**") !== -1);
  ok("I03 link with its label", r.markdown.indexOf("[a link](https://x.test)") !== -1);
  ok("I03 list", r.markdown.indexOf("- one") !== -1 && r.markdown.indexOf("- two") !== -1);
  ok("I03 table", r.markdown.indexOf("| A | B |") !== -1 && r.markdown.indexOf("| 1 | 2 |") !== -1);
  ok("I03 script dropped", r.markdown.indexOf("alert(1)") === -1);
  ok("I03 style dropped", r.markdown.indexOf("color:red") === -1);
  ok("I03 nav dropped", r.markdown.indexOf("home") === -1);
  eq("I03 title", r.title, "Head");
}

/* I04 — an unsafe href is text, never a link: the same rule the renderer holds */
{
  const r = I.read("x.html", '<p><a href="javascript:alert(1)">bad</a></p>');
  ok("I04 no link built", r.markdown.indexOf("](") === -1);
  ok("I04 label survives as text", r.markdown.indexOf("bad") !== -1);
}

/* I05 — CSV becomes a table, and a quoted comma is one cell */
{
  const r = I.read("t.csv", 'Name,Qty\n"Rice, basmati",2\nDal,3\n');
  ok("I05 ok", r.ok);
  ok("I05 header", r.markdown.indexOf("| Name | Qty |") !== -1);
  ok("I05 quoted comma stays one cell", r.markdown.indexOf("| Rice, basmati | 2 |") !== -1);
  ok("I05 separator", r.markdown.indexOf("| --- | --- |") !== -1);
  const tsv = I.read("t.tsv", "a\tb\n1\t2\n");
  ok("I05 tsv delimiter", tsv.markdown.indexOf("| a | b |") !== -1);
  // a table has no heading to take a title from, so the file name is the honest fallback
  eq("I05 csv title falls back to the file name", I.read("sales-q3.csv", "Name,Qty\nRice,2\n").title, "sales-q3");
}

/* I06 — a pipe inside a cell must not break the table it is written into */
{
  const r = I.read("t.csv", "a,b\nx|y,2\n");
  ok("I06 pipe escaped", r.markdown.indexOf("x\\|y") !== -1);
}

/* I07 — JSON is validated, not fenced blind */
{
  const good = I.read("d.json", '{"a":1,"b":[2,3]}');
  ok("I07 fenced", good.markdown.indexOf("```json") !== -1);
  ok("I07 pretty", good.markdown.indexOf('"a": 1') !== -1);
  const bad = I.read("d.json", "{oops");
  ok("I07 invalid refused", !bad.ok && /not valid JSON/.test(bad.why));
}

/* I08 — a format it cannot read is refused BY NAME, with the reason. This is the
   property that keeps the vault honest: half a parser writes a record that looks
   complete and is not. */
{
  const pdf = I.read("paper.pdf", "");
  ok("I08 pdf refused", !pdf.ok);
  ok("I08 pdf says why", /font\/CMap/.test(pdf.why), pdf.why);
  const docx = I.read("a.docx", "");
  ok("I08 docx refused", !docx.ok);
  ok("I08 docx points at the roadmap", /ROADMAP/.test(docx.why), docx.why);
  const xlsx = I.read("a.xlsx", "");
  ok("I08 xlsx refused", !xlsx.ok);
  ok("I08 xlsx suggests csv", /\.csv/.test(xlsx.why));
  ok("I08 unknown extension refused", !I.read("a.xyz", "text").ok);
}

/* I09 — an empty file is not an empty record */
{
  const r = I.read("blank.txt", "   \n\n  ");
  ok("I09 empty refused", !r.ok);
  ok("I09 empty says why", /no text/.test(r.why));
}

/* I10 — the record draft: a title a person can recognise, a body that is the
   file's own text, and no markup invented on the way in */
{
  const r = I.read("minutes.html", "<h1>Board minutes</h1><p>Present: four.</p>");
  ok("I10 ok", r.ok);
  eq("I10 title", r.title, "Board minutes");
  ok("I10 body starts at the heading", r.markdown.indexOf("# Board minutes") === 0);
  ok("I10 body keeps the paragraph", r.markdown.indexOf("Present: four.") !== -1);
  ok("I10 no html left", r.markdown.indexOf("<p>") === -1);
}

/* report — the claims gate reads this line and fails a claim whose id is absent */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi document import — " + (pass + fail) + " checks");
if (fail) {
  console.error("\n" + fail + " failed:");
  failures.forEach(function (f) { console.error("  " + f); });
}
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
