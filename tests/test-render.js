#!/usr/bin/env node
/* Tests for the markdown preview and the search highlighter.
 * Run: node tests/test-render.js
 */
"use strict";
const N = require("../src/nidhi.js");
const M = require("../src/markdown.js");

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

/* R01 — nothing a person types can become markup */
{
  const out = M.render('<script>alert(1)</script>\n\n<img src=x onerror="y">');
  ok("V01 a script tag is escaped", out.indexOf("<script>") === -1, out);
  ok("V01 the angle brackets survive as text", out.indexOf("&lt;script&gt;") !== -1, out);
  ok("V01 an onerror attribute cannot appear", out.indexOf("onerror=") === -1 || out.indexOf("&quot;") !== -1, out);
  ok("V01 no raw img tag", out.indexOf("<img") === -1, out);
}

/* R02 — the blocks the app actually writes */
{
  eq("V02 a heading", M.render("## Notes"), "<h2>Notes</h2>");
  eq("V02 a paragraph", M.render("one line"), "<p>one line</p>");
  eq("V02 two lines in one paragraph", M.render("one\ntwo"), "<p>one<br>two</p>");
  eq("V02 a blank line starts a new paragraph", M.render("a\n\nb"), "<p>a</p>\n<p>b</p>");
  eq("V02 a bullet list", M.render("- one\n- two"), "<ul><li>one</li><li>two</li></ul>");
  eq("V02 a numbered list", M.render("1. one\n2. two"), "<ol><li>one</li><li>two</li></ol>");
  eq("V02 a quote", M.render("> quoted"), "<blockquote>quoted</blockquote>");
  eq("V02 a rule", M.render("---"), "<hr>");
}

/* R03 — inline marks */
{
  ok("V03 bold", M.render("a **b** c").indexOf("<strong>b</strong>") !== -1);
  ok("V03 italic with stars", M.render("a *b* c").indexOf("<em>b</em>") !== -1);
  ok("V03 italic with underscores", M.render("a _b_ c").indexOf("<em>b</em>") !== -1);
  ok("V03 strikethrough", M.render("~~gone~~").indexOf("<del>gone</del>") !== -1);
  ok("V03 inline code", M.render("use `x = 1`").indexOf("<code>x = 1</code>") !== -1);
}

/* R04 — code fences keep their contents literal */
{
  const out = M.render("```\n<b>not bold</b>\n**not bold**\n```");
  ok("V04 fenced code is escaped", out.indexOf("&lt;b&gt;") !== -1, out);
  ok("V04 markup inside code is not applied", out.indexOf("<strong>") === -1, out);
  ok("V04 it is a pre block", out.indexOf("<pre><code>") !== -1, out);
}

/* R05 — inline code is not re-processed by the other rules */
{
  const out = M.render("`**not bold**`");
  ok("V05 stars inside code stay", out.indexOf("**not bold**") !== -1, out);
  ok("V05 and are not turned into strong", out.indexOf("<strong>") === -1, out);
}

/* R06 — [[links]] render as links, and a link title is escaped */
{
  ok("V06 a link", M.render("see [[Reading list]]").indexOf('class="md-link">Reading list</span>') !== -1);
  const out = M.render("see [[<b>x</b>]]");
  ok("V06 a link title cannot inject markup", out.indexOf("<b>x</b>") === -1, out);
  ok("V06 it is escaped instead", out.indexOf("&lt;b&gt;") !== -1, out);
}

/* R07 — word count is what a person would count */
{
  eq("V07 empty", M.wordCount(""), 0);
  eq("V07 whitespace only", M.wordCount("   \n  "), 0);
  eq("V07 three words", M.wordCount("one two three"), 3);
  eq("V07 newlines separate words", M.wordCount("one\ntwo\n\nthree"), 3);
}

/* H01 — highlighting returns data, not markup */
{
  eq("K01 no query means no hits", N.highlightParts("abc", ""), [{ text: "abc", hit: false }]);
  const parts = N.highlightParts("Glucose log and glucose", "glucose");
  eq("K01 two hits", parts.filter(p => p.hit).length, 2);
  eq("K01 the text is preserved exactly", parts.map(p => p.text).join(""), "Glucose log and glucose");
  eq("K01 case is preserved in the data", parts[0].text, "Glucose");
}

/* H02 — several terms, and a term that does not appear */
{
  const parts = N.highlightParts("sugar and bp", "sugar bp");
  eq("K02 two separate hits", parts.filter(p => p.hit).map(p => p.text), ["sugar", "bp"]);
  const none = N.highlightParts("nothing here", "absent");
  eq("K02 a miss is one plain part", none, [{ text: "nothing here", hit: false }]);
}

/* H03 — a query of markup is still just text */
{
  const parts = N.highlightParts("<script>", "<scr");
  eq("K03 the hit is data", parts.filter(p => p.hit).map(p => p.text), ["<scr"]);
  ok("K03 no html in the parts", JSON.stringify(parts).indexOf("<mark") === -1);
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi render — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
