#!/usr/bin/env node
/* Tests for the optional model: strict JSON, strict validation, and the rule
 * that nothing happens when it is off.
 * Run: node tests/test-lm.js
 */
"use strict";
const LM = require("../src/lm.js");
const N = require("../src/nidhi.js");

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

const FOLDERS = N.FOLDERS;
const OPTS = { folders: FOLDERS, cleanTags: N.cleanTags };

/* P01 — the provider list is honest about what leaves the device */
{
  ok("P01 off is the default in the list", !!LM.PROVIDERS.none);
  eq("P01 off sends nothing", [LM.PROVIDERS.none.key, LM.PROVIDERS.none.network], [false, false]);
  eq("P01 lm-kit sends nothing", [LM.PROVIDERS["lm-kit"].key, LM.PROVIDERS["lm-kit"].network], [false, false]);
  ok("P01 the byok note says the text leaves", /sent to the endpoint/i.test(LM.PROVIDERS.byok.note), LM.PROVIDERS.byok.note);
  ok("P01 the lm-kit note says the values are wrong", /mostly wrong/i.test(LM.PROVIDERS["lm-kit"].note));
}

/* P02 — JSON extraction is strict about what it will take */
{
  eq("P02 a bare object", LM.parseJSONObject('{"a":1}'), { a: 1 });
  eq("P02 an object in prose", LM.parseJSONObject('Sure! {"title":"x"} hope that helps'), { title: "x" });
  eq("P02 a fenced object", LM.parseJSONObject('```json\n{"title":"x"}\n```'), { title: "x" });
  eq("P02 braces inside a string do not end it", LM.parseJSONObject('{"body":"a } b"}'), { body: "a } b" });
  eq("P02 an escaped quote inside a string", LM.parseJSONObject('{"body":"say \\"hi\\""}'), { body: 'say "hi"' });
  eq("P02 nested objects", LM.parseJSONObject('{"a":{"b":2}}'), { a: { b: 2 } });
  eq("P02 no object at all", LM.parseJSONObject("I cannot help with that."), null);
  eq("P02 an unbalanced object is refused", LM.parseJSONObject('{"a":1'), null);
  eq("P02 invalid json inside braces is refused", LM.parseJSONObject("{a:1}"), null);
  eq("P02 empty", LM.parseJSONObject(""), null);
}

/* P03 — a draft must survive the editor's own rules */
{
  const good = LM.validateDraft({ title: "Glucose log", folder: "health", tags: ["sugar", "log"] }, OPTS);
  ok("P03 a good draft passes", good.ok, JSON.stringify(good.errors));
  eq("P03 the tags are cleaned by the model's rules", good.draft.tags, ["sugar", "log"]);

  const badFolder = LM.validateDraft({ title: "x", folder: "medicine", tags: ["a"] }, OPTS);
  ok("P03 a folder outside the list is refused", !badFolder.ok);
  ok("P03 and says which folders exist", /not one of/.test(badFolder.errors.join(" ")), badFolder.errors.join(" "));

  ok("P03 no title is refused", !LM.validateDraft({ title: "  ", folder: "notes", tags: ["a"] }, OPTS).ok);
  ok("P03 no tags is refused", !LM.validateDraft({ title: "x", folder: "notes", tags: [] }, OPTS).ok);
  ok("P03 a non-object is refused", !LM.validateDraft("nope", OPTS).ok);

  const messy = LM.validateDraft({ title: "  " + "x".repeat(200) + "  ", folder: "NOTES", tags: "A, B, a" }, OPTS);
  ok("P03 a long title is cut", messy.draft.title.length <= 120, String(messy.draft.title.length));
  eq("P03 the folder is lowercased", messy.draft.folder, "notes");
  eq("P03 tags are deduplicated and lowercased", messy.draft.tags, ["a", "b"]);
  ok("P03 tags are capped", LM.validateDraft({ title: "x", folder: "notes", tags: ["a","b","c","d","e","f","g","h"] }, OPTS).draft.tags.length <= 6);
}

/* P04–P06 need promises. They run in one async function and the report waits
   for it: a bare `return` inside a block at module scope exits the whole file,
   which is how the first version of this test printed nothing and passed. */
async function networkTests() {
  const realFetch = global.fetch;

  /* P04 — nothing is sent when the provider is off */
  {
    let called = false;
    global.fetch = function () { called = true; return Promise.reject(new Error("should not be called")); };
    const off = await LM.draft("none", {}, "some text", OPTS);
    ok("P04 off refuses without calling anything", !off.ok && !called, JSON.stringify(off));
    const kit = await LM.draft("lm-kit", {}, "some text", OPTS);
    ok("P04 lm-kit is not wired to the drafter", !kit.ok && !called, JSON.stringify(kit));
    global.fetch = realFetch;
  }

  /* P05 — byok refuses without a key, before any request */
  {
    let called = false;
    global.fetch = function () { called = true; return Promise.resolve({ ok: true, json: () => ({}) }); };
    const r = await LM.draft("byok", { key: "" }, "text", OPTS);
    ok("P05 no key means no request", !r.ok && !called, JSON.stringify(r));
    global.fetch = realFetch;
  }

  /* P06 — a full round trip through a fake endpoint, and a bad answer refused */
  {
    const serve = (body) => {
      global.fetch = function (url, init) {
        const payload = JSON.parse(init.body);
        const prompt = payload.prompt || (payload.messages && payload.messages[0].content) || "";
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ response: body(prompt) }) });
      };
    };

    serve(() => 'Here you go: {"title":"Glucose log","folder":"health","tags":["sugar"]}');
    const good = await LM.draft("local", {}, "Fasting 96, post-meal 128", OPTS);
    ok("P06 a local round trip produces a draft", good.ok, JSON.stringify(good).slice(0, 100));
    eq("P06 the draft is what the model said", good.draft && good.draft.folder, "health");

    serve(() => "I am sorry, I cannot help with that.");
    const prose = await LM.draft("local", {}, "x", OPTS);
    ok("P06 prose instead of JSON is refused", !prose.ok, JSON.stringify(prose));
    ok("P06 and says why", /did not return JSON/.test(prose.error), prose.error);

    serve(() => '{"title":"x","folder":"made-up","tags":["a"]}');
    const invented = await LM.draft("local", {}, "x", OPTS);
    ok("P06 an invented folder is refused", !invented.ok, JSON.stringify(invented));

    global.fetch = realFetch;
  }
}

/* P07 — the prompt asks for one object and carries the folders */
{
  const p = LM.buildPrompt("some text", { folders: FOLDERS });
  ok("P07 it names the schema", /"title"/.test(p) && /"folder"/.test(p) && /"tags"/.test(p));
  ok("P07 it lists the real folders", p.indexOf('"health"') !== -1);
  ok("P07 it forbids explanation", /Do not explain/.test(p));
  ok("P07 it carries the text", p.indexOf("some text") !== -1);
  ok("P07 it caps the text", LM.buildPrompt("x".repeat(9000), { folders: FOLDERS }).length < 5000);
}

/* report */
networkTests().catch((e) => ok("P00 no exception escaped", false, e.message)).then(() => {
  console.log("ids: " + [...ran].sort().join(" "));
  console.log("nidhi model — " + (pass + fail) + " checks");
  if (fail) {
    failures.forEach((f) => console.log("  FAIL " + f));
    console.log(pass + " passed, " + fail + " failed");
    process.exit(1);
  }
  console.log(pass + " passed, 0 failed");
});
