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

  /**
   * True for a live record in the learning folder — anything else is not a card, whatever it contains.
   */
 function isCard(rec) {
    return !!(rec && !rec.deleted && !rec.sealed && rec.folder === FOLDER);
  }

  /* The card object, or a fresh one. Never mutates the record. */
  /**
   * The scheduling state for a record, normalised. A record with no `srs` gets a fresh card, so callers never have to check.
   */
 function cardFor(rec, srs) {
    srs = srs || Srs();
    var base = (rec && rec.srs) || null;
    if (!srs) return base || { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: 0, last: 0 };
    return srs.newCard(base || {});
  }

  /* A card with no schedule yet is due immediately — a new card is not a
     card you have already learned. */
  /**
   * Is this card due? A card that has never been answered is always due — a new card is not one you have already learned.
   */
 function isDue(rec, now) {
    var c = cardFor(rec);
    if (!c.last) return true;
    return (c.due || 0) <= now;
  }

  /* A deck is a tag. It is the grouping the vault already has, it costs nothing to
     add to a card, and it means a deck can be studied without moving records
     around. A card with two tags is in two decks, which is right: it belongs to
     both. `deck` of "" or "all" is the whole queue. */
  /**
   * Is this card in the given deck? A deck is a tag, and a card with two tags is in both.
   */
 function inDeck(rec, deck) {
    if (!deck || deck === "all") return true;
    return (rec.tags || []).indexOf(deck) !== -1;
  }

  /* ---------- leeches ----------
     A card failed eight times has not been learned by being shown again; it has
     been learned by being rewritten, or it should not be a card. Rather than
     serving it forever, it is set aside — visibly, with the reason, and with a way
     back — so the queue stops being a treadmill. */
  var LEECH_AT = 8;

  /**
   * Has this card been failed enough times that showing it again is not teaching it?
   */
 function isLeech(rec, at) {
    var c = cardFor(rec);
    return (c.lapses || 0) >= (at == null ? LEECH_AT : at);
  }

  /**
   * Is this card set aside?
   */
 function suspended(rec) {
    return !!(rec && rec.srs && rec.srs.suspended);
  }

  /**
   * The cards that are leeches and not yet set aside, worst first.
   */
 function leeches(records, at) {
    return (records || []).filter(isCard).filter(function (r) { return isLeech(r, at) && !suspended(r); })
      .sort(function (a, b) { return (cardFor(b).lapses || 0) - (cardFor(a).lapses || 0); });
  }

  /**
   * A copy of the record with the card set aside: out of the queue, and reversible.
   */
 function suspend(rec, now) {
    var out = {};
    Object.keys(rec).forEach(function (k) { out[k] = rec[k]; });
    out.srs = Object.assign({}, cardFor(rec), { suspended: true });
    out.updated = new Date(now == null ? Date.now() : now).toISOString();
    return out;
  }

  /**
   * Bring a card back. The failures are cleared and it is due tomorrow rather than immediately, so it is not failed again on the way in.
   */
 function resume(rec, now) {
    var out = {};
    Object.keys(rec).forEach(function (k) { out[k] = rec[k]; });
    var c = Object.assign({}, cardFor(rec));
    delete c.suspended;
    /* coming back is a fresh start at the same ease, not a card that is still due
       for the failure that sent it away */
    c.lapses = 0;
    c.interval = 1;
    c.due = (now == null ? Date.now() : now) + 86400000;
    out.srs = c;
    out.updated = new Date(now == null ? Date.now() : now).toISOString();
    return out;
  }

  /* Reviews per day, newest last, for the last `days` days. A day with no reviews
     is present with a zero, because a gap is information. */
  /**
   * Reviews per day for the last `days` days, with a day that had none present at zero — a gap is information.
   */
 function history(records, days, now) {
    days = days || 14;
    now = now == null ? Date.now() : now;
    var byDay = {};
    for (var i = days - 1; i >= 0; i--) {
      byDay[new Date(now - i * 86400000).toISOString().slice(0, 10)] = { date: null, n: 0, again: 0, good: 0, easy: 0 };
    }
    (records || []).filter(isCard).forEach(function (r) {
      ((r.srs && r.srs.history) || []).forEach(function (h) {
        var day = new Date(h.at).toISOString().slice(0, 10);
        var slot = byDay[day];
        if (!slot) return;
        slot.n++;
        if (h.q < 3) slot.again++;
        else if (h.q < 5) slot.good++;
        else slot.easy++;
      });
    });
    return Object.keys(byDay).sort().map(function (k) {
      var d = byDay[k];
      d.date = k;
      return d;
    });
  }

  /* The cards that keep coming back, worst first. */
  /**
   * The cards with the most lapses, worst first, for the panel under the queue.
   */
 function hardest(records, n) {
    return (records || []).filter(isCard)
      .map(function (r) { return { record: r, lapses: cardFor(r).lapses || 0, reps: cardFor(r).reps || 0 }; })
      .filter(function (x) { return x.lapses > 0; })
      .sort(function (a, b) { return b.lapses - a.lapses || b.reps - a.reps; })
      .slice(0, n || 5);
  }

  /**
   * The vault's decks, which are its tags: one per tag with how many cards, how many are due and how many have been seen, plus an `all` entry first.
   */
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

  /**
   * The cards to study now, soonest first, optionally narrowed to one deck. Suspended cards are left out unless asked for.
   */
 function due(records, now, opts) {
    now = now == null ? Date.now() : now;
    var deck = opts && opts.deck;
    var withLeeches = !!(opts && opts.leeches);
    return (records || []).filter(isCard).filter(function (r) { return inDeck(r, deck); })
      .filter(function (r) { return withLeeches || !suspended(r); })
      .filter(function (r) { return isDue(r, now); })
      .sort(function (a, b) {
        var ca = cardFor(a), cb = cardFor(b);
        return (ca.due || 0) - (cb.due || 0) || String(a.title).localeCompare(String(b.title));
      });
  }

  /* Grade a card. quality is SM-2's 0..5; the app offers three buttons that map
     to 2 (forgot), 4 (good) and 5 (easy). Returns a NEW record — the caller saves
     it, this never writes. */
  /**
   * Apply an answer (SM-2 quality 0–5) and return a new record. The caller saves it; nothing here touches storage.
   */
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
    /* A short history, because "how many did I do today" and "which card keeps
       beating me" cannot be answered from the latest state alone. Fifty entries
       is months of reviews for one card and costs a few kilobytes. */
    var hist = (rec.srs && rec.srs.history) || [];
    hist = hist.concat([{ at: now, q: quality }]).slice(-50);
    out.srs.history = hist;
    if (rec.srs && rec.srs.suspended) out.srs.suspended = true;
    out.reviewed = new Date(now).toISOString();
    out.updated = new Date(now).toISOString();
    return out;
  }

  /**
   * Totals for the review view: how many cards, how many due, how many seen, how many not.
   */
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
    isLeech: isLeech,
    leeches: leeches,
    suspend: suspend,
    resume: resume,
    suspended: suspended,
    history: history,
    hardest: hardest,
    LEECH_AT: LEECH_AT,
    inDeck: inDeck,
    grade: grade,
    stats: stats
  };
});
