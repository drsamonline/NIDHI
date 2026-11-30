#!/usr/bin/env node
/* Tests for asking the vault: retrieval without a model, and citations that are
 * checked rather than trusted.
 * Run: node tests/test-ask.js
 */
"use strict";
const A = require("../src/ask.js");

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

const mk = (id, title, body, tags) => ({ id, title, body, tags: tags || [], created: "2026-11-01T00:00:00Z" });

/* K01 — what a question is looking for */
{
  eq("K01 the words that matter", A.terms("what did the walk do to my sugar"), ["walk", "sugar"]);
  eq("K01 a question with nothing in it", A.terms("what is it"), []);
  eq("K01 one letter is not a word", A.terms("a b c sugar"), ["sugar"]);
  eq("K01 repeats are dropped", A.terms("sugar sugar sugar"), ["sugar"]);
  eq("K01 case does not matter", A.terms("Sugar SUGAR"), ["sugar"]);
  eq("K01 an Indian script is a word", A.terms("शर्करा की जाँच"), ["शर्करा", "की", "जाँच"]);
}

/* K02 — retrieval without a model */
{
  const recs = [
    mk("r1", "Sugar log", "Fasting 96, post-meal 128. The walk after dinner helped.", ["sugar"]),
    mk("r2", "Budget", "Transport up 400 this month.", ["money"]),
    mk("r3", "Reading list", "What to read next.", ["books"])
  ];
  const r = A.search(recs, "what did the walk do to my sugar");
  eq("K02 the right record comes back", r.hits.map(h => h.record.title), ["Sugar log"]);
  eq("K02 with the words that matched", r.hits[0].matched, ["walk", "sugar"]);
  ok("K02 and a snippet of the place it matched", /walk after dinner/.test(r.hits[0].snippet), r.hits[0].snippet);

  const titleWins = A.search([mk("a", "Sugar", "nothing here"), mk("b", "Other", "sugar in the body")], "sugar");
  eq("K02 a title match outranks a body match", titleWins.hits.map(h => h.record.title), ["Sugar", "Other"]);
  ok("K02 and scores higher", titleWins.hits[0].score > titleWins.hits[1].score);

  const tagWins = A.search([mk("a", "A", "sugar in body"), mk("b", "B", "nothing", ["sugar"])], "sugar");
  eq("K02 a tag match outranks a body match", tagWins.hits.map(h => h.record.title), ["B", "A"]);

  eq("K02 nothing matching is an empty list", A.search(recs, "zebra").hits.length, 0);
  eq("K02 a question of stopwords finds nothing", A.search(recs, "what is it").hits.length, 0);
  eq("K02 the limit is respected", A.search([mk("a", "x sugar", "sugar"), mk("b", "y sugar", "sugar"), mk("c", "z sugar", "sugar")], "sugar", { limit: 2 }).hits.length, 2);
}

/* K03 — what is not searched */
{
  const recs = [
    mk("a", "Gone", "sugar", []),
    mk("b", "Sealed", "sugar", []),
    mk("c", "Live", "sugar", [])
  ];
  recs[0].deleted = true;
  recs[1].sealed = true;
  eq("K03 a deleted record is not searched", A.search(recs, "sugar").hits.map(h => h.record.title), ["Live"]);
  eq("K03 a sealed record is not searched either", A.search(recs, "sugar").hits.length, 1);
}

/* K04 — the prompt a model gets */
{
  const hits = A.search([mk("a", "Sugar log", "The walk helped.", ["sugar"])], "walk sugar").hits;
  const p = A.prompt("what helped?", hits);
  ok("K04 the records are numbered", /\[1\]/.test(p), p.slice(0, 80));
  ok("K04 the question is in it", /QUESTION: what helped\?/.test(p));
  ok("K04 it is told to use only these", /only the numbered records/i.test(p));
  ok("K04 and told how to cite", /\[1\], \[2\]/.test(p));
  ok("K04 and to say when it does not know", /do not contain the answer/i.test(p));
  ok("K04 an empty context says so", /\(none\)/.test(A.prompt("q", [])));
}

/* K05 — an answer has to name its sources */
{
  const hits = A.search([
    mk("a", "Sugar log", "The walk helped.", ["sugar"]),
    mk("b", "Budget", "Transport rose.", ["money"])
  ], "walk transport sugar budget").hits;

  const cited = A.citations("The walk helped [1].", hits);
  eq("K05 a cited answer names its record", cited.used, [1]);
  eq("K05 and the record itself", cited.records.map(r => r.title), [hits[0].record.title]);
  ok("K05 it is not uncited", !cited.uncited);

  ok("K05 an answer with no citation is flagged", A.citations("It helped.", hits).uncited);
  eq("K05 a number that does not exist is caught", A.citations("See [9].", hits).invented, [9]);
  eq("K05 two citations in order", A.citations("A [2] and B [1]", hits).used, [1, 2]);
  eq("K05 the same citation twice counts once", A.citations("[1] and again [1]", hits).used, [1]);
  eq("K05 no answer is no citation", A.citations("", hits).used, []);
}

/* K06 — the snippet shows the reason, not the start */
{
  const long = "x".repeat(300) + " the sugar was low " + "y".repeat(300);
  const s = A.snippet(long, ["sugar"]);
  ok("K06 the matched word is in the snippet", /sugar/.test(s), s.slice(0, 60));
  ok("K06 with an ellipsis where it was cut", /\u2026/.test(s));
  ok("K06 and it is short", s.length < 200, String(s.length));
  const start = A.snippet("sugar first", ["sugar"]);
  ok("K06 a match at the start needs no leading ellipsis", !/^\u2026/.test(start), start);
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi ask — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
