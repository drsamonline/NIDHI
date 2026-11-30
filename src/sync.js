/* nidhi — sync.
 *
 * Two halves, and only one of them needs a network.
 *
 * The merge half is pure: given what arrived from another device and what is
 * here, decide what to add, what to merge and what to leave alone. It runs on
 * the import path too, so the rules are the same whether the other device is a
 * file or a socket.
 *
 * The transport half is a thin wrapper over lan-kit: a room on the local Wi-Fi,
 * Server-Sent Events down and POST up. It is optional. The app works with no
 * host at all, and the host is a separate process you start yourself.
 *
 * What this is not: conflict-free. Two people editing the same record at the
 * same moment get the newer text and a line in the conflict log, not a merge of
 * both paragraphs. There is no CRDT here and the UI does not pretend otherwise.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Mohin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiSync = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";
  var PROTOCOL = "nidhi/v1";

  function Model() {
    if (typeof window !== "undefined" && window.Nidhi) return window.Nidhi;
    try { return require("./nidhi.js"); } catch (e) { return null; }
  }

  /* ---------- the merge half (pure) ---------- */

  /* Apply what another device sent. Returns the records to write plus a log of
     what happened, so the app can say "3 merged, 1 new" instead of silently
     changing things under the reader. */
  /**
   * Apply what another device sent. Returns the records to write and a log of what happened, including a branch left for the person to decide.
   */
 function mergeIncoming(records, incoming, opts) {
    opts = opts || {};
    var N = opts.Nidhi || Model();
    var now = opts.now == null ? Date.now() : opts.now;
    var log = { added: [], merged: [], updated: [], identical: [], rejected: [], asked: [] };

    if (!N) return { records: records || [], log: log, ok: false, error: "the record model is not loaded" };
    if (!Array.isArray(incoming)) return { records: records || [], log: log, ok: false, error: "no records in the message" };

    var res = N.reconcile(incoming, records || []);
    var out = (records || []).slice();

    res.fresh.forEach(function (r) { out.push(r); log.added.push(r.id); });

    /* a version that dominates the local copy is simply newer: apply it */
    (res.updated || []).forEach(function (r) {
      for (var i = 0; i < out.length; i++) { if (out[i].id === r.id) { out[i] = r; break; } }
      log.updated.push(r.id);
    });
    res.identical.forEach(function (id) { log.identical.push(id); });
    res.invalid.forEach(function (x) { log.rejected.push(x); });

    res.conflicts.forEach(function (c) {
      /* With `ask`, a record edited on both sides is left exactly as it is and
         handed back, so the person chooses. Newest-wins is right for a machine
         exchange and wrong for someone's records. */
      if (opts.ask) {
        log.asked.push({ local: c.local, remote: c.remote, fields: c.fields });
        return;
      }
      /* field-level, newest wins, tags unioned — the same rule the import
         review offers, applied without asking because both sides are here */
      var merged = c.merged;
      merged.updated = new Date(now).toISOString();
      for (var i = 0; i < out.length; i++) {
        if (out[i].id === merged.id) { out[i] = merged; break; }
      }
      log.merged.push({ id: merged.id, title: merged.title, fields: c.fields });
    });

    return { records: out, log: log, ok: true, error: null };
  }

  /* What to put on the wire. Only the records, never the settings, never a
     sealed record's cipher unless it changed — the other device needs the
     record, not the app. */
  /**
   * What goes on the wire: the records, never the settings.
   */
 function envelope(records, opts) {
    opts = opts || {};
    return {
      type: PROTOCOL,
      device: opts.device || "device",
      sent: new Date(opts.now == null ? Date.now() : opts.now).toISOString(),
      count: (records || []).length,
      records: records || []
    };
  }

  /* Read a message off the wire. Anything that is not this protocol is ignored
     rather than guessed at. */
  /**
   * An incoming message validated, or a reason it is not one.
   */
 function readEnvelope(msg) {
    if (!msg || typeof msg !== "object") return null;
    if (msg.type !== PROTOCOL) return null;
    if (!Array.isArray(msg.records)) return null;
    return msg;
  }

  /* ---------- pairing ----------
     Three fields typed on a phone is three chances to mistype an IP address. The
     host prints one line; the app accepts it in the address field and fills the
     rest. A QR of the same string would be better and is the next step — this is
     the encoding a QR would carry, not a substitute for one. */
  /**
   * Address, room and PIN in one line, so pairing is one paste instead of three fields.
   */
 function pairCode(cfg) {
    cfg = cfg || {};
    var payload = { u: String(cfg.url || ""), p: String(cfg.pin || ""), r: String(cfg.room || "nidhi") };
    var text = JSON.stringify(payload);
    var b64 = (typeof btoa === "function")
      ? btoa(unescape(encodeURIComponent(text)))
      : (typeof Buffer !== "undefined" ? Buffer.from(text, "utf8").toString("base64") : "");
    return "nidhi:" + b64.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  }

  /**
   * A pairing line back into its three parts, or null if it is not one.
   */
 function parsePairCode(text) {
    var s = String(text || "").trim();
    if (s.indexOf("nidhi:") !== 0) return null;
    var b64 = s.slice(6).replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var json;
    try {
      json = (typeof atob === "function") ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, "base64").toString("utf8");
    } catch (e) { return null; }
    var obj;
    try { obj = JSON.parse(json); } catch (e) { return null; }
    if (!obj || !/^https?:\/\//.test(String(obj.u || ""))) return null;
    return { url: String(obj.u), pin: String(obj.p || ""), room: String(obj.r || "nidhi") };
  }

  /* ---------- the transport half (optional) ---------- */

  /* Knock before joining.
     lan-kit's PIN gates POSTing, not reading: the event stream is open to
     anyone who can reach the host. So a PIN only stops other people *writing*
     to the room, and the app must not claim more than that. This probe posts a
     message no client will act on, which is the only way to find out whether
     the PIN is right before the app starts trusting the room. */
  /**
   * Ask a host whether it is there and whether the PIN is right, before joining.
   */
 function probe(url, pin, opts) {
    var base = String(url || "").replace(/\/+$/, "");
    if (!/^https?:\/\//.test(base)) return Promise.resolve({ ok: false, error: "the address must start with http://" });
    var body = { type: "nidhi/probe", board: (opts && opts.room) || "nidhi", pin: pin || "" };
    return fetch(base + "/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      if (r.status === 403) return { ok: false, error: "the host refused that PIN" };
      if (!r.ok) return { ok: false, error: "the host answered " + r.status };
      return r.json().then(function (j) { return { ok: true, clients: j && j.clients }; })
        .catch(function () { return { ok: true, clients: null }; });
    }).catch(function (e) {
      return { ok: false, error: "cannot reach the host: " + (e && e.message ? e.message : "no answer") };
    });
  }

  /**
   * Open a connection to a host. Optional — the app is complete without one.
   */
 function connect(opts) {
    opts = opts || {};
    var Lan = (typeof window !== "undefined" && window.Lan) || null;
    if (!Lan || !Lan.client) return { ok: false, error: "lan-kit is not loaded", close: function () {}, send: function () {} };

    var handle = { ok: true, error: null, status: "connecting", peer: null };
    var client = Lan.client({
      url: opts.url,
      board: opts.room || "nidhi",
      pin: opts.pin || "",
      onOpen: function (hello) {
        handle.status = "connected";
        handle.peer = hello && hello.room;
        if (opts.onStatus) opts.onStatus(handle);
        if (opts.onOpen) opts.onOpen(hello);
      },
      onMessage: function (msg) {
        var env = readEnvelope(msg);
        if (env && opts.onRecords) opts.onRecords(env);
      },
      onError: function (e) {
        handle.status = "error";
        handle.error = (e && e.message) || "connection failed";
        if (opts.onStatus) opts.onStatus(handle);
      }
    });

    handle.send = function (records) {
      try { client.send(envelope(records, { device: opts.device })); return true; }
      catch (e) { handle.error = e.message; return false; }
    };
    handle.close = function () { try { client.close(); } catch (e) {} handle.status = "closed"; };
    return handle;
  }

  return {
    VERSION: VERSION,
    PROTOCOL: PROTOCOL,
    mergeIncoming: mergeIncoming,
    envelope: envelope,
    pairCode: pairCode,
    parsePairCode: parsePairCode,
    readEnvelope: readEnvelope,
    connect: connect,
    probe: probe
  };
});
