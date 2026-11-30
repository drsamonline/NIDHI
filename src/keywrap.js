/* nidhi — keep the model key out of plain sight.
 *
 * A key in local storage is readable by any script on the page. That is not a
 * theoretical risk on a page that also renders whatever a model returns. Wrapping
 * it with a passphrase means the stored value is useless without the passphrase,
 * which lives in the person's head and not on the disk.
 *
 * This is the same crypto the vault already uses for sealed records — PBKDF2 and
 * AES-256-GCM from crypto-kit — so there is one implementation to trust, not two.
 *
 * What it does not do: it does not stop a script that runs while the vault is
 * unlocked from reading the key out of memory. It stops the key being read from
 * storage at rest, which is the case that survives closing the tab.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiKeyWrap = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";
  var MIN_PASSPHRASE = 8;

  /* The shape stored in local storage when a key is wrapped. `v` is here so a
     future change can tell an old envelope from a new one instead of guessing. */
  /**
   * The shape stored when a key is wrapped: a version, the ciphertext and a hint that identifies the key without revealing it.
   */
 function envelope(cipher, hint) {
    return { v: 1, cipher: String(cipher || ""), hint: String(hint || "") };
  }

  /**
   * Is this a wrapped key, or just something in storage?
   */
 function looksWrapped(value) {
    return !!(value && typeof value === "object" && value.v === 1 && typeof value.cipher === "string" && value.cipher);
  }

  /* A hint is shown when a passphrase is needed. It must not be the key, or part of
     it — the last four characters of an API key are enough to identify which key it
     is and not enough to use it. */
  /**
   * The last four characters of a key, for showing which key is stored. Never enough to use it.
   */
 function hintFor(key) {
    var s = String(key || "");
    if (s.length <= 4) return "";
    return "\u2026" + s.slice(-4);
  }

  /**
   * Is this passphrase long enough to be worth deriving from?
   */
 function checkPassphrase(passphrase) {
    var p = String(passphrase || "");
    if (p.length < MIN_PASSPHRASE) return { ok: false, error: "too short" };
    return { ok: true, error: null };
  }

  /* CK is crypto-kit. Passed in rather than imported, so the caller owns the
     dependency and a test can supply its own. */
  /**
   * Encrypt a key with a passphrase, using crypto-kit's PBKDF2 and AES-GCM — the same code sealed records use.
   */
 function wrap(key, passphrase, CK) {
    var plain = String(key || "");
    if (!plain) return Promise.reject(new Error("no key to wrap"));
    var check = checkPassphrase(passphrase);
    if (!check.ok) return Promise.reject(new Error("the passphrase is too short"));
    if (!CK || !CK.sealString) return Promise.reject(new Error("crypto-kit is not loaded"));
    return CK.sealString(plain, passphrase).then(function (cipher) {
      return envelope(cipher, hintFor(plain));
    });
  }

  /**
   * Recover a key from an envelope, or fail loudly if the passphrase is wrong.
   */
 function unwrap(env, passphrase, CK) {
    if (!looksWrapped(env)) return Promise.reject(new Error("that is not a wrapped key"));
    if (!CK || !CK.openString) return Promise.reject(new Error("crypto-kit is not loaded"));
    return CK.openString(env.cipher, passphrase).then(function (plain) {
      if (!plain) throw new Error("the passphrase did not open it");
      return plain;
    });
  }

  return {
    VERSION: VERSION,
    MIN_PASSPHRASE: MIN_PASSPHRASE,
    envelope: envelope,
    looksWrapped: looksWrapped,
    hintFor: hintFor,
    checkPassphrase: checkPassphrase,
    wrap: wrap,
    unwrap: unwrap
  };
});
