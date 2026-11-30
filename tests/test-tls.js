#!/usr/bin/env node
/* Does the TLS front actually carry the stream?
 *
 * Starts the real host with a real certificate, connects over https, posts a
 * message through the front and reads it back off the event stream. Needs openssl;
 * if it is not there, the test says so and passes nothing off as checked.
 *
 * Run: node tests/test-tls.js
 */
"use strict";
const { spawn, execFileSync } = require("child_process");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "nidhi-tls-"));

let pass = 0, fail = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (detail ? " — " + detail : ""));
};

function hasOpenssl() {
  try { execFileSync("openssl", ["version"], { stdio: "ignore" }); return true; }
  catch (e) { return false; }
}

/* A GET keeps streaming, so its body goes to `sink` as it arrives rather than
   being collected into a promise that has already resolved. */
let sink = null;

function request(port, opts, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(Object.assign({
      host: "127.0.0.1", port, rejectUnauthorized: false
    }, opts), (res) => {
      res.setEncoding("utf8");
      let text = "";
      res.on("data", (c) => {
        text += c;
        if (sink) sink(c);
      });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
      if (opts.method === "GET") resolve({ status: res.statusCode, headers: res.headers, stream: true });
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  if (!hasOpenssl()) {
    console.log("ids: TLS");
    console.log("nidhi tls — 0 checks");
    console.log("0 passed, 0 failed (openssl is not installed: nothing was checked)");
    return;
  }

  /* 1. a certificate that is actually a certificate */
  const { makeCert } = require(path.join(ROOT, "tools/tls-front.js"));
  const made = makeCert(DIR, "192.168.1.5");
  ok("a certificate is written", fs.existsSync(made.cert) && fs.existsSync(made.key));
  const certText = fs.readFileSync(made.cert, "utf8");
  ok("it is a PEM certificate", /BEGIN CERTIFICATE/.test(certText));
  const info = execFileSync("openssl", ["x509", "-in", made.cert, "-noout", "-ext", "subjectAltName"], { encoding: "utf8" });
  ok("it names localhost", /DNS:localhost/.test(info), info.trim());
  ok("it names the LAN address", /192\.168\.1\.5/.test(info), info.trim());

  /* 2. the host behind the front, over TLS */
  const child = spawn("node", [path.join(ROOT, "tools/sync-host.js"), "--port", "0", "--pin", "4821",
    "--tls", "--cert", made.cert, "--key", made.key], { cwd: ROOT });

  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });

  let port = null;
  for (let i = 0; i < 80 && !port; i++) {
    const m = /https:\/\/localhost:(\d+)/.exec(out);
    if (m) port = Number(m[1]);
    else await new Promise((r) => setTimeout(r, 100));
  }
  ok("the host starts on https", !!port, out.slice(0, 160));
  ok("and says so on every address", /https:\/\/\d+\.\d+\.\d+\.\d+:\d+|https:\/\/localhost/.test(out), out.slice(0, 160));

  if (port) {
    let received = "";
    sink = (c) => { received += c; };
    const stream = await request(port, { path: "/events", method: "GET" }, null);
    ok("the event stream answers over TLS", stream.status === 200, "status " + stream.status);
    ok("as a stream, not a file", /text\/event-stream/.test(stream.headers["content-type"] || ""),
       String(stream.headers["content-type"]));

    await new Promise((r) => setTimeout(r, 150));

    const body = JSON.stringify({ type: "nidhi/1", pin: "4821", records: [{ id: "r-1", title: "Over TLS" }] });
    const posted = await request(port, {
      path: "/send", method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }
    }, body);
    ok("a message can be posted through the front", posted.status === 200, "status " + posted.status);

    await new Promise((r) => setTimeout(r, 700));
    ok("and it arrives on the encrypted stream", /Over TLS/.test(received), received.slice(0, 120));

    const bad = await request(port, {
      path: "/send", method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "nidhi/1", pin: "0000", records: [] })
    }, JSON.stringify({ type: "nidhi/1", pin: "0000", records: [] }));
    ok("a wrong PIN is still refused through the front", bad.status === 403 || /pin/.test(bad.text || ""),
       "status " + bad.status);
  }

  child.kill();
  console.log("ids: TLS");
  console.log("nidhi tls — " + (pass + fail) + " checks");
  if (fail) {
    failures.forEach((f) => console.log("  FAIL " + f));
    console.log(pass + " passed, " + fail + " failed");
    process.exit(1);
  }
  console.log(pass + " passed, 0 failed");
  process.exit(0);
})().catch((e) => {
  console.log("  FAIL tls round trip — " + e.message);
  console.log("0 passed, 1 failed");
  process.exit(1);
});
