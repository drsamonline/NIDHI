#!/usr/bin/env node
/* Tests for the link graph: what counts as an edge, and a layout that is the same
 * every time.
 * Run: node tests/test-graph.js
 */
"use strict";
const G = require("../src/graph.js");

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

const mk = (id, title, body, extra) => Object.assign({
  id, title, body: body || "", folder: "notes", created: "2026-11-01T00:00:00Z"
}, extra || {});

/* W01 — nodes and edges */
{
  const g = G.build([
    mk("a", "Alpha", "see [[Beta]] and [[Gamma]]"),
    mk("b", "Beta", "back to [[Alpha]]"),
    mk("c", "Gamma", ""),
    mk("d", "Delta", "nothing")
  ]);
  eq("W01 every live record is a node", g.nodes.length, 4);
  eq("W01 a link is an edge", g.edges.length, 3);
  eq("W01 the busiest node comes first", g.nodes[0].title, "Alpha");
  eq("W01 its degree counts both ways", g.nodes[0].degree, 3);
  eq("W01 an unlinked record is an orphan", g.orphans, 1);
  eq("W01 and is marked", g.nodes.filter(n => n.orphan).map(n => n.title), ["Delta"]);
  ok("W01 in and out are counted apart",
     g.nodes.find(n => n.title === "Beta").in === 1 && g.nodes.find(n => n.title === "Beta").out === 1);
}

/* W02 — what is not an edge */
{
  const g = G.build([
    mk("a", "Alpha", "[[Alpha]] is itself"),
    mk("b", "Beta", "[[Nowhere]] [[Alpha]]"),
    mk("c", "Gone", "", { deleted: true })
  ]);
  eq("W02 a self-link is not an edge", g.edges.length, 1);
  eq("W02 a link to a title nobody has is reported", g.dangling.length, 1);
  eq("W02 and names the target", g.dangling[0].title, "Nowhere");
  eq("W02 a deleted record is not a node", g.nodes.some(n => n.title === "Gone"), false);
  ok("W02 so nothing links to it", !g.edges.some(e => e.to === "c"));

  const dup = G.build([mk("a", "A", "[[B]] [[B]] [[B]]"), mk("b", "B", "")]);
  eq("W02 the same link twice is one edge", dup.edges.length, 1);

  const caseInsensitive = G.build([mk("a", "A", "[[b]]"), mk("b", "B", "")]);
  eq("W02 a link is matched without case", caseInsensitive.edges.length, 1);

  const empty = G.build([]);
  eq("W02 an empty vault has no nodes", empty.nodes.length, 0);
  eq("W02 and no edges", empty.edges.length, 0);
}

/* W03 — the layout is the same picture every time */
{
  const g = G.build([
    mk("a", "A", "[[B]]"), mk("b", "B", "[[C]]"), mk("c", "C", ""), mk("d", "D", "")
  ]);
  const one = G.layout(g);
  const two = G.layout(g);
  eq("W03 the same vault lays out the same", one, two);
  eq("W03 every node is placed", one.length, 4);
  ok("W03 inside the box", one.every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1), JSON.stringify(one));
  ok("W03 with no NaN", one.every(p => isFinite(p.x) && isFinite(p.y)));
  ok("W03 and not all on one point", new Set(one.map(p => Math.round(p.x * 100) + "," + Math.round(p.y * 100))).size > 1);

  const single = G.layout(G.build([mk("a", "Only", "")]));
  eq("W03 one node sits in the middle", [single[0].x, single[0].y], [0.5, 0.5]);
  eq("W03 nothing lays out to nothing", G.layout(G.build([])), []);
}

/* W04 — the layout keeps the connected together */
{
  const g = G.build([
    mk("a", "A", "[[B]]"), mk("b", "B", "[[A]]"),
    mk("x", "X", ""), mk("y", "Y", "")
  ]);
  const pos = {};
  G.layout(g).forEach(p => { pos[p.id] = p; });
  const d = (p, q) => Math.hypot(pos[p].x - pos[q].x, pos[p].y - pos[q].y);
  ok("W04 two linked notes end up closer than two unlinked ones",
     d("a", "b") < d("x", "y"), d("a", "b").toFixed(3) + " vs " + d("x", "y").toFixed(3));
}

/* W05 — colours are stable per folder */
{
  eq("W05 the same folder is the same colour", G.folderIndex("notes"), G.folderIndex("notes"));
  ok("W05 different known folders differ", G.folderIndex("notes") !== G.folderIndex("money"));
  ok("W05 an unknown folder still gets one", typeof G.folderIndex("zzz") === "number");
  ok("W05 and it is stable too", G.folderIndex("zzz") === G.folderIndex("zzz"));
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi graph — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
