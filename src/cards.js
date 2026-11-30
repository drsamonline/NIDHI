/* nidhi — learning cards.
 *
 * A record in the learning folder is a card: the title is the front, the text is
 * the back. Scheduling is srs-kit's SM-2, stored on the record itself, so a card
 * travels with its history through export, import and merge.
 *
 * Pure and DOM-free. PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiCards = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";
  var FOLDER = "learning";
  var DAY = 86400000;

  function Srs() {
    if (typeof window !== "undefined" && window.Srs) return window.Srs;
    try { return require("../kits/srs-kit.js"); } catch (e) { return null; }
  }

  function isCard(rec) {
    return !!(rec && !rec.deleted && !rec.sealed && rec.folder === FOLDER);
  }

  /* The card object, or a fresh one. Never mutates the record. */
  function cardFor(rec, srs) {
    srs = srs || Srs();
    var base = (rec && rec.srs) || null;
    if (!srs) return base || { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: 0, last: 0 };
    return srs.newCard(base || {});
  }

  /* A card with no schedule yet is due immediately — a new card is not a
     card you have already learned. */
  function isDue(rec, now) {
    var c = cardFor(rec);
    if (!c.last) return true;
    return (c.due || 0) <= now;
  }

  /* A deck is a tag. It is the grouping the vault already has, it costs nothing to
     add to a card, and it means a deck can be studied without moving records
     around. A card with two tags is in two decks, which is right: it belongs to
     both. `deck` of "" or "all" is the whole queue. */
  function inDeck(rec, deck) {
    if (!deck || deck === "all") return true;
    return (rec.tags || []).indexOf(deck) !== -1;
  }

  function decks(records, now) {
    now = now == null ? Date.now() : now;
    var cards = (records || []).filter(isCard);
    var byTag = {}, out = [];

    cards.forEach(function (r) {
      var c = cardFor(r);
      (r.tags || []).forEach(function (tag) {
        byTag[tag] = byTag[tag] || { deck: tag, total: 0, due: 0, learned: 0 };
        byTag[tag].total++;
        if (isDue(r, now)) byTag[tag].due++;
        if (c.reps > 0) byTag[tag].learned++;
      });
    });

    Object.keys(byTag).forEach(function (k) { out.push(byTag[k]); });
    out.sort(function (a, b) { return b.due - a.due || b.total - a.total || a.deck.localeCompare(b.deck); });

    var all = { deck: "all", total: cards.length, due: 0, learned: 0 };
    cards.forEach(function (r) {
      if (isDue(r, now)) all.due++;
      if (cardFor(r).reps > 0) all.learned++;
    });
    /* `unseen` is what the stats line shows, so a deck has to carry it too */
    [all].concat(out).forEach(function (d) { d.unseen = d.total - d.learned; });
    return [all].concat(out);
  }

  function due(records, now, opts) {
    now = now == null ? Date.now() : now;
    var deck = opts && opts.deck;
    return (records || []).filter(isCard).filter(function (r) { return inDeck(r, deck); })
      .filter(function (r) { return isDue(r, now); })
      .sort(function (a, b) {
        var ca = cardFor(a), cb = cardFor(b);
        return (ca.due || 0) - (cb.due || 0) || String(a.title).localeCompare(String(b.title));
      });
  }

  /* Grade a card. quality is SM-2's 0..5; the app offers three buttons that map
     to 2 (forgot), 4 (good) and 5 (easy). Returns a NEW record — the caller saves
     it, this never writes. */
  function grade(rec, quality, now, srs) {
    srs = srs || Srs();
    now = now == null ? Date.now() : now;
    var card = cardFor(rec, srs);
    var next = srs ? srs.review(card, quality, now) : card;
    var out = {};
    Object.keys(rec).forEach(function (k) { out[k] = rec[k]; });
    out.srs = {
      ease: next.ease,
      interval: next.interval,
      reps: next.reps,
      lapses: next.lapses,
      due: next.due,
      last: next.last
    };
    out.reviewed = new Date(now).toISOString();
    out.updated = new Date(now).toISOString();
    return out;
  }

  function stats(records, now) {
    now = now == null ? Date.now() : now;
    var cards = (records || []).filter(isCard);
    var d = 0, learned = 0, next = null;
    cards.forEach(function (r) {
      var c = cardFor(r);
      if (isDue(r, now)) d++;
      if (c.reps > 0) learned++;
      if (c.due && (!next || c.due < next)) next = c.due;
    });
    return {
      total: cards.length,
      due: d,
      learned: learned,
      unseen: cards.length - learned,
      nextDue: next
    };
  }

  /* The three buttons the review screen shows, in SM-2 terms. */
  var GRADES = [
    { key: "again", label: "Again", quality: 2, hint: "did not recall it" },
    { key: "good", label: "Good", quality: 4, hint: "recalled it" },
    { key: "easy", label: "Easy", quality: 5, hint: "recalled it easily" }
  ];

  return {
    VERSION: VERSION,
    FOLDER: FOLDER,
    GRADES: GRADES,
    isCard: isCard,
    cardFor: cardFor,
    isDue: isDue,
    due: due,
    decks: decks,
    inDeck: inDeck,
    grade: grade,
    stats: stats
  };
});
