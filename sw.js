/* nidhi — the service worker.
 *
 * Its whole job is: make the app installable, and make it open when the network
 * is gone. Network-first with a cache fallback, because a vault you cannot
 * update is worse than one that needs a connection to update — so when there is
 * a network, the network wins and the cache is refreshed behind it.
 *
 * Same origin only. The sync host lives on another origin and must never be
 * intercepted: a cached event stream would be a very quiet bug.
 *
 * Bump CACHE on a release; the activate step deletes every other cache.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
"use strict";

const CACHE = "nidhi-v1";
/* Every file the app can load at run time — `scripts/check-sw.mjs` compares this list with
 * `kits/` and `play/` on every test run. Five were missing: the lan host, the whole lm-kit
 * (wasm, model and its wasi shim) and the play page itself, so an installed app could start and
 * then fail the moment one of them was asked for. The model is 1.1 MB and it is cached: an
 * offline app whose model needs the network is not an offline app. */
const SHELL = [
  "kits/lan-host.js",
  "kits/lm-kit/lm.wasm",
  "kits/lm-kit/model.lmk",
  "kits/lm-kit/wasi-mini.mjs",
  "play/index.html",
  "./",
  "play/",
  "manifest.webmanifest",
  "kits/design.css",
  "kits/web-kit.js",
  "kits/search-kit.js",
  "kits/crypto-kit.js",
  "kits/ml-kit.js",
  "kits/srs-kit.js",
  "kits/case-kit.js",
  "kits/lan-kit.js",
  "src/strings.js",
  "src/dates.js",
  "src/exporters.js",
  "src/markdown.js",
  "src/lm.js",
  "src/nidhi.js",
  "src/suggest.js",
  "src/cards.js",
  "src/timeline.js",
  "src/ledger.js",
  "src/sync.js",
  "src/app.js",
  "src/app.css",
  "docs/icon-192.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      /* one missing file must not fail the whole install */
      Promise.all(SHELL.map((url) => cache.add(url).catch(() => null)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   /* never the sync host */

  event.respondWith(
    fetch(req)
      .then((res) => {
        /* keep a copy, but only of things that are ours and worth keeping */
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) =>
          hit || (req.mode === "navigate" ? caches.match("play/") : undefined) ||
          new Response("Offline, and this page is not in the cache yet.", {
            status: 503, headers: { "Content-Type": "text/plain" }
          })
        )
      )
  );
});
