/* nidhi — filing suggestions.
 *
 * Given a draft and the records already in the vault, propose a folder and a few
 * tags. It never files anything: the app shows the suggestion and the person
 * decides. Everything here is pure and testable in Node.
 *
 * The maths is ml-kit's (tf-idf and cosine), not a model, not a network call.
 *
 * One honest limit: ml-kit tokenises [a-z0-9'] only, so text written entirely in
 * Devanagari or Gujarati produces no tokens and therefore no suggestions. The app
 * says so rather than silently suggesting nothing.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiSuggest = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.2.0";
  var FOLDERS = ["inbox", "notes", "learning", "finance", "health", "relationships"];
  var MIN_SCORE = 0.06;        /* below this the neighbours are noise */
  var NEIGHBOURS = 5;
  var MAX_TAGS = 5;

  var STOP = {};
  ("the a an and or but if then than that this these those of in on at to for from with without by as is are was were be been being it its " +
   "i me my we our you your he she they them his her their not no yes do does did done have has had will would can could should may might " +
   "just also very really about into over under out up down more most less least some any all each other another there here when where which who whom what " +
   "after before during between through against above below again once always never often sometimes soon later early still back well better best worse worst " +
   "log note notes entry list today tomorrow yesterday new old get got make made see saw say said use used using one two three first last next " +
   "read reading write writing keep kept want need need way thing things time times day days week month year").split(" ")
    .forEach(function (w) { STOP[w] = 1; });

  function ML() {
    if (typeof window !== "undefined" && window.MLKit) return window.MLKit;
    try { return require("../kits/ml-kit.js"); } catch (e) { return null; }
  }

  function text(rec) {
    return [rec.title || "", rec.sealed ? "" : (rec.body || ""), (rec.tags || []).join(" ")].join(" ").trim();
  }

  function tokens(s) {
    return String(s || "").toLowerCase().match(/[a-z0-9']+/g) || [];
  }

  function useful(term) {
    return term.length >= 3 && !STOP[term] && !/^\d+$/.test(term);
  }

  /* How many tokens does this text have at all? Zero means "cannot suggest". */
  function tokenCount(s) { return tokens(s).length; }

  function suggest(draft, records, opts) {
    opts = opts || {};
    var ml = opts.ml || ML();
    var draftText = typeof draft === "string" ? draft : text(draft || {});
    var live = (records || []).filter(function (r) { return !r.deleted && !r.sealed; });

    var out = {
      folder: "inbox",
      folderConfidence: 0,
      tags: [],
      basis: [],
      reason: "",
      canSuggest: tokenCount(draftText) >= 2
    };

    if (!out.canSuggest) {
      out.reason = "not enough Latin-script words to compare";
      return out;
    }
    if (!ml || !ml.tfidf || !ml.search) {
      out.reason = "ml-kit is not loaded";
      return out;
    }
    if (!live.length) {
      out.reason = "no other records to compare against yet";
      out.tags = lexicalTags(draftText, [], ml);
      return out;
    }

    /* corpus: index 0 is the draft, so the draft is scored with the same idf */
    var corpus = [draftText].concat(live.map(text));
    var index = ml.tfidf(corpus);
    var hits = ml.search(index, draftText, NEIGHBOURS + 1)
      .filter(function (h) { return h.i !== 0; })
      .slice(0, NEIGHBOURS);

    /* folder: the neighbours' folders, weighted by similarity */
    var tally = {}, total = 0;
    hits.forEach(function (h) {
      var rec = live[h.i - 1];
      if (!rec) return;
      tally[rec.folder] = (tally[rec.folder] || 0) + h.score;
      total += h.score;
      if (h.score > 0.02) out.basis.push({ title: rec.title || "(untitled)", folder: rec.folder, score: round(h.score) });
    });
    var best = null, bestScore = 0;
    Object.keys(tally).forEach(function (f) {
      if (FOLDERS.indexOf(f) === -1) return;
      if (tally[f] > bestScore) { bestScore = tally[f]; best = f; }
    });
    if (best && bestScore >= MIN_SCORE) {
      out.folder = best;
      out.folderConfidence = round(Math.min(1, bestScore / (total || 1)));
    } else {
      out.reason = "nothing similar enough yet";
    }

    out.tags = lexicalTags(draftText, live, ml);
    out.basis = out.basis.slice(0, 3);
    return out;
  }

  /* Tags in two passes: words the vault already uses as tags win, then the
     draft's own most distinctive words. Reusing a tag matters more than
     inventing a good one — a tag used once is a tag that never joins anything. */
  function lexicalTags(draftText, live, ml) {
    var toks = tokens(draftText);
    var present = {};
    toks.forEach(function (t) { present[t] = 1; });

    var existing = {};
    live.forEach(function (r) { (r.tags || []).forEach(function (g) { existing[g] = (existing[g] || 0) + 1; }); });

    var out = [];
    Object.keys(existing)
      .filter(function (g) { return present[g] || (g.indexOf(" ") === -1 && present[g.replace(/s$/, "")]); })
      .sort(function (a, b) { return existing[b] - existing[a] || a.localeCompare(b); })
      .forEach(function (g) { if (out.length < MAX_TAGS && out.indexOf(g) === -1) out.push(g); });

    /* distinctiveness: a word scores by how rare it is across the vault */
    var df = {};
    live.forEach(function (r) {
      var seen = {};
      tokens(text(r)).forEach(function (t) { if (!seen[t]) { seen[t] = 1; df[t] = (df[t] || 0) + 1; } });
    });
    var scored = {};
    toks.forEach(function (t) {
      if (!useful(t) || existing[t] || out.indexOf(t) !== -1) return;
      var idf = Math.log((1 + live.length) / (1 + (df[t] || 0))) + 1;
      scored[t] = (scored[t] || 0) + idf;
    });
    Object.keys(scored)
      .sort(function (a, b) { return scored[b] - scored[a] || a.localeCompare(b); })
      .forEach(function (t) { if (out.length < MAX_TAGS) out.push(t); });

    return out;
  }

  function round(n) { return Math.round(n * 1000) / 1000; }

  return {
    VERSION: VERSION,
    FOLDERS: FOLDERS,
    suggest: suggest,
    lexicalTags: lexicalTags,
    tokenCount: tokenCount,
    _text: text
  };
});
