#!/usr/bin/env node
/* Tests for sync: the merge rules, the wire format, and a real host round trip.
 * Run: node tests/test-sync.js
 *
 * The round trip starts the real lan-host on a free port, posts a message to it
 * over HTTP, and reads it back off the event stream. No browser, no mocking of
 * the transport.
 */
"use strict";
const N = require("../src/nidhi.js");
const Sync = require("../src/sync.js");
const { createHost } = require("../kits/lan-host.js");

let pass = 0, fail = 0;
const ran = new Set();
const failures = [];
function ok(name, cond, detail) {
  const m = String(name).match(/^([A-Z]\d+[a-z]?)\b/);
  if (m) ran.add(m[1]);
  if (cond) { pass++; return; } fail++; failures.push(name + (detail ? " — " + detail : "")); }
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b)); }

const FIXED = () => new Date("2026-11-28T06:00:00.000Z");
const NOW = Date.parse("2026-11-28T09:00:00.000Z");

/* N01 — a new record from the other device is added */
{
  const mine = [N.newRecord({ title: "Mine", body: "a" }, { id: "r-1", clock: FIXED })];
  const theirs = [N.newRecord({ title: "Theirs", body: "b" }, { id: "r-2", clock: FIXED })];
  const r = Sync.mergeIncoming(mine, theirs, { now: NOW });
  eq("N01 ok", r.ok, true);
  eq("N01 two records now", r.records.length, 2);
  eq("N01 one added", r.log.added, ["r-2"]);
  eq("N01 nothing merged", r.log.merged.length, 0);
}

/* N02 — a newer version of a record is merged field by field */
{
  const mine = [N.newRecord({ title: "Log", body: "old text", tags: "a" }, { id: "r-1", clock: FIXED })];
  const theirs = [{ ...N.newRecord({ title: "Log", body: "new text", tags: "b" }, { id: "r-1", clock: FIXED }),
                    updated: "2026-11-28T08:00:00.000Z" }];
  const r = Sync.mergeIncoming(mine, theirs, { now: NOW });
  eq("N02 still one record", r.records.length, 1);
  eq("N02 body from the newer side", r.records[0].body, "new text");
  eq("N02 tags unioned", r.records[0].tags, ["a", "b"]);
  eq("N02 logged as merged", r.log.merged.map(m => m.id), ["r-1"]);
  ok("N02 the differing field is named", r.log.merged[0].fields.indexOf("body") !== -1, JSON.stringify(r.log.merged[0].fields));
}

/* N03 — an identical record changes nothing */
{
  const mine = [N.newRecord({ title: "Same", body: "x" }, { id: "r-1", clock: FIXED })];
  const r = Sync.mergeIncoming(mine, [JSON.parse(JSON.stringify(mine[0]))], { now: NOW });
  eq("N03 identical logged", r.log.identical, ["r-1"]);
  eq("N03 count unchanged", r.records.length, 1);
  eq("N03 nothing merged", r.log.merged.length, 0);
}

/* N04 — junk is rejected, not guessed at */
{
  const mine = [N.newRecord({ title: "Mine" }, { id: "r-1", clock: FIXED })];
  ok("N04 not an array", !Sync.mergeIncoming(mine, "nope", { now: NOW }).ok);
  const r = Sync.mergeIncoming(mine, [{ id: "r-9", title: "", folder: "inbox", tags: [] }], { now: NOW });
  eq("N04 invalid record rejected", r.log.rejected.length, 1);
  eq("N04 vault unchanged", r.records.length, 1);
}

/* N05 — a deletion travels and is applied */
{
  const mine = [N.newRecord({ title: "Doomed", body: "x" }, { id: "r-1", clock: FIXED })];
  const gone = N.remove(mine[0], () => new Date("2026-11-28T08:30:00.000Z"));
  const r = Sync.mergeIncoming(mine, [gone], { now: NOW });
  ok("N05 the local copy is now a tombstone", r.records[0].deleted === true, JSON.stringify(r.records[0]));
  eq("N05 still one record", r.records.length, 1);
}

/* N06 — the input array is never mutated */
{
  const mine = [N.newRecord({ title: "Mine" }, { id: "r-1", clock: FIXED })];
  const before = JSON.stringify(mine);
  Sync.mergeIncoming(mine, [N.newRecord({ title: "New" }, { id: "r-2", clock: FIXED })], { now: NOW });
  eq("N06 caller's array untouched", JSON.stringify(mine), before);
}

/* N07 — the wire format */
{
  const env = Sync.envelope([N.newRecord({ title: "A" }, { id: "r-1", clock: FIXED })], { device: "laptop", now: NOW });
  eq("N07 protocol tag", env.type, "nidhi/v1");
  eq("N07 device named", env.device, "laptop");
  eq("N07 count", env.count, 1);
  eq("N07 reads back", Sync.readEnvelope(env).records.length, 1);
  ok("N07 ignores another protocol", Sync.readEnvelope({ type: "chalk/v1", records: [] }) === null);
  ok("N07 ignores a bare object", Sync.readEnvelope({ hello: "room" }) === null);
  ok("N07 ignores a string", Sync.readEnvelope("hello") === null);
}

/* N08 — a real host, a real POST, a real event stream */
async function roundTrip() {
  const host = createHost({ room: "nidhi-test", app: "nidhi", pin: "4821", history: 10 });
  const port = await host.listen(0);
  const base = `http://127.0.0.1:${port}`;

  const health = await fetch(base + "/health").then(r => r.json());
  eq("N08 host answers /health", health.room, "nidhi-test");
  eq("N08 host names the app", health.app, "nidhi");

  /* subscribe first, then post, then wait for the event */
  const seen = [];
  const ac = new AbortController();
  const stream = fetch(base + "/events?board=nidhi", { signal: ac.signal })
    .then(async (res) => {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) !== -1) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const dataLine = chunk.split("\n").find(l => l.startsWith("data: "));
          if (dataLine) { try { seen.push(JSON.parse(dataLine.slice(6))); } catch (e) {} }
        }
      }
    })
    .catch(() => {});

  await new Promise(r => setTimeout(r, 120));

  const payload = Sync.envelope([N.newRecord({ title: "Over the wire" }, { id: "r-w", clock: FIXED })], { device: "phone", now: NOW });
  const post = await fetch(base + "/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, board: "nidhi", pin: "4821" })
  }).then(r => r.status);
  ok("N08 POST accepted", post >= 200 && post < 300, "status " + post);

  await new Promise(r => setTimeout(r, 250));
  ac.abort();
  await stream;

  ok("N08 the message reached the stream", seen.length >= 1, "saw " + seen.length);
  const got = seen.map(Sync.readEnvelope).filter(Boolean);
  ok("N08 it is a nidhi envelope", got.length >= 1, JSON.stringify(seen).slice(0, 160));
  if (got.length) eq("N08 it carries the record", got[0].records[0].title, "Over the wire");

  /* a wrong PIN is refused */
  const bad = await fetch(base + "/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, board: "nidhi", pin: "0000" })
  }).then(r => r.status);
  ok("N08 a wrong PIN is refused", bad >= 400, "status " + bad);

  /* N08b — knocking first: the probe tells the truth about a wrong PIN */
  const right = await Sync.probe(base, "4821", { room: "nidhi" });
  ok("N08b the right PIN passes the probe", right.ok === true, JSON.stringify(right));
  const wrong = await Sync.probe(base, "0000", { room: "nidhi" });
  ok("N08b a wrong PIN fails the probe", wrong.ok === false, JSON.stringify(wrong));
  ok("N08b and says why", /PIN/.test(wrong.error || ""), wrong.error);
  const unreachable = await Sync.probe("http://127.0.0.1:1", "", { room: "nidhi" });
  ok("N08b an unreachable host is reported", unreachable.ok === false, JSON.stringify(unreachable));
  const junk = await Sync.probe("not a url", "", { room: "nidhi" });
  ok("N08b a bad address is reported", junk.ok === false && /http/.test(junk.error), JSON.stringify(junk));

  host.close();
}

/* N09 — with no lan-kit loaded, connect() fails cleanly rather than throwing */
{
  const h = Sync.connect({ url: "http://127.0.0.1:1" });
  ok("N09 reports the missing kit", h.ok === false, JSON.stringify(h).slice(0, 100));
  ok("N09 still has safe stubs", typeof h.close === "function" && typeof h.send === "function");
}

/* N10 — a pair line carries the three fields, and refuses anything else */
{
  const code = Sync.pairCode({ url: "http://192.168.1.20:8787", pin: "4821", room: "nidhi" });
  ok("N10 the code has a scheme", code.indexOf("nidhi:") === 0, code.slice(0, 12));
  const back = Sync.parsePairCode(code);
  eq("N10 the address survives", back && back.url, "http://192.168.1.20:8787");
  eq("N10 the pin survives", back && back.pin, "4821");
  eq("N10 the room survives", back && back.room, "nidhi");
  eq("N10 plain text is not a pair line", Sync.parsePairCode("http://192.168.1.20:8787"), null);
  eq("N10 a broken payload is refused", Sync.parsePairCode("nidhi:!!!!"), null);
  eq("N10 a code without an address is refused", Sync.parsePairCode(Sync.pairCode({ url: "not-an-address", pin: "1" })), null);
  const emptyPin = Sync.parsePairCode(Sync.pairCode({ url: "http://10.0.0.5:8787", room: "x" }));
  eq("N10 an empty pin is still a pin", emptyPin && emptyPin.pin, "");
  eq("N10 the room is kept", emptyPin && emptyPin.room, "x");
}

/* N11 — asking instead of deciding: a conflict is handed back, not merged */
{
  const mine = [N.newRecord({ title: "Same", body: "my text" }, { id: "r-1", clock: () => new Date("2026-11-28T06:00:00Z") })];
  const theirs = [{ ...mine[0], body: "their text", updated: "2026-11-29T00:00:00.000Z" }];

  const silent = Sync.mergeIncoming(mine, theirs);
  eq("N11 by default the newer text wins", silent.records[0].body, "their text");
  eq("N11 and it is logged, never silent", silent.log.merged.length, 1);

  const asked = Sync.mergeIncoming(mine, theirs, { ask: true });
  eq("N11 with ask, nothing is applied", asked.records[0].body, "my text");
  eq("N11 the conflict is handed back", asked.log.asked.length, 1);
  eq("N11 with both copies", [asked.log.asked[0].local.body, asked.log.asked[0].remote.body], ["my text", "their text"]);
  eq("N11 and nothing is recorded as merged", asked.log.merged.length, 0);

  const fresh = Sync.mergeIncoming(mine, [N.newRecord({ title: "New" }, { id: "r-9" })], { ask: true });
  eq("N11 a new record is still added when asking", fresh.records.length, 2);
}

(async () => {
  await roundTrip();
  console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi sync — " + (pass + fail) + " checks");
  if (fail) {
    failures.forEach(f => console.log("  FAIL " + f));
    console.log(pass + " passed, " + fail + " failed");
    process.exit(1);
  }
  console.log(pass + " passed, 0 failed");
})();
