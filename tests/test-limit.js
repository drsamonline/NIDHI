#!/usr/bin/env node
/* The bucket, and the front that uses it.
 *
 * Starts the real host behind the real front and proves the two refusals: a body
 * over the cap, and a burst over the rate. Then proves the host is still answering.
 *
 * Run: node tests/test-limit.js
 */
"use strict";
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");
const L = require("../src/limit.js");

let pass = 0, fail = 0;
const ran = new Set();
const failures = [];
const ok = (name, cond, detail) => {
  const m = String(name).match(/^([A-Z]\d+[a-z]?)\b/);
  if (m) ran.add(m[1]);
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (detail ? " — " + detail : ""));
};
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b));

/* U01 — the bucket */
{
  const b = L.bucket({ capacity: 3, refillMs: 1000 });
  eq("U01 a burst is allowed", [b.take("a", 1000).ok, b.take("a", 1000).ok, b.take("a", 1000).ok], [true, true, true]);
  ok("U01 and then it is not", !b.take("a", 1000).ok);
  ok("U01 with a retry after", b.take("a", 1000).retryAfter >= 1, String(b.take("a", 1000).retryAfter));
  ok("U01 another address is unaffected", b.take("b", 1000).ok);
  ok("U01 a second later one is back", b.take("a", 2000).ok);
  ok("U01 but not two", !b.take("a", 2000).ok);
  ok("U01 ten seconds later it is full again", [b.take("a", 12000).ok, b.take("a", 12000).ok, b.take("a", 12000).ok].every(Boolean));

  const small = L.bucket({ capacity: 2, refillMs: 1000, maxKeys: 3 });
  for (let i = 0; i < 20; i++) small.take("k" + i, 1000);
  ok("U01 the map does not grow without limit", small.size() <= 3, String(small.size()));

  const z = L.bucket({ capacity: 0 });
  ok("U01 a capacity of zero refuses everything", !z.take("a", 1).ok);
}

function request(port, opts, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(Object.assign({ host: "127.0.0.1", port }, opts), (res) => {
      res.setEncoding("utf8");
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  /* P02 — the front in front of the real host */
  const child = spawn("node", [path.join(__dirname, "..", "tools", "sync-host.js"),
    "--port", "0", "--pin", "4821"], { cwd: path.join(__dirname, "..") });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });

  let port = null;
  for (let i = 0; i < 80 && !port; i++) {
    const m = /http:\/\/localhost:(\d+)/.exec(out);
    if (m) port = Number(m[1]);
    else await new Promise((r) => setTimeout(r, 100));
  }
  ok("U02 the host starts behind the front", !!port, out.slice(0, 120));

  if (port) {
    const health = await request(port, { path: "/health", method: "GET" });
    ok("U02 the host answers through the front", health.status === 200, "status " + health.status);

    const good = await request(port, {
      path: "/send", method: "POST",
      headers: { "Content-Type": "application/json" }
    }, JSON.stringify({ type: "nidhi/1", pin: "4821", records: [] }));
    ok("U02 a normal post goes through", good.status === 200, "status " + good.status);

    /* an oversized body is refused before it is buffered */
    const big = "x".repeat(1024 * 1024 + 100);
    const tooBig = await request(port, {
      path: "/send", method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(big) }
    }, big).catch((e) => ({ status: "error", text: e.message }));
    ok("U02 an oversized message is refused", tooBig.status === 413, "status " + tooBig.status);
    ok("U02 with a reason", /too large/.test(tooBig.text || ""), String(tooBig.text).slice(0, 60));

    /* a burst is refused with a status and a retry */
    let refused = null;
    for (let i = 0; i < 40 && !refused; i++) {
      const r = await request(port, {
        path: "/send", method: "POST", headers: { "Content-Type": "application/json" }
      }, JSON.stringify({ type: "nidhi/1", pin: "4821", records: [] }));
      if (r.status === 429) refused = r;
    }
    ok("U02 a burst is refused", !!refused, "no 429 in 40 posts");
    ok("U02 with a retry-after", refused && Number(refused.headers["retry-after"]) >= 1,
       refused ? String(refused.headers["retry-after"]) : "");
    ok("U02 and a reason", refused && /slow down/.test(refused.text), refused ? refused.text : "");

    /* and the host is still answering afterwards */
    const after = await request(port, { path: "/health", method: "GET" });
    ok("U02 the host is still responsive after a flood", after.status === 200, "status " + after.status);
  }

  child.kill();
  console.log("ids: " + [...ran].sort().join(" "));
  console.log("nidhi limit — " + (pass + fail) + " checks");
  if (fail) {
    failures.forEach((f) => console.log("  FAIL " + f));
    console.log(pass + " passed, " + fail + " failed");
    process.exit(1);
  }
  console.log(pass + " passed, 0 failed");
  process.exit(0);
})().catch((e) => {
  console.log("  FAIL the limiter threw — " + e.message);
  console.log("0 passed, 1 failed");
  process.exit(1);
});
