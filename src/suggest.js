/* nidhi — filing suggestions.
 *
 * Given a draft and the records already in the vault, propose a folder and a few
 * tags. It never files anything: the app shows the suggestion and the person
 * decides. Everything here is pure and testable in Node.
 *
 * The maths is ml-kit's (tf-idf and cosine), not a model, not a network call.
 *
 * Tokens are found here rather than by ml-kit, because ml-kit's tokeniser is
 * [a-z0-9'] only — by design, since it is shared with the Latin repertory apps.
 * An app that ships Hindi and Gujarati cannot inherit that limit, so this file
 * finds the words with a Unicode pattern and hands ml-kit a *surrogate* of the
 * text: each distinct word becomes one stable ascii token, and the tf-idf and
 * cosine maths runs on those unchanged. Bag-of-words is all that maths needs, so
 * nothing is lost — the display still uses the original words.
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

  /* Unicode words: letters, combining marks and digits in any script, plus the
     apostrophe. The marks are the part that matters — a Devanagari word is a
     consonant plus its vowel signs, and without \p{M} every word is cut at its
     first matra ("शर्करा" became "शर" and "कर"). */
  var TOKEN_RE = /[\p{L}\p{M}\p{N}']+/gu;

  var STOP = {};
  ("the a an and or but if then than that this these those of in on at to for from with without by as is are was were be been being it its " +
   "i me my we our you your he she they them his her their not no yes do does did done have has had will would can could should may might " +
   "just also very really about into over under out up down more most less least some any all each other another there here when where which who whom what " +
   "after before during between through against above below again once always never often sometimes soon later early still back well better best worse worst " +
   "log note notes entry list today tomorrow yesterday new old get got make made see saw say said use used using one two three first last next " +
   "read reading write writing keep kept want need need way thing things time times day days week month year").split(" ")
    .concat(("और का के की को में से पर यह वह ये वे है हैं था थी थे नहीं एक दो तीन कि जो तो भी ही " +
             "कर करने करता करती लिए साथ बाद पहले आज कल अभी यहाँ वहाँ कुछ सब बहुत " +
             "અને નો ની નું ને માં થી પર આ તે છે હતું નથી એક બે ત્રણ કે જે તો પણ જ હાથ " +
             "કર કરવા કરે માટે સાથે પછી પહેલાં આજે ગઈકાલે હવે અહીં ત્યાં કંઈ બધું ઘણું").split(" "))
    .forEach(function (w) { STOP[w] = 1; });

  function ML() {
    if (typeof window !== "undefined" && window.MLKit) return window.MLKit;
    try { return require("../kits/ml-kit.js"); } catch (e) { return null; }
  }

  function text(rec) {
    return [rec.title || "", rec.sealed ? "" : (rec.body || ""), (rec.tags || []).join(" ")].join(" ").trim();
  }

  function tokens(s) {
    var m = String(s || "").toLowerCase().match(TOKEN_RE);
    return m || [];
  }

  /* One ascii token per distinct word, stable across calls, so ml-kit can index
     text it could not otherwise read. The mapping is per call: the surrogate only
     has to be consistent within the corpus it is built for. */
  function surrogate(tokensList) {
    var map = {};
    var next = 0;
    function token(t) {
      if (!(t in map)) map[t] = "w" + (next++).toString(36);
      return map[t];
    }
    return tokensList.map(function (list) { return list.map(token).join(" "); });
  }

  /* A term worth suggesting: long enough to mean something, not a stopword, not
     a bare number. The length floor is script-aware — a two-character Devanagari
     word carries more than a two-letter Latin one. */
  function useful(term) {
    if (STOP[term] || /^\d+$/.test(term)) return false;
    var latin = /^[a-z0-9']+$/.test(term);
    /* count code points, not UTF-16 units, so a two-glyph Devanagari word is two */
    var len = Array.from(term).length;
    return len >= (latin ? 3 : 2);
  }

  /* How many tokens does this text have at all? Zero means "cannot suggest". */
  /**
   * How many words a draft has, which is what decides whether it can be compared at all.
   */
 function tokenCount(s) { return tokens(s).length; }

  /* ---------- feedback ----------
     A suggestion that is rejected should not come back unchanged. Two signals are
     kept: a per-record list of what you turned down for this note, and a running
     count per folder and per tag. The counts only nudge the weight — a tag rejected
     once is not banned, because the next note may be exactly the one it fits. */
  /**
   * How much a folder or tag's past acceptances and rejections should count. A nudge, never a ban.
   */
 function weight(feedback, kind, key) {
    var f = (feedback && feedback[kind] && feedback[kind][key]) || null;
    if (!f) return 1;
    var accepted = Number(f.accepted) || 0;
    var rejected = Number(f.rejected) || 0;
    /* 1 + 0.25 per acceptance, -0.25 per rejection, never below a tenth: a thing
       can always earn its way back */
    return Math.max(0.1, 1 + accepted * 0.25 - rejected * 0.25);
  }

  function suppressFor(opts, recordId) {
    if (!opts || !opts.suppressed || !recordId) return {};
    var list = opts.suppressed[recordId] || [];
    var out = {};
    list.forEach(function (t) { out[t] = true; });
    return out;
  }

  /**
   * A folder and some tags for a draft, from the records that read most like it.
   */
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
      out.reason = "not enough words to compare";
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

    /* corpus: index 0 is the draft, so the draft is scored with the same idf.
       ml-kit sees surrogates; the records are mapped back by position. */
    var raw = [draftText].concat(live.map(text));
    var corpus = surrogate(raw.map(tokens));
    var index = ml.tfidf(corpus);
    var hits = ml.search(index, corpus[0], NEIGHBOURS + 1)
      .filter(function (h) { return h.i !== 0; })
      .slice(0, NEIGHBOURS);

    /* folder: the neighbours' folders, weighted by similarity */
    var tally = {}, total = 0;
    hits.forEach(function (h) {
      var rec = live[h.i - 1];
      if (!rec) return;
      tally[rec.folder] = (tally[rec.folder] || 0) + h.score * weight(opts.feedback, "folders", rec.folder);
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

    /* a tag you turned down for this note is not offered again for it */
    var hidden = suppressFor(opts, opts.recordId);
    out.tags = lexicalTags(draftText, live, ml).filter(function (t) {
      var name = typeof t === "string" ? t : t.tag;
      if (hidden[name]) return false;
      /* three net rejections across the vault and it stops being proposed, unless
         it is already a tag the vault uses */
      var f = (opts.feedback && opts.feedback.tags && opts.feedback.tags[name]) || null;
      if (f && (Number(f.rejected) || 0) - (Number(f.accepted) || 0) >= 3) return false;
      return true;
    });
    out.basis = out.basis.slice(0, 3);
    return out;
  }

  /* Tags in two passes: words the vault already uses as tags win, then the
     draft's own most distinctive words. Reusing a tag matters more than
     inventing a good one — a tag used once is a tag that never joins anything. */
  /**
   * Tags for a draft: words the vault already uses as tags first, then its own distinctive words.
   */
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
    weight: weight,
    lexicalTags: lexicalTags,
    tokenCount: tokenCount,
    _text: text
  };
});
