/* nidhi — a small bucket, for a small host.
 *
 * The sync host is a thing on a network that answers whatever it is asked. It needs
 * a ceiling: a size for one message, and a rate for one address. This is a token
 * bucket per remote address, small enough to read in one sitting.
 *
 * It is deliberately not a WAF. It stops a runaway loop and a casual flood; it does
 * not stop anyone determined, and on a LAN that distinction is honest rather than
 * disappointing.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiLimit = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  /* tokens: how many requests may burst; perMs: how long one token takes back. */
  /**
   * A token bucket: a burst allowance and a refill rate, per key, with a bound on how many keys it remembers.
   */
 function bucket(opts) {
    opts = opts || {};
    var capacity = opts.capacity == null ? 20 : opts.capacity;
    var refillMs = opts.refillMs == null ? 3000 : opts.refillMs;
    var maxKeys = opts.maxKeys == null ? 500 : opts.maxKeys;
    var state = new Map();

    function now() { return Date.now(); }

    function entry(key, t) {
      var e = state.get(key);
      if (!e) {
        if (state.size >= maxKeys) {
          /* forget the oldest rather than growing without limit: a flood from many
             addresses must not become a memory leak */
          var oldest = null, oldestAt = Infinity;
          state.forEach(function (v, k) { if (v.at < oldestAt) { oldestAt = v.at; oldest = k; } });
          if (oldest !== null) state.delete(oldest);
        }
        e = { tokens: capacity, at: t };
        state.set(key, e);
      }
      return e;
    }

    /* Returns {ok, retryAfter}. One token per call. */
    function take(key, t) {
      t = t == null ? now() : t;
      var e = entry(key, t);
      var elapsed = t - e.at;
      if (elapsed > 0) {
        var gained = Math.floor(elapsed / refillMs);
        if (gained > 0) {
          e.tokens = Math.min(capacity, e.tokens + gained);
          e.at = t;
        }
      }
      if (e.tokens <= 0) {
        var wait = Math.max(1, Math.ceil((refillMs - (t - e.at)) / 1000));
        return { ok: false, retryAfter: wait, tokens: 0 };
      }
      e.tokens--;
      return { ok: true, retryAfter: 0, tokens: e.tokens };
    }

    function size() { return state.size; }
    function reset() { state.clear(); }

    return { take: take, size: size, reset: reset, capacity: capacity, refillMs: refillMs };
  }

  return { VERSION: VERSION, bucket: bucket };
});
