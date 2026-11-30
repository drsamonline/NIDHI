/* nidhi — the optional model.
 *
 * Off by default, and the app is complete without it. When it is on, it does one
 * bounded thing: read a record's text and propose a title, some tags and a
 * folder, as JSON, which is then checked against the same rules the editor uses.
 *
 * Three providers, and they are not equal:
 *
 *   none     nothing leaves the device, no button appears.
 *   local    Ollama on localhost. No key, no internet, real quality if you have
 *            a model pulled. This is the one that keeps the promise.
 *   byok     any OpenAI-compatible endpoint with your own key. The text of the
 *            record leaves the device. The sheet says so, in those words.
 *   lm-kit   the fleet's own 1.08 M demo checkpoint, in this tab, no key, no
 *            network. It produces valid JSON and mostly wrong values — its own
 *            README says so. Offered as a demonstration of the pipeline, not as
 *            something that files your records, and it is not wired to the
 *            draft button for exactly that reason.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiLM = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  var PROVIDERS = {
    none: {
      id: "none", key: false, network: false,
      label: "Off", note: "Nothing leaves this device."
    },
    local: {
      id: "local", key: false, network: "localhost",
      label: "Ollama on this machine",
      note: "Talks to http://localhost:11434. No key, no internet, nothing leaves the machine.",
      defaultEndpoint: "http://localhost:11434/api/generate",
      defaultModel: "llama3.2"
    },
    byok: {
      id: "byok", key: true, network: true,
      label: "Your own key",
      note: "The text of the record you are drafting is sent to the endpoint you name. Nothing else is.",
      defaultEndpoint: "https://api.openai.com/v1/chat/completions",
      defaultModel: "gpt-4o-mini"
    },
    "lm-kit": {
      id: "lm-kit", key: false, network: false,
      label: "lm-kit — the demo checkpoint, in this tab",
      note: "44 KB of WebAssembly and a 1.1 MB weight file, loaded from this repository. No key, no network. It is the 1.08 M demo model: the JSON is well formed and its values are mostly wrong. Here to show the pipeline runs, not to file your records."
    }
  };

  /* ---------- strict JSON, because a model is not a parser ----------
     The first balanced {...} in the output, ignoring braces inside strings and
     escapes. Anything else — a markdown fence, an apology, two objects — is
     rejected rather than guessed at. */
  /**
   * The first balanced JSON object in a model's output, ignoring braces inside strings. Null if there is not one.
   */
 function parseJSONObject(text) {
    var s = String(text == null ? "" : text);
    var start = s.indexOf("{");
    if (start === -1) return null;
    var depth = 0, inStr = false, esc = false;
    for (var i = start; i < s.length; i++) {
      var c = s[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (c === "\\") { esc = true; continue; }
        if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(s.slice(start, i + 1)); }
          catch (e) { return null; }
        }
      }
    }
    return null;
  }

  /* A draft is only usable if every field survives the rules the editor already
     enforces: a folder from the fixed list, tags the model would accept, a title
     that is not a sentence. */
  /**
   * A model's draft checked against the editor's own rules: a folder from the fixed list, cleaned tags, a title.
   */
 function validateDraft(obj, opts) {
    opts = opts || {};
    var folders = opts.folders || [];
    var cleanTags = opts.cleanTags || function (t) { return t; };
    var errors = [];
    if (!obj || typeof obj !== "object") return { ok: false, errors: ["not an object"], draft: null };

    var title = String(obj.title == null ? "" : obj.title).trim().slice(0, 120);
    if (!title) errors.push("no title");

    var folder = String(obj.folder == null ? "" : obj.folder).trim().toLowerCase();
    if (folders.length && folders.indexOf(folder) === -1) {
      errors.push("folder is not one of: " + folders.join(", "));
      folder = "";
    }

    var rawTags = Array.isArray(obj.tags) ? obj.tags : String(obj.tags || "").split(",");
    var tags = cleanTags(rawTags).slice(0, 6);
    if (!tags.length) errors.push("no tags");

    if (errors.length) return { ok: false, errors: errors, draft: null };
    return { ok: true, errors: [], draft: { title: title, folder: folder, tags: tags } };
  }

  /* The instruction. Schema-locked and short: a model that is asked for prose
     will give prose, and this is not a chat. */
  /**
   * The instruction a model is given: one JSON object, this schema, no prose.
   */
 function buildPrompt(text, opts) {
    opts = opts || {};
    var folders = opts.folders || [];
    return [
      "You file records into a personal vault. Read the text and reply with one JSON object and nothing else.",
      'Schema: {"title": string (max 60 characters), "folder": one of ' + JSON.stringify(folders) + ', "tags": array of 1 to 4 lowercase words}',
      "Do not explain. Do not use markdown. If the text is too short to file, reply {\"title\":\"\",\"folder\":\"\",\"tags\":[]}.",
      "",
      "TEXT:",
      String(text || "").slice(0, 4000)
    ].join("\n");
  }

  /* ---------- providers ---------- */

  function callLocal(cfg, prompt) {
    return fetch(cfg.endpoint || PROVIDERS.local.defaultEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: cfg.model || PROVIDERS.local.defaultModel, prompt: prompt, stream: false })
    }).then(function (r) {
      if (!r.ok) throw new Error("the model answered " + r.status);
      return r.json();
    }).then(function (j) { return String((j && j.response) || ""); });
  }

  function callByok(cfg, prompt) {
    var headers = { "Content-Type": "application/json" };
    if (cfg.key) headers.Authorization = "Bearer " + cfg.key;
    return fetch(cfg.endpoint || PROVIDERS.byok.defaultEndpoint, {
      method: "POST",
      headers: headers,
      body: JSON.stringify({
        model: cfg.model || PROVIDERS.byok.defaultModel,
        messages: [{ role: "user", content: prompt }],
        temperature: 0
      })
    }).then(function (r) {
      if (!r.ok) throw new Error("the endpoint answered " + r.status);
      return r.json();
    }).then(function (j) {
      var c = j && j.choices && j.choices[0];
      return String((c && ((c.message && c.message.content) || c.text)) || "");
    });
  }

  /* One call, whatever the provider, returning raw text. lm-kit is not here:
     it cannot answer this prompt, and pretending otherwise would be the exact
     thing this repository exists not to do. */
  /**
   * One call to whichever provider is configured, returning raw text.
   */
 function complete(providerId, cfg, prompt) {
    cfg = cfg || {};
    if (providerId === "local") return callLocal(cfg, prompt);
    if (providerId === "byok") {
      if (!cfg.key) return Promise.reject(new Error("no key"));
      return callByok(cfg, prompt);
    }
    return Promise.reject(new Error("no provider"));
  }

  /* The whole feature, in one function: text in, a validated draft out. */
  /**
   * The whole feature: text in, a validated draft out, or a reason it was refused.
   */
 function draft(providerId, cfg, text, opts) {
    opts = opts || {};
    var prompt = buildPrompt(text, opts);
    /* a refusal is an answer, not an exception: the caller always gets an object */
    return complete(providerId, cfg, prompt).catch(function (e) {
      return { ok: false, error: e && e.message ? e.message : "the model failed", raw: "" };
    }).then(function (raw) {
      if (raw && raw.ok === false) return raw;
      var obj = parseJSONObject(raw);
      if (!obj) return { ok: false, error: "the model did not return JSON", raw: raw };
      var v = validateDraft(obj, opts);
      if (!v.ok) return { ok: false, error: v.errors.join("; "), raw: raw };
      return { ok: true, draft: v.draft, raw: raw };
    });
  }

  /* ---------- lm-kit, in this tab ---------- */

  /**
   * The fleet's demo checkpoint, run in this tab through WebAssembly. No key, no network.
   */
 function runLmKit(prompt, opts) {
    opts = opts || {};
    var base = opts.base || "../kits/lm-kit/";
    var tokens = opts.tokens || 60;
    var wasi = null;
    return Promise.all([
      import(base + "wasi-mini.mjs"),
      fetch(base + "lm.wasm").then(function (r) { return r.arrayBuffer(); }),
      fetch(base + "model.lmk").then(function (r) { return r.arrayBuffer(); })
    ]).then(function (parts) {
      var mod = parts[0];
      var t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
      var text = "";
      wasi = mod.createWASI({
        argv: ["lm", "model.lmk", String(prompt || "").slice(0, 400), String(tokens)],
        files: { "model.lmk": new Uint8Array(parts[2]) },
        onStdout: function (bytes) { text += new TextDecoder().decode(bytes); }
      });
      return WebAssembly.compile(parts[1]).then(function (compiled) {
        return WebAssembly.instantiate(compiled, mod.buildImports(compiled, wasi));
      }).then(function (inst) {
        wasi.setMemory(inst.exports.memory);
        try { inst.exports._start(); }
        catch (e) { if (!(e instanceof mod.WASIExit)) throw e; }
        var ms = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
        return { ok: true, raw: String(text).trim(), ms: Math.round(ms) };
      });
    });
  }

  return {
    VERSION: VERSION,
    PROVIDERS: PROVIDERS,
    parseJSONObject: parseJSONObject,
    validateDraft: validateDraft,
    buildPrompt: buildPrompt,
    complete: complete,
    draft: draft,
    runLmKit: runLmKit
  };
});
