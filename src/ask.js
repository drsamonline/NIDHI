/* nidhi — ask the vault.
 *
 * Two halves, and the first one always works.
 *
 *   search()   the question against the records, ranked, with a snippet of the
 *              place that matched. No model, no network, no key.
 *   prompt()   the same hits, numbered, as the context for a model that is
 *              configured — and citations() checks the answer against them.
 *
 * The rule this is built around: an answer that does not name where it came from
 * is not shown. With a model you get a short answer and the records it used; with
 * no model you get the records, which is the part that was true anyway.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiAsk = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  /* Words that carry no meaning for retrieval. Kept short on purpose: a stoplist
     that is too clever throws away the word that mattered. */
  var STOP = ("a an and are as at be but by for from has have how i if in into is it its " +
    "me my of on or that the their there they this to was were what when where which who " +
    "why will with you your about did do does").split(" ");

  /* \p{M} matters: vowel signs and the virama are combining marks, not letters, so
     without it every Devanagari word is cut at its first matra — शर्करा becomes
     शर and कर, and the question stops meaning anything. */
  function words(text) {
    return String(text || "").toLowerCase().match(/[\p{L}\p{M}\p{N}']+/gu) || [];
  }

  /**
   * The words in a question worth searching for: lowercased, de-duplicated, stopwords removed. Includes combining marks, so Devanagari is not cut at its first matra.
   */
 function terms(question) {
    var seen = {}, out = [];
    words(question).forEach(function (w) {
      if (w.length < 2 || STOP.indexOf(w) !== -1 || seen[w]) return;
      seen[w] = 1;
      out.push(w);
    });
    return out;
  }

  /* The snippet around the first place a term appears, so a hit shows its reason
     rather than its title. */
  /**
   * A window of text around the first place a term appears, so a hit shows its reason rather than its title.
   */
 function snippet(text, termsIn, width) {
    var body = String(text || "");
    width = width || 160;
    var lower = body.toLowerCase();
    var at = -1;
    termsIn.forEach(function (t) {
      var i = lower.indexOf(t);
      if (i !== -1 && (at === -1 || i < at)) at = i;
    });
    if (at === -1) return body.slice(0, width) + (body.length > width ? "\u2026" : "");
    var start = Math.max(0, at - Math.floor(width / 3));
    var piece = body.slice(start, start + width).replace(/\s+/g, " ").trim();
    return (start > 0 ? "\u2026" : "") + piece + (start + width < body.length ? "\u2026" : "");
  }

  /* Ranked by how many of the question's words a record contains, with the title
     weighted above the body and a tag above both — the same instinct as the search
     box, applied to a sentence rather than a keyword. */
  /**
   * Rank the records against a question: title above tag, tag above body. No model, no network.
   */
 function search(records, question, opts) {
    opts = opts || {};
    var limit = opts.limit || 6;
    var ts = terms(question);
    if (!ts.length) return { hits: [], terms: [], note: "no words to look for" };

    var hits = [];
    (records || []).forEach(function (r) {
      if (!r || r.deleted || r.purged || r.sealed) return;
      var title = String(r.title || "").toLowerCase();
      var body = String(r.body || "").toLowerCase();
      var tagList = Array.isArray(r.tags) ? r.tags : String(r.tags || "").split(",");
      var tags = tagList.join(" ").toLowerCase();
      var score = 0, matched = [];
      ts.forEach(function (t) {
        var s = 0;
        if (title.indexOf(t) !== -1) s += 3;
        if (tags.indexOf(t) !== -1) s += 2;
        if (body.indexOf(t) !== -1) s += 1;
        if (s) { score += s; matched.push(t); }
      });
      if (!score) return;
      hits.push({
        record: r,
        score: score,
        matched: matched,
        snippet: snippet(r.body, matched) || snippet(r.title, matched)
      });
    });

    hits.sort(function (a, b) {
      return b.score - a.score || String(a.record.title).localeCompare(String(b.record.title));
    });
    return { hits: hits.slice(0, limit), terms: ts, total: hits.length, note: null };
  }

  /* The context a model gets: numbered, truncated, and nothing else. It is given
     the records and asked to answer from them, not from what it happens to know. */
  /**
   * The numbered context a model is given, with the rules it must follow: answer only from these, cite them.
   */
 function prompt(question, hits, opts) {
    opts = opts || {};
    var max = opts.maxChars || 1200;
    var sources = (hits || []).map(function (h, i) {
      var body = String(h.record.body || "").slice(0, max);
      return "[" + (i + 1) + "] " + (h.record.title || "(untitled)") +
        (h.record.tags && h.record.tags.length ? " (tags: " + h.record.tags.join(", ") + ")" : "") +
        "\n" + body;
    }).join("\n\n");

    return [
      "Answer the question using only the numbered records below. If they do not contain the answer, say so plainly.",
      "Cite the records you use as [1], [2] and so on. Never cite a number that is not below.",
      "Two or three sentences. No preamble.",
      "",
      "RECORDS:",
      sources || "(none)",
      "",
      "QUESTION: " + String(question || "")
    ].join("\n");
  }

  /* Which sources an answer actually used, and whether it used any at all. An
     answer with no citation is not shown — that is the rule this module exists for. */
  /**
   * Which sources an answer actually used, whether it used none, and whether it cited a number that does not exist.
   */
 function citations(answer, hits) {
    var text = String(answer || "");
    var used = [];
    var re = /\[(\d{1,2})\]/g, m;
    while ((m = re.exec(text)) !== null) {
      var n = Number(m[1]);
      if (n >= 1 && n <= (hits || []).length && used.indexOf(n) === -1) used.push(n);
    }
    used.sort(function (a, b) { return a - b; });
    return {
      used: used,
      records: used.map(function (n) { return hits[n - 1].record; }),
      uncited: used.length === 0,
      invented: (function () {
        var bad = [];
        var re2 = /\[(\d{1,2})\]/g, m2;
        while ((m2 = re2.exec(text)) !== null) {
          var k = Number(m2[1]);
          if (k < 1 || k > (hits || []).length) bad.push(k);
        }
        return bad;
      })()
    };
  }

  return {
    VERSION: VERSION,
    terms: terms,
    snippet: snippet,
    search: search,
    prompt: prompt,
    citations: citations
  };
});
