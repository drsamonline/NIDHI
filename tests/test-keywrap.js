#!/usr/bin/env node
/* Tests for wrapping the model key.
 *
 * crypto-kit is a browser global, so it is loaded into a vm context with Node's
 * WebCrypto behind it — the same code the page runs, not a mock of it.
 *
 * Run: node tests/test-keywrap.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const K = require("../src/keywrap.js");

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

/* load the real crypto-kit */
const ctx = {
  crypto: require("crypto").webcrypto,
  btoa: (s) => Buffer.from(s, "binary").toString("base64"),
  atob: (s) => Buffer.from(s, "base64").toString("binary"),
  TextEncoder, TextDecoder, console
};
ctx.self = ctx; ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "kits", "crypto-kit.js"), "utf8"), ctx);
const CK = ctx.CryptoKit;

/* W01 — the shape of a wrapped key */
{
  ok("Z01 crypto-kit loaded for the test", !!CK && !!CK.sealString, "the kit did not load");
  ok("Z01 a wrapped key is recognised", K.looksWrapped({ v: 1, cipher: "abc" }));
  ok("Z01 plain text is not", !K.looksWrapped("sk-123"));
  ok("Z01 an object without a version is not", !K.looksWrapped({ cipher: "abc" }));
  ok("Z01 null is not", !K.looksWrapped(null));

  const hint = K.hintFor("sk-abcdef1234567890");
  eq("Z01 the hint is the last four", hint, "\u20267890");
  ok("Z01 and not the key", hint.indexOf("abcdef") === -1);
  eq("Z01 a key too short to hint", K.hintFor("abc"), "");

  ok("Z01 a short passphrase is refused", !K.checkPassphrase("short").ok);
  ok("Z01 a long one is accepted", K.checkPassphrase("correct horse battery").ok);
}

/* W02 — wrap and unwrap with the real crypto */
(async () => {
  const key = "sk-live-abcdef1234567890";
  const phrase = "correct horse battery staple";

  const env = await K.wrap(key, phrase, CK);
  ok("Z02 the envelope has a version", env.v === 1, JSON.stringify(env).slice(0, 60));
  ok("Z02 the key is not in the envelope", JSON.stringify(env).indexOf(key) === -1);
  ok("Z02 the ciphertext is not the key", env.cipher !== key);
  ok("Z02 a hint is kept", env.hint === "\u20267890", env.hint);

  const back = await K.unwrap(env, phrase, CK);
  eq("Z02 the key comes back", back, key);

  let wrong = null;
  try { await K.unwrap(env, "the wrong passphrase", CK); } catch (e) { wrong = e.message; }
  ok("Z02 the wrong passphrase does not open it", wrong !== null, String(wrong));

  let short = null;
  try { await K.wrap(key, "short", CK); } catch (e) { short = e.message; }
  ok("Z02 wrapping refuses a short passphrase", short !== null, String(short));

  let empty = null;
  try { await K.wrap("", phrase, CK); } catch (e) { empty = e.message; }
  ok("Z02 wrapping refuses an empty key", empty !== null, String(empty));

  let notEnv = null;
  try { await K.unwrap({ nope: true }, phrase, CK); } catch (e) { notEnv = e.message; }
  ok("Z02 unwrapping something that is not an envelope is refused", notEnv !== null, String(notEnv));

  let noKit = null;
  try { await K.wrap(key, phrase, null); } catch (e) { noKit = e.message; }
  ok("Z02 without crypto-kit it refuses rather than storing plain text", noKit !== null, String(noKit));

  /* two wraps of the same key must not look the same, or the envelope would leak
     whether the key changed */
  const a = await K.wrap(key, phrase, CK);
  const b = await K.wrap(key, phrase, CK);
  ok("Z02 two wraps differ", a.cipher !== b.cipher);

  console.log("ids: " + [...ran].sort().join(" "));
  console.log("nidhi keywrap — " + (pass + fail) + " checks");
  if (fail) {
    failures.forEach((f) => console.log("  FAIL " + f));
    console.log(pass + " passed, " + fail + " failed");
    process.exit(1);
  }
  console.log(pass + " passed, 0 failed");
})().catch((e) => {
  console.log("  FAIL key wrapping threw — " + e.message);
  console.log("0 passed, 1 failed");
  process.exit(1);
});
