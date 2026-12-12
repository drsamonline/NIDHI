/* nidhi — the app shell.
 *
 * Everything below the surface is a fleet kit: web-kit for storage, theme and
 * language; search-kit for ranked search; crypto-kit for sealing. This file is
 * only the wiring and the views.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function () {
  "use strict";

  var BUILD = "0.41.0";
  var BUILT = "2026-11-30T20:40:00Z";
  var DB = "nidhi-db", STORE = "records";
  var STAMP = "build v" + BUILD + " \u00b7 " + BUILT;

  var N = window.Nidhi, Loom = window.Loom, Search = window.Search, CK = window.CryptoKit, Sg = window.NidhiSuggest;
  var Cards = window.NidhiCards, TL = window.NidhiTimeline, Lg = window.NidhiLedger, Sy = window.NidhiSync;
  var Dt = window.NidhiDates, Xp = window.NidhiExport, Md = window.NidhiMarkdown, Lm = window.NidhiLM,
      St = window.NidhiStatement, Cl = window.NidhiClinician, Gr = window.NidhiGraph,
      Ak = window.NidhiAsk, Kw = window.NidhiKeyWrap, Ig = window.NidhiIngest;

  /* web-kit's theme module writes its own token names over design.css's warm
     palette, so persistence only: data-theme is what design.css reads. */
  function applyTheme(mode) {
    var dark = mode === "dark" || (mode === "system" && window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  }

  var state = { records: [], query: "", folder: "all", editing: null, index: null, lang: "en", conflicts: [], view: "records", reviewOpen: false, deck: "all", sync: null, applyingRemote: false,
    syncLog: [], indexDirty: false, indexTimer: null, cacheTimer: null, backlinks: {}, draft: null,
    tag: null, selecting: false, picked: {}, undo: null, undoTimer: null,
    sheetOpener: null, sheetTrap: null, pendingImport: null,
    shown: 60, healthShown: 40, quota: null };

  var $ = function (id) { return document.getElementById(id); };
  /* is the cursor somewhere a person is typing? the "/" shortcut must never
     steal focus from a field — typing a URL used to land in the search box */
  function inField() {
    var el = document.activeElement;
    if (!el) return false;
    var tag = String(el.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || !!el.isContentEditable;
  }

  function say(msg, kind) {
    var el = $("toast");
    if (!el) return;
    /* Every caller that wants an undo calls offerUndo() straight after this, so
       clearing it here is safe — and it stops a new message from appearing with
       the previous action's Undo still attached, which reads as if it undoes the
       thing the message is about. */
    hideUndo();
    $("toast-msg").textContent = msg;
    el.className = "toast show " + (kind || "");
    clearTimeout(say._t);
    say._t = setTimeout(function () { el.className = "toast"; hideUndo(); }, 4200);
  }

  /* ---------- the help sheet ----------
     A modal that traps Tab, closes on Escape, and hands focus back to whatever
     opened it. web-kit supplies the trap; this supplies the order of operations,
     which is the part people get wrong. */
  var HELP = [
    { keys: "Ctrl / Cmd + K", key: "help.search" },
    { keys: "N", key: "help.newRecord" },
    { keys: "1 – 5", key: "help.views" },
    { keys: "Ctrl / Cmd + S", key: "help.save" },
    { keys: "Esc", key: "help.escape" },
    { keys: "/", key: "help.slash" },
    { keys: "?", key: "help.help" }
  ];

  function openHelp(opener) {
    var sheet = $("help");
    state.helpOpener = opener || document.activeElement;
    $("help-title").textContent = t("help.title", "Keyboard shortcuts");
    $("help-close").textContent = t("help.close", "Close");
    $("help-note").textContent = t("help.note", "");
    $("help-list").innerHTML = HELP.map(function (h) {
      return "<dt><kbd>" + esc(h.keys) + "</kbd></dt><dd>" + esc(t(h.key, h.key)) + "</dd>";
    }).join("");
    sheet.hidden = false;
    $("help-close").focus();
    state.helpTrap = (Loom && Loom.a11y && Loom.a11y.trapFocus) ? Loom.a11y.trapFocus(sheet) : null;
  }

  function closeHelp() {
    var sheet = $("help");
    if (sheet.hidden) return false;
    sheet.hidden = true;
    if (state.helpTrap) { try { state.helpTrap(); } catch (e) {} state.helpTrap = null; }
    var back = state.helpOpener;
    state.helpOpener = null;
    if (back && back.focus && document.contains(back)) back.focus();
    return true;
  }

  /* ---------- undo ----------
     One level, and only for actions that can be reversed honestly: a delete is a
     tombstone, so it can be restored; a purge cannot, and offers no undo rather
     than a button that lies. */
  function offerUndo(label, fn) {
    state.undo = { label: label, fn: fn };
    var btn = $("toast-undo");
    btn.hidden = false;
    btn.textContent = t("action.undo", "Undo");
    clearTimeout(state.undoTimer);
    state.undoTimer = setTimeout(hideUndo, 12000);
  }

  function hideUndo() {
    var btn = $("toast-undo");
    if (btn) btn.hidden = true;
    state.undo = null;
    clearTimeout(state.undoTimer);
  }

  function runUndo() {
    if (!state.undo) return;
    var fn = state.undo.fn;
    hideUndo();
    try {
      Promise.resolve(fn()).then(function () {
        say(t("toast.undone", "Undone."), "good");
        render();
      }).catch(function (e) {
        say(tf("toast.undoFailed", { error: e.message }), "bad");
      });
    } catch (e) {
      say(tf("toast.undoFailed", { error: e.message }), "bad");
    }
  }

  /* ---------- i18n ---------- */
  function initLang() {
    if (!Loom || !Loom.i18n) return;
    var STR = window.NidhiStrings;
    if (STR) STR.langs.forEach(function (l) { if (STR[l]) Loom.i18n.extend(l, STR[l]); });
    state.lang = Loom.storage.get("lang", "en");
    Loom.i18n.setLang(state.lang);
  }
  function t(k, f) { return (Loom && Loom.i18n) ? Loom.i18n.t(k, f) : (f || k); }

  /* {placeholder} substitution. Every user-visible sentence comes from
     src/strings.js; this is the only way a variable gets into one. */
  function tf(k, vars, f) {
    var out = t(k, f);
    Object.keys(vars || {}).forEach(function (name) {
      out = out.split("{" + name + "}").join(String(vars[name] == null ? "" : vars[name]));
    });
    return out;
  }

  /* suggest.js reports why it has nothing to say, in English. Map those to keys
     rather than showing its sentence to a Hindi reader. */
  var REASONS = {
    "not enough words to compare": "suggest.reason.noWords",
    "no other records to compare against yet": "suggest.reason.noCorpus",
    "nothing similar enough yet": "suggest.reason.notSimilar",
    "ml-kit is not loaded": "suggest.reason.noKit"
  };
  function reasonLabel(reason) {
    var key = REASONS[String(reason || "").trim()];
    return key ? t(key, reason) : reason;
  }

  /* Every label that lives in the HTML is filled from the dictionary here, so
     switching language repaints the whole shell and not just the record list. */
  function paintChrome() {
    var labels = {
      "v-records": "view.records", "v-review": "view.review", "v-health": "view.health",
      "v-money": "view.money", "v-sync": "view.sync",
      "new": "action.new", "export": "action.export", "import-btn": "action.import",
      "e-save": "action.save", "e-cancel": "action.close", "e-suggest-btn": "action.suggest",
      "e-del": "action.delete", "tx-post": "action.post", "sync-connect": "action.connect",
      "bulk-cancel": "action.cancelSelect", "e-attach-btn": "file.attach"
    };
    Object.keys(labels).forEach(function (id) {
      var el = $(id);
      if (el) el.textContent = t(labels[id], el.textContent);
    });
    var sealBtn = $("e-seal");
    if (sealBtn && !state.editing) sealBtn.textContent = t("action.seal", "Seal");
    var brand = document.querySelector(".brand");
    if (brand) {
      brand.setAttribute("title", t("app.title", "Nidhi"));
      var small = brand.querySelector("small");
      if (small) small.textContent = t("app.tagline", "private record vault");
    }
    var folderLabelEl = document.querySelector('label[for="e-folder"]');
    if (folderLabelEl) folderLabelEl.textContent = t("editor.folder", "Folder");
    var langLabelEl = document.querySelector('label[for="lang"]');
    if (langLabelEl) langLabelEl.textContent = t("lang.label", "Language");
    $("q").placeholder = t("search.placeholder", "Search");
    $("q").setAttribute("aria-label", t("search.placeholder", "Search"));
    $("theme").setAttribute("title", t("theme.toggle", "Toggle light and dark"));
    $("theme").setAttribute("aria-label", t("theme.toggle", "Toggle light and dark"));
    $("lang").setAttribute("aria-label", t("lang.label", "Language"));
    $("editor-hint").textContent = t("editor.hint", "Ctrl/Cmd+S saves");
    $("skip-link").textContent = t("a11y.skip", "Skip to the records");
    $("help-btn").setAttribute("title", t("help.title", "Keyboard shortcuts"));
    $("e-title").placeholder = t("editor.title", "Title");
    $("e-tags").placeholder = t("editor.tags", "tags");
    $("e-body").placeholder = t("editor.body", "Write.");
    $("tx-amount").placeholder = t("money.amount", "Amount");
    $("tx-note").placeholder = t("money.whatFor", "What for");
    $("tx-hint").textContent = t("money.balanceRule", "");
    var sel = $("e-folder"), keep = sel.value;
    sel.innerHTML = N.FOLDERS.map(function (f) {
      return '<option value="' + esc(f) + '">' + esc(folderLabel(f)) + "</option>";
    }).join("");
    if (keep) sel.value = keep;
  }

  /* One place that turns a stored timestamp into words. Dates used to be a raw
     ISO slice in five different views. */
  function dateLabel(iso, opts) {
    opts = opts || {};
    if (!Dt) return String(iso || "").slice(0, 10);
    if (opts.full) return Dt.formatDateTime(iso, state.lang) || String(iso || "").slice(0, 10);
    var d = Dt.describe(iso, opts.now);
    if (d.kind === "invalid") return "";
    if (d.kind === "today") return t("date.today", "today");
    if (d.kind === "yesterday") return t("date.yesterday", "yesterday");
    if (d.kind === "days") return tf("date.daysAgo", { n: d.days });
    if (d.kind === "future") return tf("date.inDays", { n: Math.abs(d.days) });
    return Dt.formatShort(iso, state.lang, opts.now);
  }

  function folderLabel(name) {
    var key = (window.NidhiStrings && window.NidhiStrings.folderKeys || {})[name];
    return key ? t(key, name) : name;
  }

  /* ---------- persistence ---------- */
  function loadAll() {
    return Loom.storage.all(DB, STORE).then(function (rows) {
      state.records = (rows || []).filter(function (r) { return r && r.id; });
      /* boot must not wait for the index: on a big vault that is a third of a
         second before the first record is on screen */
      state.indexDirty = true;
      queueIdleIndex();
    }).catch(function (e) {
      state.records = Loom.storage.get("records-cache", []) || [];
      state.indexDirty = true;
      say(tf("toast.cacheOnly", { error: e.message }), "bad");
    });
  }

  function deviceId() {
    var id = Loom.storage.get("device-id", null);
    if (!id) { id = "dev-" + Math.random().toString(36).slice(2, 8); Loom.storage.set("device-id", id); }
    return id;
  }

  function put(rec) {
    var at = -1;
    for (var i = 0; i < state.records.length; i++) if (state.records[i].id === rec.id) { at = i; break; }
    if (!state.applyingRemote) {
      /* a local write records who made it and bumps this device's counter, so a
         later exchange can tell a branch from an edit */
      rec = Object.assign({}, rec, { by: deviceId() });
      rec = N.stamp(rec, rec.by);
    }
    if (at === -1) state.records.push(rec); else state.records[at] = rec;
    scheduleIndex();
    scheduleCache();
    if (state.sync && state.sync.ok && state.sync.status === "connected" && !state.applyingRemote) {
      state.sync.send([rec]);
    }
    return Loom.storage.put(DB, STORE, rec.id, rec).catch(function (e) {
      say(tf("toast.writeRefused", { error: e.message }), "bad");
    });
  }

  /* The index is O(vault) to build and the backlink map is O(vault) to compute,
     so neither may run on every save or every keystroke. Both are coalesced
     behind one timer: twenty edits in a second cost one rebuild, not twenty. */
  /* The index is expensive and almost never needed: most sessions search once, if
     at all. It is invalidated by a change and rebuilt lazily.
   *
   * Measured: 76 ms at 500 records, ~350 ms at 2,000 and up. Querying is under a
   * millisecond, so the whole cost is the build — and paying it on the first
   * keystroke in the search box is the one moment it is worst.
   *
   * So it is built when the browser is idle instead: after load, and again after a
   * change once things settle. A search that arrives before the idle build finishes
   * still gets an answer; it just waits for the build the way it used to.
   *
   * This is not a worker. A worker would need its own copy of the index code, which
   * in a single file means inlining search-kit twice; the build is a one-off cost
   * and moving it off the critical path is the part that mattered. */
  function scheduleIndex() {
    state.indexDirty = true;
    state.backlinks = null;      /* also stale, and cheap to recompute lazily */
    queueIdleIndex();
  }

  function queueIdleIndex() {
    if (state.indexTimer) return;
    var run = function () {
      state.indexTimer = null;
      if (!state.indexDirty) return;
      if (state.records.length < 200) return;   /* small vaults are not worth deferring */
      try { rebuildIndex(); } catch (e) {}
    };
    var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 300); };
    state.indexTimer = idle(run, { timeout: 2500 });
  }

  function ensureIndex() {
    if (!state.indexDirty && state.index) return;
    rebuildIndex();
  }

  function rebuildIndex() {
    state.indexDirty = false;
    var live = N.alive(state.records);
    try {
      state.index = (Search && Search.index) ? Search.index(live, { keys: ["title", "body", "tags"] }) : null;
    } catch (e) { state.index = null; }
    try {
      state.backlinks = N.backlinks(live);
    } catch (e) { state.backlinks = {}; }
  }

  function backlinksFor(id) {
    if (!state.backlinks) rebuildIndex();
    return (state.backlinks || {})[id] || [];
  }

  /* The last-200 cache is a fallback for a browser that refuses IndexedDB. It
     is written once a second at most, not on every keystroke-save. */
  /* IndexedDB fails when the origin is full, and the failure arrives as a write
     error long after the point where anything could be done about it. This asks
     the browser how much room is left and says so once, with the remedy. */
  function checkQuota() {
    if (!navigator.storage || !navigator.storage.estimate) return;
    navigator.storage.estimate().then(function (est) {
      if (!est || !est.quota) return;
      var used = est.usage || 0;
      var pct = used / est.quota;
      state.quota = { used: used, quota: est.quota, pct: pct };
      if (pct >= 0.8 && !Loom.storage.get("quota-warned", false)) {
        Loom.storage.set("quota-warned", true);
        say(tf("toast.quota", { pct: Math.round(pct * 100) }), "bad");
      }
    }).catch(function () { /* no estimate available: nothing to warn about */ });
  }

  function scheduleCache() {
    if (state.cacheTimer) return;
    state.cacheTimer = setTimeout(function () {
      state.cacheTimer = null;
      try { Loom.storage.set("records-cache", N.alive(state.records).slice(0, 200)); } catch (e) {}
    }, 1000);
  }

  /* ---------- rendering ---------- */
  function visible() {
    if (state.folder === "__deleted") {
      var gone = N.deleted(state.records);
      var q = state.query.trim().toLowerCase();
      if (q) gone = gone.filter(function (r) {
        return (String(r.title) + " " + String(r.body) + " " + (r.tags || []).join(" ")).toLowerCase().indexOf(q) !== -1;
      });
      return gone;
    }
    var live = N.alive(state.records);
    if (state.folder !== "all") live = live.filter(function (r) { return r.folder === state.folder; });
    if (state.tag) live = live.filter(function (r) { return (r.tags || []).indexOf(state.tag) !== -1; });
    if (!state.query.trim()) {
      return live.slice().sort(function (a, b) { return String(b.updated).localeCompare(String(a.updated)); });
    }
    ensureIndex();
    if (state.index) {
      try {
        return state.index.query(state.query, { fuzzy: true }).map(function (h) { return h.item; });
      } catch (e) { /* fall through to the model's own filter */ }
    }
    return N.filter(live, state.query);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* Wrap the parts of a string that match the query, escaping everything. The
     match positions come from the model as data, so no markup can be injected. */
  function hl(text, query) {
    if (!query || !query.trim()) return esc(text);
    var parts = N.highlightParts(text, query);
    return parts.map(function (p) {
      return p.hit ? "<mark>" + esc(p.text) + "</mark>" : esc(p.text);
    }).join("");
  }

  function snippet(rec) {
    if (rec.sealed) return "\u25a0 " + t("list.sealed", "sealed \u2014 passphrase required");
    var body = String(rec.body || "").replace(/[#>*_`]/g, " ").replace(/\s+/g, " ").trim();
    return body.slice(0, 160) || t("list.noText", "no text yet");
  }

  function renderNav() {
    var s = N.stats(state.records);
    var total = s.count;
    var html = '<button class="chip' + (state.folder === "all" ? " on" : "") + '" data-folder="all">' + esc(t("folder.all", "all")) + " <b>" + total + "</b></button>";
    N.FOLDERS.forEach(function (f) {
      html += '<button class="chip' + (state.folder === f ? " on" : "") + '" data-folder="' + f + '">' + esc(folderLabel(f)) +
        " <b>" + (s.byFolder[f] || 0) + "</b></button>";
    });
    var gone = N.deleted(state.records).length;
    if (gone) {
      html += '<button class="chip gone' + (state.folder === "__deleted" ? " on" : "") + '" data-folder="__deleted">' +
        esc(t("folder.deleted", "recently deleted")) + " <b>" + gone + "</b></button>";
    }
    $("folders").innerHTML = html;
  }

  /* ---------- bulk selection ---------- */
  function pickedIds() { return Object.keys(state.picked).filter(function (id) { return state.picked[id]; }); }

  function renderBulk() {
    var bar = $("bulkbar");
    if (!bar) return;
    var ids = pickedIds();
    bar.hidden = !(state.selecting && state.view === "records");
    $("select-btn").textContent = state.selecting ? t("action.cancelSelect", "Cancel") : t("action.select", "Select");
    $("bulk-count").textContent = ids.length ? tf("bulk.selected", { n: ids.length })
                                             : t("bulk.none", "Select records with the checkboxes.");
    var sel = $("bulk-folder"), keep = sel.value;
    sel.innerHTML = N.FOLDERS.map(function (f) {
      return '<option value="' + esc(f) + '">' + esc(t("bulk.moveTo", "Move to")) + ": " + esc(folderLabel(f)) + "</option>";
    }).join("");
    if (keep) sel.value = keep;
    $("bulk-tag-add").textContent = t("bulk.addTag", "Add tag");
    $("bulk-tag").placeholder = t("bulk.tagPlaceholder", "tag");
    $("bulk-delete").textContent = t("action.delete", "Delete");
    $("bulk-cancel").textContent = t("action.cancelSelect", "Cancel");
    $("bulk-delete").disabled = !ids.length;
    $("bulk-tag-add").disabled = !ids.length;
  }

  /* Toggling a checkbox must not rebuild the list: re-rendering destroys the
     node the person just clicked, drops focus, and makes a second click land on
     a detached element. Only the card and the bar change. */
  function togglePicked(id, on) {
    if (on) state.picked[id] = true; else delete state.picked[id];
    var card = document.querySelector('.card[data-id="' + id + '"]');
    if (card) card.classList.toggle("picked", !!on);
    renderBulk();
  }

  function endSelecting() {
    state.selecting = false;
    state.picked = {};
    render();
  }

  function bulkMove(folder) {
    var ids = pickedIds();
    if (!ids.length) { say(t("toast.nothingSelected", "Nothing is selected."), "bad"); return; }
    var before = state.records.filter(function (r) { return ids.indexOf(r.id) !== -1; });
    var moved = N.applyToMany(state.records, ids, { folder: folder });
    Promise.all(moved.map(put)).then(function () {
      say(tf("toast.moved", { n: moved.length, folder: folderLabel(folder) }), "good");
      offerUndo("move", function () {
        return Promise.all(before.map(function (r) { return put(r); }));
      });
      state.picked = {};
      render();
    });
  }

  function bulkTag() {
    var ids = pickedIds();
    if (!ids.length) { say(t("toast.nothingSelected", "Nothing is selected."), "bad"); return; }
    var tag = $("bulk-tag").value;
    var changed = N.retag(state.records, ids, tag);
    if (!changed.length) { say(t("bulk.tagPlaceholder", "tag") + "?", "bad"); return; }
    var before = state.records.filter(function (r) { return ids.indexOf(r.id) !== -1; });
    Promise.all(changed.map(put)).then(function () {
      say(tf("toast.tagged", { n: changed.length, tag: N.cleanTags(tag).join(", ") }), "good");
      $("bulk-tag").value = "";
      offerUndo("tag", function () {
        return Promise.all(before.map(function (r) { return put(r); }));
      });
      state.picked = {};
      render();
    });
  }

  function bulkDelete() {
    var ids = pickedIds();
    if (!ids.length) { say(t("toast.nothingSelected", "Nothing is selected."), "bad"); return; }
    if (!confirm(tf("dialog.bulkDelete", { n: ids.length }))) return;
    var before = state.records.filter(function (r) { return ids.indexOf(r.id) !== -1; });
    var tombstones = before.map(function (r) { return N.remove(r); });
    Promise.all(tombstones.map(put)).then(function () {
      say(tf("toast.bulkDeleted", { n: tombstones.length }), "good");
      offerUndo("delete", function () {
        return Promise.all(before.map(function (r) { return put(r); }));
      });
      state.picked = {};
      render();
    });
  }

  function renderTags() {
    var host = $("tags");
    if (!host) return;
    if (state.view !== "records" || state.folder === "__deleted") { host.innerHTML = ""; return; }
    host.setAttribute("aria-label", t("tag.filter", "filter by tag"));
    var counts = N.tagCounts(state.records).slice(0, 14);
    if (!counts.length && !state.tag) { host.innerHTML = ""; return; }
    var html = "";
    if (state.hosts && state.hosts.length) {
      html += "<h3 style='font-size:1rem;margin:0 0 6px'>" + esc(t("sync.found", "Found on this network")) + "</h3>" +
        state.hosts.map(function (h) {
          return '<div class="line"><button class="sugg" data-host="' + esc(h.url) + '">' +
            esc(String(h.url).replace(/^https?:\/\//, "")) + "</button> <span class=\"why\">" +
            esc(h.app || "") + (h.room ? " \u00b7 " + esc(h.room) : "") + "</span></div>";
        }).join("");
    }
    if (state.tag) {
      html += '<button class="tagchip on" data-tag="' + esc(state.tag) + '" title="' +
        esc(t("tag.clear", "clear")) + '">#' + esc(state.tag) + ' <span class="x">\u00d7</span></button>' +
        '<button class="tagchip" data-rename="' + esc(state.tag) + '" title="' +
        esc(t("tag.rename", "Rename this tag")) + '">\u270e</button>';
    }
    html += counts.filter(function (c) { return c.tag !== state.tag; }).map(function (c) {
      return '<button class="tagchip" data-tag="' + esc(c.tag) + '">#' + esc(c.tag) + " <b>" + c.count + "</b></button>";
    }).join("");
    host.innerHTML = html;
  }

  /* An empty vault used to be one line of text. This is the same emptiness with
     three ordinary records offered, because the fastest way to understand a data
     model is to look at three of them — and the slowest is to read a description
     of it. */
  function showWelcome() {
    return !state.query.trim() && state.folder === "all" && !state.tag &&
      N.alive(state.records).length === 0 && !Loom.storage.get("welcome-dismissed", false);
  }

  function renderWelcome(host) {
    host.innerHTML = '<div class="welcome">' +
      "<h2>" + esc(t("welcome.title", "An empty vault")) + "</h2>" +
      "<p>" + esc(t("welcome.body", "")) + "</p>" +
      '<div class="actions"><button id="welcome-create" class="primary">' +
      esc(t("welcome.create", "Create the three examples")) + "</button>" +
      '<button id="welcome-skip">' + esc(t("welcome.skip", "Start with a blank record")) + "</button></div>" +
      "</div>";
  }

  function createExamples() {
    var now = Date.now();
    const day = 86400000;
    var specs = [
      { title: t("welcome.example1", ""), body: t("welcome.example1Body", ""), folder: "health", tags: "sugar, log", age: 0, severity: 3 },
      { title: t("welcome.example2", ""), body: t("welcome.example2Body", ""), folder: "learning", tags: "books", age: 2 },
      { title: t("welcome.example3", ""), body: t("welcome.example3Body", ""), folder: "finance", tags: "money", age: 5 }
    ];
    /* the first example's link must match the second's title, or the welcome
       ships with a broken link in it */
    specs[0].body = specs[0].body.replace("[[Sulphur 30 — notes]]", "[[" + specs[1].title + "]]");
    specs[1].body = specs[1].body.replace("[[Glucose log — today]]", "[[" + specs[0].title + "]]");
    specs[1].body = specs[1].body.replace("[[शर्करा लॉग — आज]]", "[[" + specs[0].title + "]]");
    specs[1].body = specs[1].body.replace("[[શર્કરા લોગ — આજે]]", "[[" + specs[0].title + "]]");
    specs[2].body = specs[2].body.replace("[[Reading list]]", "[[" + specs[1].title + "]]");
    specs[2].body = specs[2].body.replace("[[पढ़ने की सूची]]", "[[" + specs[1].title + "]]");
    specs[2].body = specs[2].body.replace("[[વાંચવાની યાદી]]", "[[" + specs[1].title + "]]");

    var made = specs.map(function (sp) {
      var stampISO = new Date(now - sp.age * day).toISOString();
      var rec = N.newRecord({ title: sp.title, body: sp.body, folder: sp.folder, tags: sp.tags });
      rec.created = stampISO;
      rec.updated = stampISO;
      if (sp.severity) rec.severity = sp.severity;
      return rec;
    });
    Loom.storage.set("welcome-dismissed", true);
    Promise.all(made.map(put)).then(function () {
      say(t("toast.examplesAdded", "Three examples added."), "good");
      offerUndo("examples", function () {
        return Promise.all(made.map(function (r) { return put(N.remove(r)); }));
      });
      render();
    });
  }

  function dismissWelcome() {
    Loom.storage.set("welcome-dismissed", true);
    render();
    openEditor(null);
  }

  function renameTag(from) {
    var to = prompt(tf("tag.renamePrompt", { tag: from }), from);
    if (to == null) return;
    var clean = N.cleanTags(to)[0];
    if (!clean || clean === from) return;
    var before = state.records.filter(function (r) { return (r.tags || []).indexOf(from) !== -1; });
    var changed = N.renameTag(state.records, from, clean);
    if (!changed.length) return;
    Promise.all(changed.map(put)).then(function () {
      if (state.tag === from) state.tag = clean;
      say(tf("toast.tagRenamed", { n: changed.length, tag: clean }), "good");
      offerUndo("tag", function () {
        return Promise.all(before.map(function (r) { return put(r); }));
      });
      render();
    });
  }

  var PAGE = 60;

  /* A vault with 5,000 records used to become 5,000 DOM nodes before the first
     paint. The list now renders a page at a time and appends as you reach the
     bottom: the first paint is O(60) whatever the vault holds. Nodes accumulate
     as you scroll — this is windowing on scroll, not a recycler, and the roadmap
     says so. */
  function renderList() {
    var rows = visible();
    var host = $("list");
    if (showWelcome()) { renderWelcome(host); return; }
    var countEl = $("result-count");
    if (countEl) {
      if (state.query.trim()) {
        countEl.hidden = false;
        countEl.textContent = tf("search.count", { n: rows.length, total: N.alive(state.records).length });
      } else {
        countEl.hidden = true;
      }
    }
    if (!rows.length) {
      host.innerHTML = '<div class="empty"><h2>' + esc(t("list.empty.title", "Nothing here yet.")) + "</h2><p>" +
        esc(state.query ? tf("list.empty.search", { query: state.query }, "No record matches")
                        : t("list.empty.hint", "Press New record to write the first one.")) + "</p></div>";
      return;
    }
    if (state.folder === "__deleted") {
      host.innerHTML = rows.length ? rows.map(function (r) {
        return '<article class="card tomb">' +
          "<h3>" + esc(r.title || t("list.untitled", "Untitled")) +
          (r.purged ? ' <span class="tag">' + esc(t("list.purged", "purged")) + "</span>" : "") + "</h3>" +
          "<p>" + esc(r.purged ? t("list.purgedBody", "text was purged") : snippet(r)) + "</p>" +
          '<div class="meta"><span class="when">' +
          esc(tf("list.deletedOn", { date: dateLabel(r.deletedAt) })) + "</span></div>" +
          '<div class="actions">' +
          '<button data-act="restore" data-id="' + esc(r.id) + '">' + esc(t("action.restore", "Restore")) + "</button>" +
          (r.purged ? "" : '<button data-act="purge" data-id="' + esc(r.id) + '" class="danger">' +
            esc(t("action.purge", "Purge")) + "</button>") +
          "</div></article>";
      }).join("") : '<div class="empty"><h2>' + esc(t("list.deletedEmpty.title", "Nothing deleted.")) +
        "</h2><p>" + esc(t("list.deletedEmpty.hint", "Records you delete wait here.")) + "</p></div>";
      return;
    }
    /* the window never shrinks below a page: clamping it to the current count
       made it stick at the first record's worth and never grow */
    var limit = Math.max(state.shown || PAGE, PAGE);
    var page = rows.slice(0, limit);
    host.innerHTML = page.map(function (r) {
      var pick = state.selecting
        ? '<input type="checkbox" class="pick" data-pick="' + esc(r.id) + '"' + (state.picked[r.id] ? " checked" : "") +
          ' aria-label="' + esc(r.title || t("list.untitled", "Untitled")) + '">'
        : "";
      return '<article class="card' + (state.picked[r.id] ? " picked" : "") + '" data-id="' + esc(r.id) +
        '" tabindex="0" role="button">' + pick +
        '<h3>' + hl(r.title || t("list.untitled", "Untitled"), state.query) +
        (r.sealed ? ' <span class="tag seal">' + esc(t("list.sealed.short", "sealed")) + "</span>" : "") + "</h3>" +
        "<p>" + hl(snippet(r), state.query) + "</p>" +
        '<div class="meta"><span class="tag">' + esc(folderLabel(r.folder)) + "</span>" +
        (r.tags || []).slice(0, 4).map(function (g) { return '<span class="tag">#' + esc(g) + "</span>"; }).join("") +
        '<span class="when">' + esc(dateLabel(r.updated)) + "</span></div></article>";
    }).join("");

    if (rows.length > page.length) {
      host.innerHTML += '<div class="more"><button id="show-more">' +
        esc(tf("list.more", { n: rows.length - page.length })) + "</button></div>";
    }
  }

  function showMore() {
    state.shown = (state.shown || PAGE) + PAGE;
    renderList();
    var btn = document.getElementById("show-more");
    if (btn) btn.focus();
  }

  function renderFooter() {
    var s = N.stats(state.records);
    $("foot").innerHTML = "<span>" + tf("foot.counts", { n: s.count, tagged: s.tagged, orphan: s.orphan },
        s.count + " records") +
      (s.sealed ? " \u00b7 " + tf("foot.sealed", { n: s.sealed }, s.sealed + " sealed") : "") +
      '</span><span class="stamp">' + esc(STAMP) + "</span>";
  }

  var VIEWS = ["records", "review", "health", "money", "sync"];

  function switchView(v) {
    if (VIEWS.indexOf(v) === -1) v = "records";
    state.view = v;
    state.reviewOpen = false;
    [].forEach.call($("views").children, function (b) {
      var on = b.getAttribute("data-view") === v;
      b.classList.toggle("on", on);
      if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    $("folders").hidden = v !== "records";
    $("list").hidden = v !== "records" || !!state.editing;
    $("review-view").hidden = v !== "review";
    $("health-view").hidden = v !== "health";
    $("money-view").hidden = v !== "money";
    $("sync-view").hidden = v !== "sync";
    render();
  }

  function render() {
    var dueCount = Cards ? Cards.stats(state.records).due : 0;
    $("due-count").textContent = dueCount;
    $("folders").hidden = state.view !== "records" || !!state.editing;
    $("list").hidden = state.view !== "records" || !!state.editing;
    /* the list is rendered even while another view is showing: switching back
       should be instant, and a record that arrived over sync must already be
       in the DOM rather than appearing a beat later */
    renderNav();
    renderTags();
    renderBulk();
    renderList();
    if (state.view === "review") renderReview();
    else if (state.view === "health") renderHealth();
    else if (state.view === "money") renderMoney();
    else if (state.view === "sync") renderSync();
    renderFooter();
    restoreFocus();
  }

  function restoreFocus() {
    if (!state.pendingFocusId) return;
    var id = state.pendingFocusId;
    state.pendingFocusId = null;
    var card = document.querySelector('.card[data-id="' + id + '"]');
    if (card && card.focus) card.focus();
    else if ($("q")) $("q").focus();
  }

  /* ---------- review (srs-kit) ---------- */
  function renderReview() {
    var host = $("review-card");
    if (!Cards) { host.innerHTML = '<div class="done">' + esc(t("review.noScheduler", "The scheduler did not load.")) + "</div>"; return; }
    var decks = Cards.decks(state.records);
    var picked = decks.filter(function (d) { return d.deck === (state.deck || "all"); })[0] || decks[0];
    var st = picked || Cards.stats(state.records);
    $("review-stats").innerHTML = "<span><b>" + st.due + "</b> " + esc(t("review.due", "due now")) +
      "</span><span><b>" + st.learned + "</b> " + esc(t("review.seen", "seen")) +
      "</span><span><b>" + st.unseen + "</b> " + esc(t("review.unseen", "unseen")) +
      "</span><span><b>" + st.total + "</b> " + esc(t("review.cards", "cards")) + "</span>";
    var list = Cards.due(state.records, null, { deck: state.deck });
    if (!list.length) {
      host.innerHTML = '<div class="done"><h2>' +
        esc(st.total ? t("review.nothingDue", "Nothing due.") : t("review.noCards", "No cards yet.")) + "</h2><p>" +
        esc(st.total ? t("review.nothingDueHint", "Come back later.")
                     : t("review.noCardsHint", "A learning record becomes a card.")) + "</p></div>";
      return;
    }
    $("review-decks").innerHTML = decks.map(function (d) {
      var on = d.deck === (state.deck || "all");
      return '<button class="deck' + (on ? " on" : "") + '" data-deck="' + esc(d.deck) + '"' +
        (on ? ' aria-current="true"' : "") + ">" + esc(d.deck === "all" ? t("review.allDecks", "All") : "#" + d.deck) +
        " <b>" + d.due + "</b><span class='mut'>/" + d.total + "</span></button>";
    }).join("");

    drawReviewHistory();
    var card = host;
    var rec = list[0];

    /* a leech gets a banner rather than a silent eighth showing */
    var banner = Cards.isLeech(rec) && !Cards.suspended(rec)
      ? '<div class="leech"><b>' + esc(t("review.leech", "This card keeps coming back.")) + "</b> " +
        esc(tf("review.leechHint", { n: Cards.cardFor(rec).lapses })) +
        '<div class="actions" style="margin-top:8px"><button data-leech="suspend">' +
        esc(t("review.setAside", "Set it aside")) + "</button></div></div>"
      : "";
    if (!state.reviewOpen) {
      card.innerHTML = banner + '<div class="front">' + esc(rec.title || t("list.untitled", "Untitled")) + "</div>" +
        '<div class="actions"><button id="r-show" class="primary">' + esc(t("action.showAnswer", "Show answer")) + "</button></div>";
      return;
    }
    var c = Cards.cardFor(rec);
    card.innerHTML = banner + '<div class="front">' + esc(rec.title || t("list.untitled", "Untitled")) + "</div>" +
      '<div class="back">' + esc(rec.body || t("review.noText", "(no text)")) + "</div>" +
      '<div class="statline" style="margin-top:12px"><span>' + esc(tf("review.times", { n: c.reps })) +
      "</span><span>" + esc(t("review.lapses", "lapses")) + " <b>" + c.lapses +
      "</b></span><span>" + esc(t("review.ease", "ease")) + " <b>" + c.ease + "</b></span></div>" +
      '<div class="actions">' + Cards.GRADES.map(function (g) {
        return '<button class="grade-' + g.key + '" data-grade="' + g.quality + '" title="' +
          esc(t("grade." + g.key + "Hint", g.hint)) + '">' + esc(t("grade." + g.key, g.label)) + "</button>";
      }).join("") + "</div>";
  }

  /* Two panels under the card: what the last fortnight looked like, and the cards
     that keep coming back. Both are built from the history the scheduler now keeps. */
  function drawReviewHistory() {
    var host = $("review-history");
    if (!host) return;
    var days = Cards.history(state.records, 14);
    var total = days.reduce(function (a, d) { return a + d.n; }, 0);
    var leeches = Cards.leeches(state.records);
    var hardest = Cards.hardest(state.records, 5);

    if (!total && !leeches.length && !hardest.length) { host.innerHTML = ""; return; }

    var peak = Math.max.apply(null, days.map(function (d) { return d.n; }).concat([1]));
    host.innerHTML =
      '<h3 style="font-size:1rem;margin:18px 0 6px">' + esc(t("review.last14", "Last 14 days")) +
      ' <span class="mut" style="font-weight:400;font-size:.78rem">' + esc(tf("review.reviews", { n: total })) + "</span></h3>" +
      '<div class="bars">' + days.map(function (d) {
        var h = Math.round((d.n / peak) * 100);
        return '<i class="' + (d.n ? "has" : "") + '" style="height:' + Math.max(d.n ? 8 : 2, h) + '%" title="' +
          esc(d.date + " · " + tf("review.reviews", { n: d.n })) + '"></i>';
      }).join("") + "</div>" +
      (hardest.length ? "<h3 style='font-size:1rem;margin:16px 0 6px'>" + esc(t("review.hardest", "Keeps coming back")) + "</h3>" +
        "<ul class='hardest'>" + hardest.map(function (h) {
          return "<li>" + esc(h.record.title || t("list.untitled", "Untitled")) +
            " <span class='mut'>" + esc(tf("review.lapseCount", { n: h.lapses })) + "</span>" +
            (Cards.isLeech(h.record) && !Cards.suspended(h.record)
              ? ' <button class="linkish" data-suspend="' + esc(h.record.id) + '">' +
                esc(t("review.setAside", "Set it aside")) + "</button>"
              : "") + "</li>";
        }).join("") + "</ul>" : "");
  }

  function suspendCard(id) {
    var found = id
      ? state.records.filter(function (r) { return r.id === id; })[0]
      : Cards.due(state.records, null, { deck: state.deck })[0];
    if (!found) return;
    var rec = Cards.suspend(found);
    state.reviewOpen = false;
    put(rec).then(function () {
      say(t("review.setAsideDone", "Set aside. It is out of the queue, and you can bring it back."), "good");
      render();
    });
  }

  function gradeCurrent(quality) {
    var list = Cards.due(state.records, null, { deck: state.deck });
    if (!list.length) return;
    var rec = Cards.grade(list[0], quality);
    state.reviewOpen = false;
    put(rec).then(function () { render(); });
  }

  /* ---------- health (case-kit) ---------- */
  function renderHealth() {
    if (!TL) { $("health-timeline").innerHTML = '<p class="mut">' + esc(t("health.noModule", "The timeline did not load.")) + "</p>"; return; }
    var sum = TL.summary(state.records);
    if (!sum.available || !sum.count) {
      $("health-stats").innerHTML = "";
      $("health-spark").innerHTML = "";
      $("health-timeline").innerHTML = '<div class="empty"><h2>' + esc(t("health.empty.title", "No health records yet.")) +
        "</h2><p>" + esc(t("health.empty.hint", "Health records appear here, oldest first.")) + "</p></div>";
      return;
    }
    var ev = TL.timeline(state.records);
    state.healthShown = Math.min(ev.length, state.healthShown || 40);
    $("health-stats").innerHTML = "<span><b>" + sum.count + "</b> " + esc(t("health.entries", "entries")) +
      "</span><span>" + esc(t("health.worst", "worst")) + " <b>" + sum.maxSeverity + "</b>/5</span><span>" +
      esc(t("health.average", "average")) + " <b>" + sum.avgSeverity + "</b>/5</span>" +
      (ev.length ? "<span>" + esc(t("health.last", "last")) + " <b>" + esc(dateLabel(ev[ev.length - 1].date)) + "</b></span>" : "");

    $("health-spark").innerHTML = severityChartSVG(TL.severityChart(state.records));

    var fus = TL.followUps ? TL.followUps(state.records) : [];
    var fuHtml = fus.length
      ? '<h3 style="font-size:1rem;margin:16px 0 6px">' + esc(t("health.followUps", "Follow-ups")) + "</h3>" +
        '<div class="fus">' + fus.slice(-12).reverse().map(function (f) {
          var bits = [f.remedy, f.potency].filter(Boolean).join(" ");
          return '<div class="fu"><div class="when">' + esc(dateLabel(f.date)) + "</div>" +
            "<b>" + esc(f.record.title || t("list.untitled", "Untitled")) + "</b>" +
            (bits ? ' <span class="sev">' + esc(bits) + "</span>" : "") +
            (f.response ? " · " + esc(f.response) : "") +
            (f.note ? '<div class="mut" style="font-size:.78rem">' + esc(f.note) + "</div>" : "") +
            "</div>";
        }).join("") + "</div>"
      : "";
    $("health-followups").innerHTML = fuHtml;

    var shownEv = ev.slice(0, state.healthShown);
    $("health-timeline").innerHTML = '<div class="tl">' + shownEv.map(function (e) {
      return '<div class="ev"><div class="when">' + esc(dateLabel(e.date)) + "</div>" +
        '<div class="what">' + esc(e.text || "") +
        (e.severity > 1 ? '<span class="sev">' + esc(tf("health.severity", { n: e.severity })) + "</span>" : "") +
        ((e.tags || []).length ? " " + e.tags.map(function (g) { return '<span class="tag">#' + esc(g) + "</span>"; }).join(" ") : "") +
        "</div></div>";
    }).join("") + "</div>" +
    (ev.length > shownEv.length
      ? '<div class="more"><button id="health-more">' + esc(tf("list.more", { n: ev.length - shownEv.length })) + "</button></div>"
      : "");
  }

  /* ---------- money (ledger) ---------- */
  function renderMoney() {
    if (!Lg) { $("money-body").innerHTML = '<p class="mut">' + esc(t("money.noLedger", "The ledger did not load.")) + "</p>"; return; }
    var accounts = Lg.accountsOf(state.records);
    var names = Object.keys(accounts).sort();
    var sig = names.join(",");

    /* rebuild the account pickers only when the account list actually changed;
       a select always has a value, so "is it empty?" cannot decide whether the
       default has been applied — an explicit marker has to */
    ["tx-from", "tx-to"].forEach(function (id) {
      var sel = $(id);
      if (sel.getAttribute("data-sig") === sig) return;
      var keep = sel.getAttribute("data-pick") || "";
      sel.innerHTML = names.map(function (n) {
        return '<option value="' + esc(n) + '">' + esc(n) + " (" + esc(accounts[n]) + ")</option>";
      }).join("");
      if (keep && names.indexOf(keep) !== -1) sel.value = keep;
      sel.setAttribute("data-sig", sig);
    });
    if (!$("tx-from").getAttribute("data-pick")) {
      /* money leaves an asset: bank if there is one, else the first asset */
      var asset = names.filter(function (n) { return accounts[n] === "asset"; })[0];
      $("tx-from").value = names.indexOf("bank") !== -1 ? "bank" : (asset || names[0]);
    }
    if (!$("tx-to").getAttribute("data-pick")) {
      $("tx-to").value = names.indexOf("expense") !== -1 ? "expense" : names[names.length - 1];
    }
    if ($("tx-from").value === $("tx-to").value) {
      var other = names.filter(function (n) { return n !== $("tx-from").value; })[0];
      if (other) $("tx-to").value = other;
    }

    var nw = Lg.netWorth(state.records);
    var months = Lg.byMonth(state.records);
    var spend = Lg.spendByAccount(state.records);
    var txCount = state.records.filter(Lg.isTxRecord).length;
    $("money-stats").innerHTML = "<span>" + esc(t("money.netWorth", "net worth")) + " <b>" + money(nw) +
      "</b></span><span><b>" + txCount + "</b> " + esc(t("money.transactions", "transactions")) + "</span>" +
      (months.length ? "<span>" + esc(t("money.thisMonthOut", "this month out")) + " <b>" + money(months[months.length - 1].out) + "</b></span>" : "");

    var html = "";
    if (state.hosts && state.hosts.length) {
      html += "<h3 style='font-size:1rem;margin:0 0 6px'>" + esc(t("sync.found", "Found on this network")) + "</h3>" +
        state.hosts.map(function (h) {
          return '<div class="line"><button class="sugg" data-host="' + esc(h.url) + '">' +
            esc(String(h.url).replace(/^https?:\/\//, "")) + "</button> <span class=\"why\">" +
            esc(h.app || "") + (h.room ? " \u00b7 " + esc(h.room) : "") + "</span></div>";
        }).join("");
    }
    if (!txCount) {
      html = '<div class="empty"><h2>' + esc(t("money.empty.title", "No transactions yet.")) + "</h2><p>" +
        esc(t("money.empty.hint", "Post one above.")) + "</p></div>";
    } else {
      html += "<h3>" + esc(t("money.byMonth", "By month")) + "</h3><table><thead><tr><th>" + esc(t("money.month", "Month")) +
        "</th><th class='num'>" + esc(t("money.in", "In")) + "</th><th class='num'>" + esc(t("money.out", "Out")) +
        "</th><th class='num'>" + esc(t("money.net", "Net")) + "</th><th class='num'>" +
        esc(t("money.closing", "Closing")) + "</th></tr></thead><tbody>" +
        months.map(function (m) {
          var net = m.in - m.out;
          return "<tr><td>" + esc(Dt ? Dt.formatMonth(m.month, state.lang) : m.month) + '</td><td class="num pos">' + money(m.in) + '</td><td class="num neg">' + money(m.out) + '</td><td class="num ' + (net < 0 ? "neg" : "") + '">' + money(net) +
            '</td><td class="num ' + (m.closing < 0 ? "neg" : "") + '">' + money(m.closing) + "</td></tr>";
        }).join("") + "</tbody></table>";
      /* the individual transactions, so a wrong one can be found and fixed */
      var txs = state.records.filter(function (r) { return r.tx && !r.deleted && !r.purged; })
        .sort(function (a, b) { return String(b.tx.date || "").localeCompare(String(a.tx.date || "")); })
        .slice(0, 20);
      if (txs.length) {
        html += "<h3>" + esc(t("money.recent", "Recent")) + "</h3><table><thead><tr><th>" +
          esc(t("money.date", "Date")) + "</th><th>" + esc(t("money.note", "What for")) +
          "</th><th class='num'>" + esc(t("money.total", "Total")) + "</th><th></th></tr></thead><tbody>" +
          txs.map(function (r) {
            if (state.editingTx === r.id) {
              return '<tr class="txedit"><td colspan="4"><div class="txform">' +
                '<input id="txe-amount" inputmode="decimal" value="' + esc((r.tx.amount / 100).toFixed(2)) + '" aria-label="' + esc(t("money.amount", "Amount")) + '">' +
                '<select id="txe-from">' + names.map(function (a) {
                  return '<option value="' + esc(a) + '"' + (a === r.tx.from ? " selected" : "") + ">" + esc(a) + "</option>";
                }).join("") + "</select>" +
                '<select id="txe-to">' + names.map(function (a) {
                  return '<option value="' + esc(a) + '"' + (a === r.tx.to ? " selected" : "") + ">" + esc(a) + "</option>";
                }).join("") + "</select>" +
                '<input id="txe-note" value="' + esc(r.tx.note || "") + '" aria-label="' + esc(t("money.note", "What for")) + '">' +
                '<button data-tx="save" data-id="' + esc(r.id) + '" class="primary">' + esc(t("money.saveTx", "Save")) + "</button>" +
                '<button data-tx="cancel">' + esc(t("money.cancelTx", "Cancel")) + "</button></div></td></tr>";
            }
            return "<tr><td>" + esc(r.tx.date || "") + "</td><td>" + esc(r.tx.note || r.title || "") +
              '</td><td class="num">' + money(r.tx.amount) + "</td>" +
              '<td class="txacts"><button data-tx="edit" data-id="' + esc(r.id) + '" class="linkish">' +
              esc(t("money.edit", "Edit")) + "</button>" +
              ' <button data-tx="del" data-id="' + esc(r.id) + '" class="linkish danger">' +
              esc(t("action.delete", "Delete")) + "</button></td></tr>";
          }).join("") + "</tbody></table>";
      }
      /* budgets: a limit per tag, and how much of it is gone this month */
      var budgets = Loom.storage.get("budgets", {}) || {};
      var thisMonth = new Date().toISOString().slice(0, 7);
      var bars = Lg.budgetStatus(state.records, budgets, thisMonth);
      if (bars.length) {
        html += "<h3>" + esc(t("money.budgets", "Budgets")) + " <span class='mut' style='font-weight:400;font-size:.78rem'>" +
          esc(Dt ? Dt.formatMonth(thisMonth, state.lang) : thisMonth) + "</span></h3><div class='budgets'>" +
          bars.map(function (b) {
            return "<div class='budget" + (b.over ? " over" : "") + "'>" +
              "<div class='bhead'><span class='btag'>#" + esc(b.tag) + "</span>" +
              "<span class='bnum'>" + money(b.spent) + " / " + money(b.limit) + "</span>" +
              "<button class='linkish' data-budget='" + esc(b.tag) + "'>" + esc(t("money.setBudget", "Change")) + "</button></div>" +
              "<div class='bbar'><i style='width:" + b.pct + "%'></i></div>" +
              "<div class='bfoot mut'>" + (b.over
                ? tf("money.overBy", { amount: money(-b.left) })
                : tf("money.leftOf", { amount: money(b.left) })) + "</div></div>";
          }).join("") + "</div>";
      }
      html += "<p><button class='linkish' id='budget-add'>" + esc(t("money.addBudget", "Set a budget")) + "</button></p>";

      drawRecurring();

      if (spend.length) {
        html += "<h3>" + esc(t("money.spendByAccount", "Spend by account")) + "</h3><table><thead><tr><th>" +
          esc(t("money.account", "Account")) + "</th><th class='num'>" + esc(t("money.total", "Total")) + "</th></tr></thead><tbody>" +
          spend.map(function (x) {
            return "<tr><td>" + esc(x.account) + '</td><td class="num">' + money(x.paise) + "</td></tr>";
          }).join("") + "</tbody></table>";
      }
      var bal = Lg.balances(state.records);
      html += "<h3>" + esc(t("money.balances", "Balances")) + "</h3><table><thead><tr><th>" + esc(t("money.account", "Account")) +
        "</th><th>" + esc(t("money.type", "Type")) + "</th><th class='num'>" + esc(t("money.balance", "Balance")) +
        "</th></tr></thead><tbody>" +
        Object.keys(bal).sort().map(function (a) {
          var accType = Lg.typeOf(a, accounts);   /* not `t` — that is the translator */
          return "<tr><td>" + esc(a) + "</td><td>" + esc(accType) + '</td><td class="num ' + (bal[a] < 0 ? "neg" : "") + '">' + money(Math.abs(bal[a])) + (bal[a] < 0 ? " " + esc(t("money.credit", "cr")) : "") + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    $("money-body").innerHTML = html;
  }

  /* ---------- sync ---------- */
  function renderSync() {
    var https = location.protocol === "https:";
    var note = $("sync-note");
    if (!Sy) { note.className = "note warn"; note.innerHTML = esc(t("sync.noModule", "The sync module did not load.")); return; }
    note.className = "note" + (https ? " warn" : "");
    note.innerHTML = "<b>" + esc(t("sync.heading", "Two devices, one room.")) + "</b> " +
      esc(tf("sync.note", { command: "node tools/sync-host.js --pin 4821" })).replace(
        "node tools/sync-host.js --pin 4821", "<code>node tools/sync-host.js --pin 4821</code>") +
      (https ? "<br><b>" + esc(t("sync.httpsWarning", "")) + "</b>" : "") +
      "<br>" + esc(t("sync.readable", "")) +
      "<br>" + esc(t("sync.mergeNote", ""));

    var st = state.sync;
    var statusText = t("sync.status.notConnected", "not connected");
    if (st && st.status === "connected") {
      statusText = t("sync.status.connected", "connected") + (st.peer ? " \u00b7 " + tf("sync.status.room", { room: st.peer }) : "");
    } else if (st && st.status === "checking") {
      statusText = t("sync.status.checking", "checking the host\u2026");
    } else if (st && st.status === "closed") {
      statusText = t("sync.status.closed", "closed");
    }
    $("sync-status").textContent = statusText;
    $("sync-status").className = st && st.status === "connected" ? "on" : (st && st.error ? "bad" : "");
    $("sync-stop").hidden = !(st && st.ok);
    $("sync-stop").textContent = t("action.disconnect", "Disconnect");
    $("sync-connect").textContent = st && st.status === "connected" ? t("action.reconnect", "Reconnect") : t("action.connect", "Connect");

    $("sync-log").innerHTML = state.syncLog.length
      ? "<h3 style='font-size:1rem;margin:0 0 6px'>" + esc(t("sync.whatArrived", "What arrived")) + "</h3>" + state.syncLog.slice(0, 20).map(function (e) {
          return '<div class="entry"><div class="when">' + esc(e.when) + "</div>" + esc(e.text) + "</div>";
        }).join("")
      : '<p class="mut">' + esc(t("sync.nothingArrived", "Nothing has arrived yet.")) + "</p>";
  }

  function syncNote(text) {
    state.syncLog.unshift({ when: new Date().toISOString().slice(11, 19), text: text });
    state.syncLog = state.syncLog.slice(0, 50);
    try { Loom.storage.set("sync-log", state.syncLog); } catch (e) {}
  }

  function connectSync(e) {
    if (e) e.preventDefault();
    if (!Sy) return;
    var pair = (Sy && Sy.parsePairCode) ? Sy.parsePairCode($("sync-url").value.trim()) : null;
    if (pair) {
      $("sync-url").value = pair.url;
      $("sync-pin").value = pair.pin;
      $("sync-room").value = pair.room;
      say(t("sync.paired", "Paired from the host line."), "good");
    }
    var url = $("sync-url").value.trim();
    if (!/^https?:\/\//.test(url)) { say(t("sync.addressNeeded", "The host address must start with http://"), "bad"); return; }
    if (state.sync && state.sync.close) state.sync.close();
    state.sync = null;
    Loom.storage.set("sync-url", url);
    Loom.storage.set("sync-pin", $("sync-pin").value);

    $("sync-status").textContent = t("sync.status.checking", "checking the host\u2026");
    $("sync-status").className = "";

    var room = ($("sync-room").value || "nidhi").trim() || "nidhi";
    Loom.storage.set("sync-room", room);
    Sy.probe(url, $("sync-pin").value, { room: room }).then(function (res) {
      if (!res.ok) {
        state.sync = { ok: false, status: "not connected", error: res.error };
        syncNote(tf("sync.couldNotJoin", { error: res.error }));
        say(res.error, "bad");
        renderSync();
        return;
      }
      joinRoom(url);
    });
  }

  function joinRoom(url) {
    var handle = Sy.connect({
      url: url,
      pin: $("sync-pin").value,
      room: ($("sync-room").value || "nidhi").trim() || "nidhi",
      device: "nidhi-" + Math.random().toString(36).slice(2, 7),
      onStatus: function () { renderSync(); },
      onOpen: function (hello) {
        syncNote(hello && hello.clients ? tf("sync.joined", { n: hello.clients }) : t("sync.joinedPlain", "joined the room"));
        /* offer the room our vault, so the other side can merge it */
        handle.send(N.alive(state.records));
        renderSync();
      },
      onRecords: function (env) {
        var res = Sy.mergeIncoming(state.records, env.records, { Nidhi: N, ask: true });
        if (!res.ok) { syncNote(tf("sync.ignored", { error: res.error })); renderSync(); return; }
        var asked = (res.log.asked || []).length;
        if (asked) {
          var known = {};
          state.conflicts.forEach(function (c) { known[c.local.id] = true; });
          res.log.asked.forEach(function (c) { if (!known[c.local.id]) state.conflicts.push(c); });
          savePendingConflicts();
          drawConflicts();
          syncNote(tf("sync.asked", { n: asked }));
        }

        var touched = res.log.added.length + res.log.merged.length + res.log.updated.length;
        if (!touched) {
          if (!asked) syncNote(tf("sync.receivedNothing", { n: env.count }));
          renderSync();
          return;
        }
        state.applyingRemote = true;
        Promise.all(res.records.filter(function (r) {
          return res.log.added.indexOf(r.id) !== -1 ||
            res.log.updated.indexOf(r.id) !== -1 ||
            res.log.merged.some(function (m) { return m.id === r.id; });
        }).map(put)).then(function () {
          state.applyingRemote = false;
          syncNote(tf("sync.received", {
            device: env.device || "?", added: res.log.added.length + res.log.updated.length,
            merged: res.log.merged.length
          }) + (res.log.rejected.length ? tf("sync.receivedRejected", { n: res.log.rejected.length }) : ""));
          render();
        });
      }
    });
    state.sync = handle;
    if (!handle.ok) { say(handle.error, "bad"); }
    renderSync();
  }

  /* lan-kit scans the /24 this page was served from. On localhost or file://
     there is no subnet to scan, and saying so is better than a button that
     quietly finds nothing. */
  function findHosts() {
    var L = window.Lan;
    if (!L || !L.scan) { say(t("sync.noScan", "Discovery is not available here."), "bad"); return; }
    var host = location.hostname;
    var loopback = host === "localhost" || /^127\./.test(host) || location.protocol === "file:";
    if (loopback || !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      say(t("sync.noSubnet", "Open Nidhi from this machine's network address to scan the network."), "bad");
      return;
    }
    var port = 8787;
    var m = /:(\d+)/.exec($("sync-url").value || "");
    if (m) port = Number(m[1]);
    $("sync-status").textContent = t("sync.scanning", "looking for hosts on this network\u2026");
    L.scan({ port: port }).then(function (found) {
      state.hosts = found || [];
      renderSync();
      if (!state.hosts.length) say(t("sync.noHosts", "No host answered on this network."), "");
    }).catch(function (e) { say(tf("sync.scanFailed", { error: e.message }), "bad"); });
  }

  function stopSync() {
    if (state.sync && state.sync.close) state.sync.close();
    state.sync = null;
    syncNote(t("sync.disconnected", "disconnected"));
    renderSync();
  }

  function editTx(e) {
    var b = e.target.closest("[data-tx]");
    if (!b) return;
    var what = b.getAttribute("data-tx");
    if (what === "cancel") { state.editingTx = null; renderMoney(); return; }
    if (what === "edit") { state.editingTx = b.getAttribute("data-id"); renderMoney(); return; }
    if (what === "del") {
      var gone = state.records.filter(function (r) { return r.id === b.getAttribute("data-id"); })[0];
      if (!gone || !confirm(tf("dialog.delete", { title: gone.title || gone.tx.note || "" }))) return;
      put(N.remove(gone)).then(function () {
        say(t("toast.txDeleted", "Transaction removed."), "good");
        offerUndo("delete", function () { return put(gone); });
        render();
      });
      return;
    }
    if (what !== "save") return;

    var rec = state.records.filter(function (r) { return r.id === b.getAttribute("data-id"); })[0];
    if (!rec) return;
    var paise = Lg.toPaise($("txe-amount").value);
    if (paise == null) { say(t("toast.notAnAmount", "That is not an amount."), "bad"); return; }
    var res = Lg.revise(rec, {
      amount: paise, from: $("txe-from").value, to: $("txe-to").value,
      note: $("txe-note").value
    });
    if (!res.ok) { say(tf("toast.cannotPost", { errors: res.errors.join("; ") }), "bad"); return; }
    var next = N.touch(rec, { tx: res.record.tx });
    state.editingTx = null;
    put(next).then(function () {
      say(t("toast.txUpdated", "Transaction updated."), "good");
      offerUndo("tx", function () { return put(rec); });
      render();
    });
  }

  /* ---------- recurring ----------
     A rule is a template, not a transaction: it carries the repeat and the anchor,
     and posting writes an ordinary record for each instance that is due. Nothing
     is posted automatically — a vault that writes to itself while you are not
     looking is a different kind of app. */
  function drawRecurring() {
    var host = $("recurring");
    if (!host) return;
    var today = new Date().toISOString().slice(0, 10);
    var due = Lg.dueInstances(state.records, today);
    var rules = state.records.filter(function (r) { return r.tx && r.tx.repeat && !r.deleted && !r.purged; });
    if (!rules.length) { host.innerHTML = ""; return; }

    /* named one by one rather than built from a prefix, so the i18n checker can
       see every string that is actually used */
    var every = {
      weekly: t("money.everyweekly", "every week"),
      monthly: t("money.everymonthly", "every month"),
      quarterly: t("money.everyquarterly", "every quarter"),
      yearly: t("money.everyyearly", "every year")
    };
    host.innerHTML = "<h3>" + esc(t("money.recurring", "Recurring")) + "</h3>" +
      rules.map(function (r) {
        var next = Lg.addPeriod(r.tx.anchor || r.tx.date, r.tx.repeat, Number(r.tx.posted) || 0);
        var mine = due.filter(function (d) { return d.template.id === r.id; }).length;
        return "<div class='rule'><div class='bhead'><span class='btag'>" + esc(r.title || "—") + "</span>" +
          "<span class='bnum'>" + money(r.tx.amount) + " · " + esc(every[r.tx.repeat] || r.tx.repeat) + "</span>" +
          "<button class='linkish' data-stop-rule='" + esc(r.id) + "'>" + esc(t("money.stopRule", "Stop")) + "</button></div>" +
          "<div class='bfoot mut'>" + (mine
            ? esc(tf("money.dueNow", { n: mine }))
            : esc(tf("money.nextDue", { date: next || "—" }))) + "</div></div>";
      }).join("") +
      (due.length ? "<p><button class='primary' id='post-due'>" + esc(tf("money.postDue", { n: due.length })) + "</button></p>" : "");
  }

  function postDue() {
    var today = new Date().toISOString().slice(0, 10);
    var due = Lg.dueInstances(state.records, today);
    if (!due.length) return;
    var now = new Date().toISOString().replace(/\D/g, "");
    var made = [], touched = {};

    due.forEach(function (d, i) {
      var t = d.template;
      var rec = N.newRecord({
        title: (t.title || "Recurring") + " — " + d.date,
        folder: t.folder || "finance",
        tags: (t.tags || []).slice(),
        body: ""
      }, { id: "rec-" + now + "-" + i });
      rec.tx = {
        amount: t.tx.amount, from: t.tx.from, to: t.tx.to,
        date: d.date, note: t.tx.note || t.title || ""
      };
      made.push(rec);
      touched[t.id] = (touched[t.id] || 0) + 1;
    });

    Promise.all(made.map(put)).then(function () {
      /* advance each rule by the number of instances written */
      return Promise.all(Object.keys(touched).map(function (id) {
        var t = state.records.filter(function (r) { return r.id === id; })[0];
        if (!t) return null;
        var next = Object.assign({}, t, { tx: Object.assign({}, t.tx, {
          posted: (Number(t.tx.posted) || 0) + touched[id]
        }) });
        return put(next);
      }));
    }).then(function () {
      say(tf("money.postedDue", { n: made.length }), "good");
      render();
    });
  }

  function stopRule(id) {
    var t = state.records.filter(function (r) { return r.id === id; })[0];
    if (!t || !confirm(tf("money.stopConfirm", { title: t.title || "" }))) return;
    var next = Object.assign({}, t, { tx: Object.assign({}, t.tx) });
    delete next.tx.repeat;
    delete next.tx.anchor;
    delete next.tx.posted;
    put(next).then(function () { say(t("money.ruleStopped", "The rule is stopped."), "good"); render(); });
  }

  /* The symbol is a setting, not a constant. Everything that shows money goes
     through here so there is one place to change it. */
  function money(paise) { return Lg.money(paise, Loom.storage.get("currency", "\u20b9")); }

  function postTransaction(e) {
    if (e) e.preventDefault();
    if (!Lg) return;
    var paise = Lg.toPaise($("tx-amount").value);
    if (paise == null) { say(t("toast.notAnAmount", "That is not an amount."), "bad"); return; }
    var res = Lg.post({
      amount: paise,
      from: $("tx-from").value,
      to: $("tx-to").value,
      note: $("tx-note").value
    });
    if (!res.ok) { say(tf("toast.cannotPost", { errors: res.errors.join("; ") }), "bad"); return; }
    var rec = N.newRecord({
      title: ($("tx-note").value || "").trim() || (res.tx.from + " \u2192 " + res.tx.to),
      body: money(res.tx.amount) + " from " + res.tx.from + " to " + res.tx.to,
      folder: "finance",
      tags: ["transaction"]
    });
    rec.tx = res.tx;
    put(rec).then(function () {
      $("tx-amount").value = ""; $("tx-note").value = "";
      render();
      say(tf("toast.posted", { amount: money(res.tx.amount) }), "good");
    });
  }

  /* ---------- editor ---------- */
  function openEditor(rec, opener) {
    state.editorOpener = opener || document.activeElement;
    state.editorOpenerId = (opener && opener.dataset && opener.dataset.id) || null;
    state.editing = rec || N.newRecord({ folder: state.folder === "all" ? "inbox" : state.folder });
    $("e-title").value = state.editing.title || "";
    $("e-body").value = state.editing.body || "";
    $("e-folder").value = state.editing.folder;
    $("e-tags").value = (state.editing.tags || []).join(", ");
    $("e-title").disabled = !!state.editing.sealed;
    $("e-body").disabled = !!state.editing.sealed;
    $("e-seal").textContent = state.editing.sealed ? t("action.unseal", "Unseal") : t("action.seal", "Seal");
    $("e-del").hidden = !state.records.some(function (r) { return r.id === state.editing.id; });
    $("e-suggest").hidden = true;
    $("e-suggest").innerHTML = "";
    state.draftTouched = false;
    $("e-preview").hidden = true;
    $("e-body").hidden = false;
    $("e-preview-btn").textContent = t("editor.preview", "Preview");
    drawFollowUp();
    drawEditorState();
    drawFiles();
    drawLmButton();
    offerDraft(state.editing);
    $("editor").hidden = false;
    $("list").hidden = true;
    $("folders").hidden = true;
    $("e-title").focus();
    drawBacklinks();
  }

  function closeEditor() {
    if (state.draftTimer) { clearTimeout(state.draftTimer); state.draftTimer = null; saveDraft(); }
    /* Remember where to put focus, but do not move it yet: the list is about to
       be re-rendered, and focusing a node that render() then throws away leaves
       focus on the body. */
    state.pendingFocusId = state.editorOpenerId;
    state.editorOpener = null;
    state.editorOpenerId = null;
    state.editing = null;
    $("editor").hidden = true;
    $("list").hidden = state.view !== "records";
    $("folders").hidden = state.view !== "records";
  }

  function drawBacklinks() {
    var rec = state.editing;
    if (!rec) return;
    var host = $("e-links");
    if (rec.sealed) { host.innerHTML = '<span class="mut">' + esc(t("editor.sealedLinks", "Sealed")) + "</span>"; return; }
    var links = N.parseLinks(rec.body);
    var bl = backlinksFor(rec.id);
    var titles = {};
    N.alive(state.records).forEach(function (r) { titles[r.title.toLowerCase()] = r; });
    var out = "";
    if (links.length) {
      out += "<b>" + esc(t("editor.linksOut", "Links out")) + "</b> " + links.map(function (l) {
        var target = titles[l.toLowerCase()];
        return target ? '<span class="tag">' + esc(l) + "</span>"
                      : '<span class="tag dead">' + esc(l) + " \u2014 " + esc(t("editor.missing", "missing")) + "</span>";
      }).join(" ");
    }
    if (bl.length) {
      var names = bl.map(function (id) {
        var r = state.records.filter(function (x) { return x.id === id; })[0];
        return '<span class="tag">' + esc(r ? r.title : id) + "</span>";
      });
      out += (out ? "<br>" : "") + "<b>" + esc(t("editor.linkedFrom", "Linked from")) + "</b> " + names.join(" ");
    }
    host.innerHTML = out || '<span class="mut">' + esc(t("editor.noLinks", "Type [[Another record]] to link.")) + "</span>";
  }

  /* ---------- draft autosave ----------
     Closing the tab with the editor open used to lose the text. The draft is
     written to localStorage on a debounce and offered back on the next open. */
  /* A record that is not in the vault yet has no stable id — the next "New
     record" gets a different one — so its draft lives under one shared key. */
  function isSaved(rec) {
    return !!(rec && rec.id && state.records.some(function (r) { return r.id === rec.id; }));
  }
  function draftKey(rec) {
    return isSaved(rec) ? "draft:" + rec.id : "draft:new";
  }

  function saveDraft() {
    var rec = state.editing;
    if (!rec || rec.sealed || !state.draftTouched) return;
    var draft = {
      id: rec.id,
      title: $("e-title").value,
      body: $("e-body").value,
      folder: $("e-folder").value,
      tags: $("e-tags").value,
      at: new Date().toISOString()
    };
    var saved = isSaved(rec);
    if (saved && draft.title === (rec.title || "") && draft.body === (rec.body || "") &&
        draft.folder === rec.folder && N.cleanTags(draft.tags).join(",") === (rec.tags || []).join(",")) {
      clearDraft(rec);             /* nothing to keep: it matches what is on disk */
      return;
    }
    if (!saved && !draft.title.trim() && !draft.body.trim()) { clearDraft(rec); return; }
    Loom.storage.set(draftKey(rec), draft);
    state.draft = draft;
  }

  /* Clear by record, not by id: draftKey() needs the record to know whether it
     is in the vault yet, and passing a bare id silently cleared the wrong key. */
  function clearDraft(rec) {
    var id = rec && rec.id ? rec.id : (typeof rec === "string" ? rec : null);
    if (id) Loom.storage.remove("draft:" + id);
    Loom.storage.remove("draft:new");
    state.draft = null;
    state.draftTouched = false;
    var banner = $("e-draft");
    if (banner) banner.hidden = true;
  }

  function offerDraft(rec) {
    var draft = Loom.storage.get(draftKey(rec), null);
    var banner = $("e-draft");
    if (!draft) { banner.hidden = true; return; }
    banner.hidden = false;
    banner.innerHTML = "<b>" + esc(t("editor.draftTitle", "Unsaved draft")) + "</b> " +
      esc(tf("editor.draftFrom", { time: String(draft.at).slice(11, 16) })) +
      ' <button id="draft-restore" class="sugg">' + esc(t("action.restoreDraft", "Restore it")) + "</button>" +
      ' <button id="draft-discard" class="sugg">' + esc(t("action.discard", "Discard")) + "</button>";
    $("draft-restore").addEventListener("click", function () {
      $("e-title").value = draft.title || "";
      $("e-body").value = draft.body || "";
      $("e-folder").value = draft.folder || rec.folder;
      $("e-tags").value = draft.tags || "";
      banner.hidden = true;
      state.draftTouched = true;
      drawBacklinks();
      say(t("toast.draftRestored", "Draft restored."), "good");
    });
    $("draft-discard").addEventListener("click", function () {
      clearDraft(rec);
      banner.hidden = true;
    });
  }

  function scheduleDraft() {
    if (state.draftTimer) clearTimeout(state.draftTimer);
    state.draftTimer = setTimeout(function () { state.draftTimer = null; saveDraft(); }, 400);
  }

  /* ---------- filing suggestions ----------
     What you turn down is remembered, so the same bad idea is not offered twice for
     the same note. It lives in local storage beside the rest of the settings: it is
     a preference, not part of the vault, and it should not travel in an export. */
  function feedback() { return Loom.storage.get("suggest-feedback", { folders: {}, tags: {} }) || { folders: {}, tags: {} }; }
  function suppressed() { return Loom.storage.get("suggest-suppressed", {}) || {}; }

  function recordFeedback(kind, key, accepted) {
    if (!key) return;
    var f = feedback();
    f[kind] = f[kind] || {};
    f[kind][key] = f[kind][key] || { accepted: 0, rejected: 0 };
    if (accepted) f[kind][key].accepted = (f[kind][key].accepted || 0) + 1;
    else f[kind][key].rejected = (f[kind][key].rejected || 0) + 1;
    Loom.storage.set("suggest-feedback", f);
  }

  function suppressTag(tag) {
    var rec = state.editing;
    if (!rec || !tag) return;
    var all = suppressed();
    var list = all[rec.id] || [];
    if (list.indexOf(tag) === -1) list.push(tag);
    all[rec.id] = list;
    Loom.storage.set("suggest-suppressed", all);
    recordFeedback("tags", tag, false);
    runSuggest();
    say(tf("suggest.rejected", { tag: tag }), "");
  }

  /* ---------- filing suggestions ---------- */
  function runSuggest() {
    var rec = state.editing;
    if (!rec) return;
    var host = $("e-suggest");
    if (!Sg) { host.hidden = false; host.innerHTML = '<span class="why">' + esc(t("suggest.unavailable", "The suggester did not load.")) + "</span>"; return; }
    var res;
    try {
      res = Sg.suggest({ title: $("e-title").value, body: $("e-body").value, tags: $("e-tags").value },
        state.records, { feedback: feedback(), recordId: rec.id, suppressed: suppressed() });
    } catch (e) {
      host.hidden = false; host.innerHTML = '<span class="why">' + esc(tf("suggest.failed", { error: e.message })) + "</span>"; return;
    }
    host.hidden = false;
    if (!res.canSuggest) {
      host.innerHTML = "<b>" + esc(t("suggest.none", "No suggestion.")) + '</b> <span class="why">' + esc(reasonLabel(res.reason)) + "</span>";
      return;
    }
    var html = "<b>" + esc(t("suggest.heading", "Suggested")) + "</b>";
    html += '<div class="line"><span class="lead">' + esc(t("suggest.folder", "folder")) + '</span><button class="sugg" data-folder="' +
      esc(res.folder) + '">' + esc(folderLabel(res.folder)) +
      (res.folderConfidence ? " \u00b7 " + Math.round(res.folderConfidence * 100) + "%" : "") + "</button></div>";
    if (res.tags.length) {
      html += '<div class="line"><span class="lead">' + esc(t("suggest.tags", "tags")) + "</span>" + res.tags.map(function (g) {
        return '<button class="sugg" data-tag="' + esc(g) + '">#' + esc(g) + "</button>" +
          '<button class="reject" data-reject-tag="' + esc(g) + '" title="' + esc(t("suggest.reject", "Not this one")) +
          '" aria-label="' + esc(t("suggest.reject", "Not this one")) + '">&times;</button>';
      }).join("") + "</div>";
    }
    if (res.basis.length) {
      html += '<div class="line"><span class="why">' + esc(tf("suggest.because", {
        list: res.basis.map(function (b) { return b.title + " (" + folderLabel(b.folder) + ")"; }).join(", ")
      })) + "</span></div>";
    }
    if (res.reason && res.folder === "inbox") html += '<div class="line"><span class="why">' + esc(reasonLabel(res.reason)) + "</span></div>";
    host.innerHTML = html;
  }

  function applySuggestionFolder(f) {
    $("e-folder").value = f;
    say(tf("toast.folderSet", { folder: folderLabel(f) }), "good");
  }
  function applySuggestionTag(g) {
    var cur = N.cleanTags($("e-tags").value);
    if (cur.indexOf(g) === -1) cur.push(g);
    $("e-tags").value = cur.join(", ");
  }

  /* ---------- preview and editor state ---------- */
  function togglePreview() {
    var previewing = !$("e-preview").hidden;
    if (!previewing) {
      if (!Md) { say(t("toast.previewUnavailable", "The preview did not load."), "bad"); return; }
      $("e-preview").innerHTML = Md.render($("e-body").value);
      $("e-preview").hidden = false;
      $("e-body").hidden = true;
      $("e-preview-btn").textContent = t("editor.write", "Write");
    } else {
      $("e-preview").hidden = true;
      $("e-body").hidden = false;
      $("e-preview-btn").textContent = t("editor.preview", "Preview");
      $("e-body").focus();
    }
  }

  function drawEditorState() {
    if (!state.editing) return;
    var body = $("e-body").value;
    var words = Md ? Md.wordCount(body) : 0;
    $("e-stats").textContent = tf("editor.stats", { words: words, chars: body.length });
    var dirty = state.draftTouched;
    var el = $("e-dirty");
    el.textContent = dirty ? t("editor.unsaved", "unsaved") : t("editor.saved", "saved");
    el.className = dirty ? "dirty" : "clean";
    el.title = dirty ? t("editor.dirtyHint", "") : "";
  }

  function saveEditor() {
    var rec = state.editing;
    if (!rec) return;
    if (rec.sealed) { closeEditor(); render(); return; }
    var next = N.touch(rec, {
      title: $("e-title").value,
      body: $("e-body").value,
      folder: $("e-folder").value,
      tags: $("e-tags").value
    });
    var fu = readFollowUp(next);
    if (fu) next.followUp = fu; else delete next.followUp;
    var v = N.validate(next);
    if (!v.ok) { say(tf("toast.cannotSave", { errors: v.errors.join("; ") }), "bad"); return; }

    /* A title is an address. Renaming without rewriting the links turns every one of
       them into a dangling pointer, so the rename does both — and says how many notes
       it touched, because those are other people's words, not this one's. */
    var renamedTitle = String(next.title || "").trim();
    if (renamedTitle && renamedTitle !== String(rec.title || "").trim()) {
      var renamed = N.rename(state.records, rec.id, renamedTitle);
      if (renamed.ok && renamed.links) {
        var others = renamed.records.filter(function (r) { return r.id !== rec.id; });
        var mine = renamed.records.filter(function (r) { return r.id === rec.id; })[0] || next;
        return Promise.all(others.map(put)).then(function () {
          clearDraft(mine);
          return put(mine).then(function () {
            say(tf("toast.renamed", { n: renamed.links }), "good");
            closeEditor();
            render();
          });
        });
      }
    }

    clearDraft(next);
    put(next).then(function () { say(t("toast.saved", "Saved."), "good"); closeEditor(); render(); });
  }

  function deleteEditor() {
    var rec = state.editing;
    if (!rec) return;
    if (!confirm(tf("dialog.delete", { title: rec.title || t("list.untitled", "Untitled") }))) return;
    clearDraft(rec);
    put(N.remove(rec)).then(function () {
      say(t("toast.deleted", "Moved to Recently deleted."), "good");
      offerUndo("delete", function () { return put(rec); });
      closeEditor(); render();
    });
  }

  function restoreRecord(id) {
    var rec = state.records.filter(function (r) { return r.id === id; })[0];
    if (!rec) return;
    if (rec.purged) { say(t("toast.restorePurged", "That record was purged."), "bad"); return; }
    put(N.restore(rec)).then(function () {
      say(tf("toast.restored", { title: rec.title || t("list.untitled", "Untitled") }), "good");
      render();
    });
  }

  function purgeRecord(id) {
    var rec = state.records.filter(function (r) { return r.id === id; })[0];
    if (!rec) return;
    if (!confirm(tf("dialog.purge", { title: rec.title || t("list.untitled", "Untitled") }))) return;
    put(N.purge(rec)).then(function () {
      say(t("toast.purged", "Purged."), "good");
      render();
    });
  }

  /* ---------- sealing ---------- */
  function toggleSeal() {
    var rec = state.editing;
    if (!rec) return;
    if (!CK || !CK.available()) {
      say(t("toast.sealNoCrypto", "Sealing needs a secure context."), "bad");
      return;
    }
    var pass = prompt(rec.sealed ? t("dialog.unsealPass", "Passphrase to unseal:")
                                 : t("dialog.sealPass", "Passphrase to seal this record with:"));
    if (!pass) return;
    if (rec.sealed) {
      CK.openString(rec.cipher, pass).then(function (text) {
        var open = N.touch(rec, { body: text });
        open.sealed = false; open.cipher = null;
        return put(open).then(function () { say(t("toast.unsealed", "Unsealed."), "good"); openEditor(open); render(); });
      }).catch(function () { say(t("toast.sealWrong", "That passphrase does not open this record."), "bad"); });
      return;
    }
    var body = $("e-body").value;
    if (!body.trim()) { say(t("toast.sealEmpty", "There is nothing to seal yet."), "bad"); return; }
    CK.sealString(body, pass).then(function (b64) {
      var sealed = N.touch(rec, { title: $("e-title").value, body: "" });
      sealed.sealed = true; sealed.cipher = b64;
      sealed.tags = N.cleanTags($("e-tags").value);
      sealed.folder = $("e-folder").value;
      return put(sealed).then(function () { say(t("toast.sealed", "Sealed."), "good"); openEditor(sealed); render(); });
    }).catch(function (e) { say(tf("toast.sealFailed", { error: e.message }), "bad"); });
  }

  /* ---------- asking the vault ----------
     The retrieval half needs nothing but the records, so it always works. When a
     model is configured it answers from those records and must cite them; an answer
     that cites nothing is not shown, because an uncited sentence about your own
     health notes is worse than the notes themselves. */
  function openAsk(opener) {
    state.sheetOpener = opener || document.activeElement;
    $("ask-title").textContent = t("ask.title", "Ask");
    $("ask-close").textContent = t("action.close", "Close");
    $("ask-note").textContent = t("ask.note", "Answered from your own records. Nothing is sent unless a model is on.");
    $("ask-q").placeholder = t("ask.placeholder", "What did I write about\u2026?");
    $("ask-go").textContent = t("ask.go", "Ask");
    $("ask-out").innerHTML = "";
    $("ask-sheet").hidden = false;
    $("ask-q").focus();
  }

  function askVault() {
    if (!Ak) return;
    var q = $("ask-q").value.trim();
    var out = $("ask-out");
    if (!q) { out.innerHTML = ""; return; }

    var found = Ak.search(state.records, q);
    if (!found.hits.length) {
      out.innerHTML = '<p class="mut">' + esc(t("ask.nothing", "Nothing in the vault matches that.")) + "</p>";
      return;
    }

    var list = '<h3 style="font-size:1rem;margin:0 0 6px">' + esc(t("ask.from", "From your records")) + "</h3>" +
      found.hits.map(function (h, i) {
        return '<div class="hit" data-open="' + esc(h.record.id) + '" tabindex="0" role="button">' +
          '<b>[' + (i + 1) + "] " + esc(h.record.title || t("list.untitled", "Untitled")) + "</b>" +
          '<div class="mut" style="font-size:.8rem">' + esc(h.snippet) + "</div></div>";
      }).join("");

    if (!lmEnabled()) {
      out.innerHTML = list +
        '<p class="mut" style="font-size:.76rem;margin:8px 0 0">' +
        esc(t("ask.noModel", "That is the matching text. Turn on a model in \u2726 Model for a written answer.")) + "</p>";
      return;
    }

    var cfg = lmConfig();
    out.innerHTML = list + '<p class="mut" id="ask-working">' + esc(t("lm.working", "")) + "</p>";
    currentKey().then(function (key) {
      return Lm.complete(cfg.provider, Object.assign({}, cfg, { key: key }), Ak.prompt(q, found.hits));
    }).then(function (answer) {
      var c = Ak.citations(answer, found.hits);
      if (c.uncited || c.invented.length) {
        $("ask-working").textContent = t("ask.uncited",
          "The model answered without naming a record, so the answer is not shown. The matches above are.");
        return;
      }
      var host = $("ask-working");
      host.className = "";
      host.innerHTML = '<div class="answer" style="font-size:.9rem;margin:10px 0">' + esc(answer) + "</div>" +
        '<div class="mut" style="font-size:.76rem">' + esc(tf("ask.cited", { n: c.used.length })) + "</div>";
    }).catch(function (e) {
      $("ask-working").textContent = tf("lm.failed", { error: e.message });
    });
  }

  /* ---------- the map ----------
     Records as dots, links as lines. It answers a question the list cannot: what
     is connected to what, and what is connected to nothing. */
  function drawMap() {
    if (!Gr) return;
    var graph = Gr.build(state.records, { parseLinks: N.parseLinks });
    var placed = Gr.layout(graph, { iterations: 220 });
    var byId = {};
    graph.nodes.forEach(function (n) { byId[n.id] = n; });

    $("map-note").textContent = tf("map.note", {
      n: graph.nodes.length, e: graph.edges.length, orphans: graph.orphans
    });

    if (!graph.nodes.length) {
      $("map-body").innerHTML = '<p class="mut">' + esc(t("map.empty", "No records to map yet.")) + "</p>";
      return;
    }

    var W = 720, H = 460, pad = 18;
    var px = function (x) { return pad + x * (W - pad * 2); };
    var py = function (y) { return pad + y * (H - pad * 2); };
    var pos = {};
    placed.forEach(function (p) { pos[p.id] = p; });

    var edges = graph.edges.map(function (e) {
      var a = pos[e.from], b = pos[e.to];
      if (!a || !b) return "";
      return '<line class="edge" x1="' + px(a.x).toFixed(1) + '" y1="' + py(a.y).toFixed(1) +
        '" x2="' + px(b.x).toFixed(1) + '" y2="' + py(b.y).toFixed(1) + '"></line>';
    }).join("");

    var labelled = 0;
    var dots = placed.map(function (p) {
      var node = byId[p.id];
      var r = 4 + Math.min(7, node.degree * 1.6);
      var cx = px(p.x).toFixed(1), cy = py(p.y).toFixed(1);
      /* a label for anything with a link, capped so a large vault does not turn
         into a wall of text */
      var label = (node.degree >= 1 && labelled < 14) && (labelled++, true)
        ? '<text class="label" x="' + cx + '" y="' + (Number(cy) - r - 6).toFixed(1) + '">' +
          esc(String(node.title || "").slice(0, 22)) + "</text>"
        : "";
      return '<g class="node f' + Gr.folderIndex(node.folder) + (node.orphan ? " orphan" : "") + '"' +
        ' data-open="' + esc(node.id) + '" tabindex="0" role="button" aria-label="' +
        esc(node.title + " · " + tf("map.degree", { n: node.degree })) + '">' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + r.toFixed(1) + '"></circle>' + label +
        '<title>' + esc(node.title + " · " + tf("map.degree", { n: node.degree })) + "</title>" +
        "</g>";
    }).join("");

    /* where the unlinked notes sit, so "nothing points here" is visible */
    var ring = graph.orphans
      ? '<circle class="orphan-ring" cx="' + (W / 2) + '" cy="' + (H / 2) + '" r="' +
        (0.42 * (W - pad * 2)).toFixed(1) + '"></circle>'
      : "";

    $("map-body").innerHTML = '<svg class="map" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' +
      esc(tf("map.alt", { n: graph.nodes.length, e: graph.edges.length })) + '">' + ring + edges + dots + "</svg>" +
      (graph.dangling.length
        ? '<p class="mut" style="font-size:.76rem;margin:8px 0 0">' +
          esc(tf("map.dangling", { n: graph.dangling.length })) + "</p>" : "");
  }

  function openMap(opener) {
    state.sheetOpener = opener || document.activeElement;
    $("map-title").textContent = t("map.title", "Map");
    $("map-close").textContent = t("action.close", "Close");
    drawMap();
    $("map-sheet").hidden = false;
    $("map-close").focus();
  }

  /* ---------- the clinician summary ----------
     A file the person can hand to somebody else. It is generated in the page and
     downloaded, so nothing leaves the device to produce it. */
  function clinicianSummary() {
    if (!Cl) return;
    var name = Loom.storage.get("clinician-name", "") || "";
    var answer = prompt(t("clinician.name", "Name to put on the summary (leave empty to omit):"), name);
    if (answer === null) return;
    Loom.storage.set("clinician-name", answer);
    var html = Cl.report(state.records, { name: answer });
    var file = "nidhi-health-" + new Date().toISOString().slice(0, 10) + ".html";
    if (downloadBlob(file, html, "text/html")) {
      say(tf("clinician.made", { name: file }), "good");
    }
  }

  /* ---------- the severity chart ----------
     A line, drawn by hand in SVG, because a chart library is a dependency and this
     is a hundred lines. The x axis is real time, not one step per record: three
     readings in a week and then nothing for a month must look like that, not like
     steady progress. Each point carries a <title>, which is a tooltip the browser
     shows on hover and a screen reader reads without any JavaScript at all. */
  function severityChartSVG(series) {
    if (!series || !series.points.length) {
      return '<span class="mut" style="font-size:.8rem">' +
        esc(t("health.noSeverity", "No severity recorded yet.")) + "</span>";
    }
    var W = 640, H = 150, padL = 26, padR = 10, padT = 10, padB = 24;
    var iw = W - padL - padR, ih = H - padT - padB;
    var pts = series.points;
    var px = function (x) { return padL + x * iw; };
    var py = function (y) { return padT + (1 - y) * ih; };

    var line = pts.map(function (p, i) {
      return (i ? "L" : "M") + px(p.x).toFixed(1) + " " + py(p.y).toFixed(1);
    }).join(" ");

    var dots = pts.map(function (p) {
      return '<circle class="pt" cx="' + px(p.x).toFixed(1) + '" cy="' + py(p.y).toFixed(1) +
        '" r="3.5"><title>' + esc(p.date + " · " + p.title + " · " + tf("health.severity", { n: p.severity })) +
        "</title></circle>";
    }).join("");

    var grid = [1, 3, 5].map(function (v) {
      return '<line class="grid" x1="' + padL + '" y1="' + py(v / 5).toFixed(1) + '" x2="' + (W - padR) +
        '" y2="' + py(v / 5).toFixed(1) + '"></line>' +
        '<text class="tick" x="' + (padL - 6) + '" y="' + (py(v / 5) + 3.5).toFixed(1) + '">' + v + "</text>";
    }).join("");

    var firstLabel = Dt ? Dt.formatDate(series.min, state.lang) : series.min;
    var lastLabel = Dt ? Dt.formatDate(series.max, state.lang) : series.max;

    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' +
      esc(tf("health.chartAlt", { n: pts.length, from: firstLabel, to: lastLabel })) + '">' +
      grid +
      '<path class="line" d="' + line + '"></path>' + dots +
      '<text class="tick x" x="' + padL + '" y="' + (H - 6) + '">' + esc(firstLabel) + "</text>" +
      '<text class="tick x end" x="' + (W - padR) + '" y="' + (H - 6) + '">' + esc(lastLabel) + "</text>" +
      "</svg>" +
      (series.gapDays >= 21
        ? '<p class="mut" style="font-size:.74rem;margin:4px 0 0">' +
          esc(tf("health.bigGap", { n: series.gapDays })) + "</p>"
        : "");
  }

  /* ---------- attachments ----------
     The bytes go into IndexedDB beside the records; the record keeps only the
     metadata, so an export and a sync payload stay small. Removing a file removes
     the row it points at, and a sweep at boot clears rows nothing points to. */
  /* web-kit's storage helper opens the database at version 1 and creates only
     the store it is asked for, so a second store in the same database can never
     appear — the open is a no-op upgrade and the transaction throws
     NotFoundError. This opens at version 2 and creates "files" on the way up. */
  var FILE_DB = "nidhi-files", FILE_STORE = "files";
  var fileDb = null;

  function openFiles() {
    if (fileDb) return Promise.resolve(fileDb);
    return new Promise(function (res, rej) {
      var req = indexedDB.open(FILE_DB, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(FILE_STORE)) db.createObjectStore(FILE_STORE);
      };
      req.onsuccess = function () { fileDb = req.result; res(fileDb); };
      req.onerror = function () { rej(req.error); };
    });
  }

  function fileTx(mode, fn) {
    return openFiles().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(FILE_STORE, mode);
        var out = fn(t.objectStore(FILE_STORE));
        t.oncomplete = function () { res(out && out.result); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error); };
      });
    });
  }

  function putFile(id, blob) {
    return fileTx("readwrite", function (s) { return s.put(blob, id); });
  }
  function getFile(id) {
    return fileTx("readonly", function (s) { return s.get(id); });
  }
  function deleteFile(id) {
    return fileTx("readwrite", function (s) { return s.delete(id); });
  }
  function allFileKeys() {
    return fileTx("readonly", function (s) { return s.getAllKeys(); });
  }

  function addFiles(fileList) {
    var rec = state.editing;
    if (!rec) return Promise.resolve(0);
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var current = rec, added = [], refused = null;

    files.forEach(function (f) {
      var res = N.attach(current, f);
      if (!res.ok) { refused = res.error; return; }
      current = res.record;
      added.push({ meta: res.file, blob: f });
    });

    if (!added.length) {
      say(refused === "too many files" ? tf("file.tooMany", { n: N.MAX_FILES })
        : refused === "file is larger than 8 MB" ? t("file.tooBig", "That file is larger than 8 MB.")
        : tf("file.failed", { error: refused || "" }), "bad");
      return Promise.resolve(0);
    }
    state.editing = current;
    return Promise.all(added.map(function (a) {
      return a.blob.arrayBuffer().then(function (buf) { return putFile(a.meta.id, buf); });
    }))
      .then(function () {
        drawFiles();
        say(added.length === 1 ? tf("file.attached", { name: added[0].meta.name })
                               : tf("file.attached", { name: added.length + " files" }), "good");
        return added.length;
      })
      .catch(function (e) {
        say(tf("file.failed", { error: e.message }), "bad");
        return 0;
      });
  }

  function removeFile(id) {
    var rec = state.editing;
    if (!rec) return;
    var res = N.detach(rec, id);
    if (!res.ok) return;
    var name = ((rec.files || []).filter(function (f) { return f.id === id; })[0] || {}).name || "";
    state.editing = res.record;
    deleteFile(id).catch(function () {});
    drawFiles();
    say(tf("file.detached", { name: name }), "good");
  }

  function openFile(id) {
    getFile(id).then(function (buf) {
      if (!buf) { say(tf("file.failed", { error: "not found" }), "bad"); return; }
      var meta = ((state.editing.files || []).filter(function (f) { return f.id === id; })[0] || {});
      var blob = new Blob([buf], { type: meta.type || "application/octet-stream" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.target = "_blank"; a.rel = "noopener";
      if (meta.name) a.download = meta.name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
    });
  }

  function humanSize(bytes) {
    var b = Number(bytes) || 0;
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return Math.round(b / 1024) + " KB";
    return (b / (1024 * 1024)).toFixed(1) + " MB";
  }

  /* A follow-up only makes sense on a health record, so the fields only appear
     there. Empty fields mean no follow-up rather than an empty one. */
  function drawFollowUp() {
    var host = $("e-followup");
    if (!host) return;
    var rec = state.editing;
    var isHealth = !!(rec && rec.folder === "health");
    host.hidden = !isHealth;
    if (!isHealth) return;
    var f = (rec && rec.followUp) || {};
    $("e-remedy").value = f.remedy || "";
    $("e-potency").value = f.potency || "";
    $("e-response").value = f.response || "";
    $("e-fu-note").value = f.note || "";
  }

  function readFollowUp(rec) {
    if (!rec || rec.folder !== "health") return null;
    var f = {
      remedy: $("e-remedy").value.trim(),
      potency: $("e-potency").value.trim(),
      response: $("e-response").value.trim(),
      note: $("e-fu-note").value.trim()
    };
    if (!f.remedy && !f.potency && !f.response && !f.note) return null;
    f.date = (rec.followUp && rec.followUp.date) || rec.created;
    return f;
  }

  function drawFiles() {
    var host = $("e-files");
    if (!host) return;
    var rec = state.editing;
    if (!rec) { host.innerHTML = ""; return; }
    var files = rec.files || [];
    var sealedNote = rec.sealed ? '<p class="mut" style="font-size:.74rem;margin:6px 0 0">' +
      esc(t("file.sealed", "")) + "</p>" : "";
    if (!files.length) {
      host.innerHTML = '<p class="mut" style="font-size:.76rem;margin:0">' +
        esc(t("file.none", "No files attached.")) + "</p>" + sealedNote;
      return;
    }
    host.innerHTML = '<div class="filelist">' + files.map(function (f) {
      var thumb = f.type && f.type.indexOf("image/") === 0
        ? '<img data-thumb="' + esc(f.id) + '" alt="">' : "";
      return '<div class="fileitem">' + thumb +
        '<span class="fname" title="' + esc(f.name) + '">' + esc(f.name) + "</span>" +
        '<span class="fsize">' + esc(humanSize(f.size)) + "</span>" +
        '<button data-file="open" data-id="' + esc(f.id) + '">' + esc(t("file.open", "Open")) + "</button>" +
        '<button class="x" data-file="remove" data-id="' + esc(f.id) + '">' + esc(t("file.remove", "Remove")) + "</button>" +
        "</div>";
    }).join("") + "</div>" + sealedNote;

    /* thumbnails last, and only for images, so a big file does not block the form */
    files.filter(function (f) { return f.type && f.type.indexOf("image/") === 0; }).forEach(function (f) {
      getFile(f.id).then(function (buf) {
        if (!buf) return;
        var img = host.querySelector('[data-thumb="' + f.id + '"]');
        if (img) img.src = URL.createObjectURL(new Blob([buf], { type: f.type }));
      }).catch(function () {});
    });
  }

  /* Rows in the file store that no record points at — a record deleted while the
     tab was closed leaves them behind. */
  function sweepFiles() {
    var live = N.fileIds(state.records);
    return allFileKeys().then(function (keys) {
      var orphans = (keys || []).filter(function (k) { return live.indexOf(k) === -1; });
      return Promise.all(orphans.map(deleteFile)).then(function () { return orphans.length; });
    }).catch(function () { return 0; });
  }

  /* ---------- reading a statement ----------
     Parse, show what was understood, then write only on a second press. The rows
     it could not read are counted and named; the ones already in the ledger are
     named too, because "imported 42" and "imported 42, skipped 8" are different
     statements of the same event. */
  function openStatement() {
    var names = Object.keys(Lg.DEFAULT_ACCOUNTS || {}).filter(function (a) {
      return Lg.typeOf(a, Lg.DEFAULT_ACCOUNTS) === "asset" || a === "card";
    });
    $("statement-from").innerHTML = names.map(function (a) {
      return '<option value="' + esc(a) + '"' + (a === "bank" ? " selected" : "") + ">" + esc(a) + "</option>";
    }).join("");
    $("statement-panel").hidden = false;
    $("statement-open").hidden = true;
    $("statement-out").innerHTML = "";
    $("statement-import").hidden = true;
    $("statement-status").textContent = "";
    $("statement-text").focus();
  }

  function previewStatement() {
    if (!St) { say(t("toast.exportFailed", ""), "bad"); return; }
    var parsed = St.parse($("statement-text").value);
    state.statement = parsed;
    var out = $("statement-out");
    $("statement-import").hidden = true;

    if (!parsed.ok) {
      $("statement-status").textContent = t("statement.nothing", "Nothing could be read.");
      out.innerHTML = '<p class="mut" style="font-size:.8rem">' +
        esc(tf("statement.skipped", { n: parsed.skipped.length })) + "</p>" +
        (parsed.skipped.length ? '<ul style="font-size:.76rem;margin:6px 0 0 18px">' +
          parsed.skipped.slice(0, 8).map(function (x) { return "<li>" + esc(x.line + ": " + x.why) + "</li>"; }).join("") +
          "</ul>" : "");
      return;
    }

    var made = St.toRecords(parsed.rows, {
      from: $("statement-from").value || "bank",
      tags: N.cleanTags($("statement-tags").value),
      force: $("statement-read").value || ""
    }, state.records);
    state.statementRows = made;

    var inflow = made.records.filter(function (r) { return r.tx.to === "bank"; }).length;
    out.innerHTML = '<table><thead><tr><th>' + esc(t("money.date", "Date")) + "</th><th>" +
      esc(t("money.note", "What for")) + "</th><th class='num'>" + esc(t("money.total", "Total")) + "</th></tr></thead><tbody>" +
      parsed.rows.slice(0, 12).map(function (r) {
        return "<tr><td>" + esc(r.date) + "</td><td>" + esc(r.note) + '</td><td class="num">' +
          (r.direction === "in" ? "+" : "−") + money(r.amount) + "</td></tr>";
      }).join("") + "</tbody></table>" +
      (parsed.rows.length > 12 ? '<p class="mut" style="font-size:.75rem">' +
        esc(tf("statement.more", { n: parsed.rows.length - 12 })) + "</p>" : "") +
      '<p style="font-size:.82rem;margin:8px 0 0">' + esc(tf("statement.summary", {
        n: made.records.length, dup: made.duplicates.length, skipped: parsed.skipped.length
      })) + "</p>" +
      '<p class="mut" style="font-size:.76rem">' + esc(tf("statement.readAs", { how: parsed.readAs })) + "</p>";

    $("statement-status").textContent = "";
    $("statement-import").hidden = made.records.length === 0;
  }

  function commitStatement() {
    var made = state.statementRows;
    if (!made || !made.records.length) return;
    var now = new Date().toISOString();
    var records = made.records.map(function (r, i) {
      var rec = N.newRecord(r, { id: "imp-" + now.replace(/\D/g, "") + "-" + i });
      rec.tx = r.tx;
      return rec;
    });
    Promise.all(records.map(put)).then(function () {
      say(tf("statement.imported", { n: records.length, dup: made.duplicates.length }), "good");
      offerUndo("statement", function () {
        return Promise.all(records.map(function (r) { return put(N.remove(r)); }));
      });
      $("statement-panel").hidden = true;
      $("statement-open").hidden = false;
      state.statementRows = null;
      render();
    });
  }

  /* ---------- reading a document ----------
     The vault's other door. A statement reader understood one shape of file; this
     reads the text-shaped ones — markdown, plain text, a saved page, a CSV, a JSON
     export — and makes one record out of it. Same rule as the statement: show what
     was understood, write only on a second press, and refuse a format by name
     rather than writing half a page into the vault. */
  function openDocument() {
    $("doc-panel").hidden = false;
    $("doc-open").hidden = true;
    $("doc-out").innerHTML = "";
    $("doc-import").hidden = true;
    $("doc-status").textContent = "";
    $("doc-text").focus();
  }

  function previewDocument() {
    if (!Ig) { say(t("toast.exportFailed", ""), "bad"); return; }
    var name = $("doc-name").value || "pasted.txt";
    var read = Ig.read(name, $("doc-text").value);
    state.document = null;
    $("doc-import").hidden = true;
    var out = $("doc-out");
    if (!read.ok) {
      $("doc-status").textContent = read.why;
      out.innerHTML = "";
      return;
    }
    var rec = N.newRecord({
      title: read.title,
      body: read.markdown,
      folder: $("doc-folder").value || "inbox",
      tags: N.cleanTags($("doc-tags").value)
    });
    state.document = rec;
    $("doc-status").textContent = "";
    out.innerHTML = '<p class="mut" style="font-size:.78rem">' +
      esc(tf("doc.read", { name: name, format: read.format, n: read.markdown.length })) + "</p>" +
      '<div class="note" style="max-height:220px;overflow:auto;font-size:.82rem">' +
      esc(read.markdown.slice(0, 1600)) + (read.markdown.length > 1600 ? "\n…" : "") + "</div>";
    $("doc-import").hidden = false;
  }

  function commitDocument() {
    var rec = state.document;
    if (!rec) return;
    put(rec).then(function () {
      say(tf("doc.imported", { n: 1 }), "good");
      offerUndo("document", function () { return put(N.remove(rec)); });
      $("doc-panel").hidden = true;
      $("doc-open").hidden = false;
      state.document = null;
      render();
    });
  }

  function pickDocument(input) {
    var f = (input.files || [])[0];
    if (!f) return;
    $("doc-name").value = f.name;
    var reader = new FileReader();
    reader.onload = function () {
      $("doc-text").value = String(reader.result || "");
      previewDocument();
    };
    reader.onerror = function () { $("doc-status").textContent = t("doc.unreadable", "That file could not be read."); };
    reader.readAsText(f);
    /* The input is cleared only once the bytes are read — a File handle is
       invalidated when the input is cleared, which is how an attachment once
       silently never landed. */
    setTimeout(function () { input.value = ""; }, 0);
  }

  /* ---------- the model (optional) ----------
     Off unless someone turns it on, and the draft button does not exist until
     they do. Every provider states what leaves the device, in the sheet, before
     it is chosen. */
  function lmConfig() {
    return Loom.storage.get("lm", { provider: "none", endpoint: "", model: "", key: "" }) ||
      { provider: "none", endpoint: "", model: "", key: "" };
  }

  /* A wrapped key is opened when it is needed and kept in memory for the session,
     never written back. Closing the tab forgets it, which is the point. */
  var unlockedKey = null;

  function currentKey() {
    var c = lmConfig();
    /* Ollama on localhost needs no key at all, so asking for one would break the
       provider that keeps the promise */
    if (Lm && Lm.PROVIDERS && Lm.PROVIDERS[c.provider] && !Lm.PROVIDERS[c.provider].key) {
      return Promise.resolve("");
    }
    if (c.key) return Promise.resolve(c.key);
    if (Kw && Kw.looksWrapped(c.keyCipher)) {
      if (unlockedKey) return Promise.resolve(unlockedKey);
      var answer = prompt(t("lm.passphrase", "Passphrase for the stored key:"), "");
      if (!answer) return Promise.reject(new Error("no passphrase"));
      return Kw.unwrap(c.keyCipher, answer, window.CryptoKit).then(function (plain) {
        unlockedKey = plain;
        return plain;
      });
    }
    return Promise.reject(new Error("no key"));
  }

  function lmEnabled() {
    var c = lmConfig();
    return !!(Lm && (c.provider === "local" || c.provider === "byok"));
  }

  function drawLmButton() {
    var b = $("e-draft-btn");
    if (!b) return;
    b.hidden = !lmEnabled();
    b.textContent = t("lm.draft", "Draft from text");
  }

  function openModel(opener) {
    if (!Lm) return;
    state.sheetOpener = opener || document.activeElement;
    var c = lmConfig();
    $("lm-title").textContent = t("lm.title", "Model");
    $("lm-close").textContent = t("lm.close", "Close");
    $("lm-note").textContent = t("lm.note", "");
    $("lm-provider-label").textContent = t("lm.provider", "Provider");
    $("lm-endpoint-label").textContent = t("lm.endpoint", "Endpoint");
    $("lm-model-label").textContent = t("lm.model", "Model name");
    $("lm-key-label").textContent = t("lm.key", "Key");
    $("lm-key-note").textContent = t("lm.keyNote", "");
    $("lm-save").textContent = t("lm.save", "Save");
    $("lm-try").textContent = t("lm.try", "Try the demo model");
    $("lm-demo-note").textContent = t("lm.demoNote", "");

    $("lm-provider").innerHTML = Object.keys(Lm.PROVIDERS).map(function (id) {
      var p = Lm.PROVIDERS[id];
      return '<option value="' + esc(id) + '"' + (id === c.provider ? " selected" : "") + ">" +
        esc(p.label) + "</option>";
    }).join("");
    $("lm-endpoint").value = c.endpoint || "";
    $("lm-model").value = c.model || "";
    $("lm-key").value = c.key || "";
    drawLmProviderNote();
    $("model-sheet").hidden = false;
    $("lm-close").focus();
    state.sheetTrap = (Loom && Loom.a11y && Loom.a11y.trapFocus) ? Loom.a11y.trapFocus($("model-sheet")) : null;
  }

  function drawLmProviderNote() {
    var id = $("lm-provider").value;
    var p = Lm.PROVIDERS[id] || Lm.PROVIDERS.none;
    $("lm-provider-note").textContent = p.note || "";
    $("lm-fields").hidden = !(id === "local" || id === "byok");
    $("lm-key-row").hidden = !p.key;
    $("lm-demo").hidden = id !== "lm-kit";
    $("lm-endpoint").placeholder = p.defaultEndpoint || "";
    $("lm-model").placeholder = p.defaultModel || "";
    $("lm-demo-out").textContent = "";   /* clearing, not a sentence */
  }

  function saveLm() {
    var c = {
      provider: $("lm-provider").value,
      endpoint: $("lm-endpoint").value.trim(),
      model: $("lm-model").value.trim(),
      key: $("lm-key").value.trim()
    };

    /* A key typed in is stored wrapped when the person gives a passphrase, and in
       the clear when they do not — the sheet already says which. Nothing is silently
       encrypted with a passphrase they will not remember. */
    var phrase = ($("lm-passphrase") && $("lm-passphrase").value) || "";
    if (c.key && phrase && Kw) {
      Kw.wrap(c.key, phrase, window.CryptoKit).then(function (env) {
        var stored = Object.assign({}, c, { key: "", keyCipher: env });
        Loom.storage.set("lm", stored);
        unlockedKey = c.key;
        $("lm-passphrase").value = "";
        closeSheet("model-sheet");
        drawLmButton();
        say(t("lm.wrapped", "Key wrapped with your passphrase."), "good");
      }).catch(function (e) {
        say(tf("lm.wrapFailed", { error: e.message }), "bad");
      });
      return;
    }
    Loom.storage.set("lm", c);
    closeSheet("model-sheet");
    drawLmButton();
    say(c.provider === "none" ? t("lm.off", "The model is off.")
        : t("lm.saved", "Model saved."), "good");
  }

  function tryLmKit() {
    if (!Lm) return;
    var out = $("lm-demo-out");
    out.textContent = t("lm.working", "Asking the model\u2026");
    Lm.runLmKit("Job postings from 185 sources", { base: "../kits/lm-kit/", tokens: 60 })
      .then(function (r) {
        out.textContent = (r.raw || "") + "\n\n" + tf("lm.demoRan", { ms: r.ms });
      })
      .catch(function (e) {
        out.textContent = tf("lm.failed", { error: e.message });
      });
  }

  function draftFromText() {
    if (!lmEnabled()) { say(t("lm.off", "The model is off."), ""); return; }
    var body = $("e-body").value;
    if (!body.trim()) { say(t("editor.noLinks", ""), "bad"); return; }
    var c = lmConfig();
    say(t("lm.working", "Asking the model\u2026"), "");
    currentKey().then(function (key) {
      return Lm.draft(c.provider, Object.assign({}, c, { key: key }), body,
        { folders: N.FOLDERS, cleanTags: N.cleanTags });
    }).catch(function (e) {
      return { ok: false, error: e.message };
    }).then(function (r) {
      if (!r.ok) { say(tf("lm.failed", { error: r.error }), "bad"); return; }
      if (!$("e-title").value.trim()) $("e-title").value = r.draft.title;
      var existing = N.cleanTags($("e-tags").value);
      var merged = N.cleanTags(existing.concat(r.draft.tags));
      $("e-tags").value = merged.join(", ");
      if (r.draft.folder && r.draft.folder !== $("e-folder").value) $("e-folder").value = r.draft.folder;
      state.draftTouched = true;
      drawEditorState();
      scheduleDraft();
      say(t("lm.drafted", "Drafted. Check it before saving."), "good");
    });
  }

  /* ---------- export ----------
     Three formats, and the note says which one is the backup. A vault you cannot
     get out of is a vault you are locked into; a vault whose only export is a
     format it alone reads is the same thing with better manners. */
  function openExport(opener) {
    state.sheetOpener = opener || document.activeElement;
    $("export-title").textContent = t("export.title", "Export");
    $("export-close").textContent = t("export.close", "Close");
    $("export-note").textContent = t("export.note", "");
    $("export-json").textContent = t("export.json", "JSON");
    $("export-md").textContent = t("export.markdown", "Markdown bundle");
    $("export-csv").textContent = t("export.csv", "CSV");
    $("export-sheet").hidden = false;
    $("export-close").focus();
    state.sheetTrap = (Loom && Loom.a11y && Loom.a11y.trapFocus) ? Loom.a11y.trapFocus($("export-sheet")) : null;
  }

  function closeSheet(id) {
    var sheet = $(id);
    if (!sheet || sheet.hidden) return false;
    sheet.hidden = true;
    if (state.sheetTrap) { try { state.sheetTrap(); } catch (e) {} state.sheetTrap = null; }
    var back = state.sheetOpener;
    state.sheetOpener = null;
    if (back && back.focus && document.contains(back)) back.focus();
    return true;
  }

  function downloadBlob(name, data, type) {
    try {
      var blob = new Blob([data], { type: type });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    } catch (e) {
      say(tf("toast.exportFailed", { error: e.message }), "bad");
      return false;
    }
  }

  function exportJSON() {
    var name = "nidhi-" + new Date().toISOString().slice(0, 10) + ".json";
    if (downloadBlob(name, N.exportJSON(state.records), "application/json")) say(tf("toast.exported", { name: name }), "good");
    closeSheet("export-sheet");
  }

  function exportMarkdown() {
    if (!Xp) { say(tf("toast.exportFailed", { error: "" }), "bad"); return; }
    var all = N.alive(state.records).concat(N.deleted(state.records));
    var files = Xp.markdownBundle(all);
    var name = "nidhi-" + new Date().toISOString().slice(0, 10) + ".zip";

    /* attachments ride along, beside their record, so the bundle is a real copy
       of the vault and not a copy of its text */
    var wanted = [];
    all.forEach(function (rec) {
      (rec.files || []).forEach(function (f) { wanted.push({ rec: rec, file: f }); });
    });

    Promise.all(wanted.map(function (w) {
      return getFile(w.file.id).then(function (buf) {
        return buf ? { path: Xp.attachmentPath(w.rec, w.file), bytes: new Uint8Array(buf) } : null;
      }).catch(function () { return null; });
    })).then(function (extra) {
      var got = extra.filter(Boolean);
      var bytes = Xp.zip(files.concat(got));
      if (downloadBlob(name, bytes, "application/zip")) {
        say(tf("toast.exportedZip", { name: name, n: files.length + got.length }), "good");
      }
      closeSheet("export-sheet");
    });
  }

  function exportCSV() {
    if (!Xp) { say(t("toast.exportFailed", "Export failed"), "bad"); return; }
    var name = "nidhi-" + new Date().toISOString().slice(0, 10) + ".csv";
    var text = Xp.csv(N.alive(state.records).concat(N.deleted(state.records)));
    /* a BOM so Excel reads it as UTF-8 rather than mangling the Devanagari */
    if (downloadBlob(name, "\ufeff" + text, "text/csv;charset=utf-8")) say(tf("toast.exported", { name: name }), "good");
    closeSheet("export-sheet");
  }

  /* ---------- import: look before writing ---------- */


  /* Read the file, work out what it would do, and stop. Nothing is written until
     the counts have been seen and confirmed. */
  function doImport(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var read;
      try { read = N.parseExport(String(fr.result)); }
      catch (e) { say(tf("toast.importUnreadable", { error: e.message }), "bad"); return; }
      if (!read.ok) { say(tf("toast.importRefused", { error: read.error }), "bad"); return; }

      var res = N.reconcile(read.records, state.records);
      var total = res.fresh.length + res.identical.length + res.conflicts.length + res.invalid.length;
      if (!total) { say(t("import.nothing", "Nothing to import."), ""); return; }

      state.pendingImport = { res: res, opener: document.activeElement };
      $("import-title").textContent = t("import.title", "Import");
      $("import-note").textContent = t("import.note", "");
      $("import-counts").textContent = tf("import.counts", {
        fresh: res.fresh.length, identical: res.identical.length,
        conflicts: res.conflicts.length, invalid: res.invalid.length
      });
      $("import-confirm").textContent = t("import.confirm", "Write them");
      $("import-cancel").textContent = t("import.cancel", "Cancel");
      $("import-cancel-x").textContent = t("import.cancel", "Cancel");
      $("import-sheet").hidden = false;
      $("import-confirm").focus();
      state.sheetOpener = state.pendingImport.opener;
      state.sheetTrap = (Loom && Loom.a11y && Loom.a11y.trapFocus) ? Loom.a11y.trapFocus($("import-sheet")) : null;
    };
    fr.onerror = function () { say(t("toast.importNoFile", "Could not open that file."), "bad"); };
    fr.readAsText(file);
  }

  function cancelImport() {
    state.pendingImport = null;
    closeSheet("import-sheet");
    say(t("toast.importCancelled", "Import cancelled."), "");
  }

  function confirmImport() {
    var pending = state.pendingImport;
    state.pendingImport = null;
    if (!pending) { closeSheet("import-sheet"); return; }
    var res = pending.res;
    state.conflicts = res.conflicts.slice();
    savePendingConflicts();
    closeSheet("import-sheet");

    Promise.all(res.fresh.map(put)).then(function () {
      render();
      if (res.conflicts.length) {
        drawConflicts();
        say(tf("toast.importConflicts", { added: res.fresh.length, n: res.conflicts.length }), "");
      } else {
        say(res.invalid.length
          ? tf("toast.importedInvalid", { added: res.fresh.length, identical: res.identical.length, invalid: res.invalid.length })
          : tf("toast.imported", { added: res.fresh.length, identical: res.identical.length }), "good");
      }
    });
  }

  /* The unresolved conflicts are kept, not held in memory: navigating away or
     reloading used to lose them, which meant an import could leave two copies of
     a record and no way to notice. Only the incoming copies are stored — on boot
     they are reconciled against whatever the vault holds then, so a conflict that
     was resolved on another device simply does not come back. */
  function savePendingConflicts() {
    try {
      if (!state.conflicts.length) { Loom.storage.remove("pending-conflicts"); return; }
      Loom.storage.set("pending-conflicts", state.conflicts.map(function (c) { return c.remote; }));
    } catch (e) { /* a full store must not break the import */ }
  }

  function loadPendingConflicts() {
    var remote = Loom.storage.get("pending-conflicts", null);
    if (!Array.isArray(remote) || !remote.length) return;
    var res = N.reconcile(remote, state.records);
    state.conflicts = res.conflicts.slice();
    if (!state.conflicts.length) { Loom.storage.remove("pending-conflicts"); return; }
    drawConflicts();
    say(tf("toast.conflictsWaiting", { n: state.conflicts.length }), "");
  }

  /* ---------- conflict review ---------- */
  function drawConflicts() {
    var host = $("review");
    var list = state.conflicts;
    if (!list.length) { host.hidden = true; $("review-body").innerHTML = ""; return; }
    host.hidden = false;
    $("review-title").textContent = t("conflict.title", "Conflicts") + " \u00b7 " + tf("conflict.count", { n: list.length });
    $("review-note").textContent = t("conflict.note", "");
    $("review-body").innerHTML = list.map(function (c, i) {
      var fields = c.fields.map(function (f) {
        return f === "deleted" ? "deleted" : f;
      }).join(", ");
      return '<div class="conflict" data-i="' + i + '">' +
        "<h3>" + esc(c.local.title || c.remote.title || t("list.untitled", "Untitled")) + "</h3>" +
        '<div class="fields">' + esc(tf("conflict.differs", { fields: fields })) + " \u00b7 " +
        esc(tf("conflict.yours", { time: dateLabel(c.local.updated, { full: true }) })) + " \u00b7 " +
        esc(tf("conflict.theirs", { time: dateLabel(c.remote.updated, { full: true }) })) + "</div>" +
        '<div class="actions">' +
        '<button data-act="merge" class="primary">' + esc(t("action.merge", "Merge")) + "</button>" +
        '<button data-act="mine">' + esc(t("action.keepMine", "Keep mine")) + "</button>" +
        '<button data-act="theirs">' + esc(t("action.takeTheirs", "Take theirs")) + "</button>" +
        "</div></div>";
    }).join("");
  }

  function resolveConflict(index, how) {
    var c = state.conflicts[index];
    if (!c) return;
    var next;
    if (how === "merge") next = c.merged;
    else if (how === "theirs") next = c.remote;
    else next = c.local;
    state.conflicts.splice(index, 1);
    savePendingConflicts();
    put(next).then(function () {
      drawConflicts();
      render();
      say(how === "mine" ? t("toast.keptMine", "Kept your copy.")
          : how === "theirs" ? t("toast.tookTheirs", "Took theirs.")
          : t("toast.merged", "Merged."), "good");
    });
  }

  /* ---------- events ---------- */
  function wire() {
    $("q").addEventListener("input", function (e) { state.query = e.target.value; state.shown = PAGE; renderList(); });
    $("new").addEventListener("click", function () { switchView("records"); openEditor(null); });
    $("select-btn").addEventListener("click", function () {
      state.selecting = !state.selecting;
      state.picked = {};
      render();
    });
    $("bulk-cancel").addEventListener("click", endSelecting);
    $("bulk-delete").addEventListener("click", bulkDelete);
    $("bulk-tag-add").addEventListener("click", bulkTag);
    $("bulk-folder").addEventListener("change", function () { bulkMove($("bulk-folder").value); });
    $("tags").addEventListener("click", function (e) {
      var ren = e.target.closest("[data-rename]");
      if (ren) { renameTag(ren.getAttribute("data-rename")); return; }
      var b = e.target.closest("[data-tag]");
      if (!b) return;
      var tag = b.getAttribute("data-tag");
      state.tag = state.tag === tag ? null : tag;
      state.shown = PAGE;
      render();
    });
    $("toast-undo").addEventListener("click", runUndo);
    $("health-view").addEventListener("click", function (e) {
      if (e.target.id !== "health-more") return;
      state.healthShown = (state.healthShown || 40) + 40;
      renderHealth();
    });
    $("views").addEventListener("click", function (e) {
      var b = e.target.closest("[data-view]");
      if (b) switchView(b.getAttribute("data-view"));
    });
    $("review-card").addEventListener("click", function (e) {
      if (e.target.id === "r-show") { state.reviewOpen = true; renderReview(); return; }
      var g = e.target.closest("[data-grade]");
      if (g) gradeCurrent(Number(g.getAttribute("data-grade")));
    });
    $("tx-form").addEventListener("submit", postTransaction);
    $("money-body").addEventListener("click", editTx);
    document.addEventListener("click", function (e) {
      if (e.target.closest("#post-due")) { postDue(); return; }
      var stop = e.target.closest("[data-stop-rule]");
      if (stop) stopRule(stop.getAttribute("data-stop-rule"));
    });
    $("money-body").addEventListener("click", function (e) {
      var add = e.target.closest("#budget-add");
      var change = e.target.closest("[data-budget]");
      if (!add && !change) return;
      var tag = change ? change.getAttribute("data-budget") : "";
      var budgets = Loom.storage.get("budgets", {}) || {};
      var answer = prompt(tf("money.budgetPrompt", { tag: tag || "" }), tag ? (budgets[tag] / 100).toString() : "");
      if (answer === null) return;
      var name = tag;
      if (!change) {
        var named = prompt(t("money.budgetTag", "Which tag?"), "");
        if (!named) return;
        name = N.cleanTags(named)[0] || "";
        if (!name) return;
      }
      var rupees = Lg.toPaise(answer);
      if (rupees == null || rupees <= 0) {
        if (answer !== "") { say(t("toast.notAnAmount", "That is not an amount."), "bad"); return; }
        delete budgets[name];
      } else {
        budgets[name] = rupees;
      }
      Loom.storage.set("budgets", budgets);
      renderMoney();
      say(t("money.budgetSaved", "Budget saved."), "good");
    });
    $("sync-form").addEventListener("submit", connectSync);
    $("sync-stop").addEventListener("click", stopSync);
    $("sync-find").addEventListener("click", findHosts);
    $("sync-view").addEventListener("click", function (e) {
      var b = e.target.closest("[data-host]");
      if (!b) return;
      $("sync-url").value = b.getAttribute("data-host");
      say(t("sync.picked", "Address filled in. Add the PIN and connect."), "good");
    });
    ["tx-from", "tx-to"].forEach(function (id) {
      $(id).addEventListener("change", function () { $(id).setAttribute("data-pick", $(id).value); });
    });
    $("folders").addEventListener("click", function (e) {
      var b = e.target.closest("[data-folder]");
      if (!b) return;
      state.folder = b.getAttribute("data-folder");
      state.query = "";
      state.shown = PAGE;
      $("q").value = "";
      render();
    });
    $("list").addEventListener("click", function (e) {
      if (e.target.id === "show-more") { showMore(); return; }
      if (e.target.id === "welcome-create") { createExamples(); return; }
      if (e.target.id === "welcome-skip") { dismissWelcome(); return; }
      var act = e.target.closest("[data-act]");
      if (act) {
        var id = act.getAttribute("data-id");
        if (act.getAttribute("data-act") === "restore") restoreRecord(id);
        else if (act.getAttribute("data-act") === "purge") purgeRecord(id);
        return;
      }
      if (state.folder === "__deleted") return;
      var box = e.target.closest("[data-pick]");
      if (box) { togglePicked(box.getAttribute("data-pick"), box.checked); return; }
      var card = e.target.closest("[data-id]");
      if (card && state.selecting) {
        var id = card.getAttribute("data-id");
        togglePicked(id, !state.picked[id]);
        return;
      }
      if (!card) return;
      var rec = state.records.filter(function (r) { return r.id === card.getAttribute("data-id"); })[0];
      if (rec) openEditor(rec, card);
    });
    $("list").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var card = e.target.closest("[data-id]");
      if (!card) return;
      e.preventDefault();
      card.click();
    });
    $("e-save").addEventListener("click", saveEditor);
    $("e-cancel").addEventListener("click", function () { closeEditor(); render(); });
    $("e-del").addEventListener("click", deleteEditor);
    $("e-seal").addEventListener("click", toggleSeal);
    $("e-suggest-btn").addEventListener("click", runSuggest);
    $("e-preview-btn").addEventListener("click", togglePreview);
    $("e-draft-btn").addEventListener("click", draftFromText);
    $("clinician-btn").addEventListener("click", clinicianSummary);
    $("e-folder").addEventListener("change", function () {
      /* a follow-up only belongs on a health record, so the fields follow the folder */
      if (state.editing) state.editing = Object.assign({}, state.editing, { folder: $("e-folder").value });
      drawFollowUp();
    });
    $("currency").addEventListener("change", function () {
      Loom.storage.set("currency", $("currency").value);
      renderMoney();
    });
    $("ask-btn").addEventListener("click", function (e) { openAsk(e.currentTarget); });
    $("ask-close").addEventListener("click", function () { $("ask-sheet").hidden = true; });
    $("ask-go").addEventListener("click", askVault);
    $("ask-q").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); askVault(); } });
    $("ask-out").addEventListener("click", function (e) {
      var h = e.target.closest("[data-open]");
      if (!h) return;
      var rec = state.records.filter(function (r) { return r.id === h.getAttribute("data-open"); })[0];
      if (rec) { $("ask-sheet").hidden = true; openEditor(rec); }
    });
    $("map-btn").addEventListener("click", function (e) { openMap(e.currentTarget); });
    $("map-close").addEventListener("click", function () { $("map-sheet").hidden = true; });
    $("map-body").addEventListener("click", function (e) {
      var g = e.target.closest("[data-open]");
      if (!g) return;
      var rec = state.records.filter(function (r) { return r.id === g.getAttribute("data-open"); })[0];
      if (!rec) return;
      $("map-sheet").hidden = true;
      openEditor(rec);
    });
    $("doc-open").addEventListener("click", openDocument);
    $("doc-close").addEventListener("click", function () {
      $("doc-panel").hidden = true;
      $("doc-open").hidden = false;
    });
    $("doc-preview").addEventListener("click", previewDocument);
    $("doc-import").addEventListener("click", commitDocument);
    $("doc-file").addEventListener("change", function (e) { pickDocument(e.target); });
    $("statement-open").addEventListener("click", openStatement);
    $("statement-close").addEventListener("click", function () {
      $("statement-panel").hidden = true;
      $("statement-open").hidden = false;
    });
    $("statement-preview").addEventListener("click", previewStatement);
    $("statement-read").addEventListener("change", function () {
      if (state.statement && state.statement.ok) previewStatement();
    });
    $("statement-import").addEventListener("click", commitStatement);
    $("e-attach-btn").addEventListener("click", function () { $("e-file-input").click(); });
    /* The input is cleared only once the bytes are read. Clearing it first
       invalidates the File handles, and `arrayBuffer()` on one of those never
       settles — the attachment then silently never lands. */
    $("e-file-input").addEventListener("change", function (e) {
      var input = e.target;
      var files = Array.prototype.slice.call(input.files || []);
      addFiles(files).then(function () { input.value = ""; });
    });
    $("e-files").addEventListener("click", function (e) {
      var b = e.target.closest("[data-file]");
      if (!b) return;
      if (b.getAttribute("data-file") === "open") openFile(b.getAttribute("data-id"));
      else removeFile(b.getAttribute("data-id"));
    });
    $("model-btn").addEventListener("click", function (e) { openModel(e.currentTarget); });
    $("lm-close").addEventListener("click", function () { closeSheet("model-sheet"); });
    $("lm-provider").addEventListener("change", drawLmProviderNote);
    $("lm-save").addEventListener("click", saveLm);
    $("lm-try").addEventListener("click", tryLmKit);
    $("e-suggest").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-reject-tag")) { suppressTag(b.getAttribute("data-reject-tag")); return; }
      if (b.hasAttribute("data-folder")) {
        recordFeedback("folders", b.getAttribute("data-folder"), true);
        applySuggestionFolder(b.getAttribute("data-folder"));
      }
      if (b.hasAttribute("data-tag")) {
        recordFeedback("tags", b.getAttribute("data-tag"), true);
        applySuggestionTag(b.getAttribute("data-tag"));
      }
    });
    $("review-body").addEventListener("click", function (e) {
      var leech = e.target.closest("[data-leech]");
      if (leech && leech.getAttribute("data-leech") === "suspend") suspendCard(null);
    });

    $("review-history").addEventListener("click", function (e) {
      var b = e.target.closest("[data-suspend]");
      if (b) suspendCard(b.getAttribute("data-suspend"));
    });

    $("review-decks").addEventListener("click", function (e) {
      var deck = e.target.closest("[data-deck]");
      if (!deck) return;
      state.deck = deck.getAttribute("data-deck");
      state.reviewOpen = false;
      Loom.storage.set("review-deck", state.deck);
      renderReview();
    });

    $("review-body").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-act]");
      if (!b) return;
      var wrap = e.target.closest("[data-i]");
      resolveConflict(Number(wrap.getAttribute("data-i")), b.getAttribute("data-act"));
    });
    $("e-body").addEventListener("input", function () {
      state.draftTouched = true;
      drawBacklinks();
      drawEditorState();
      scheduleDraft();
    });
    ["e-title", "e-tags", "e-folder"].forEach(function (id) {
      $(id).addEventListener("input", function () { state.draftTouched = true; scheduleDraft(); });
      $(id).addEventListener("change", function () { state.draftTouched = true; scheduleDraft(); });
    });
    $("theme").addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      Loom.storage.set("theme", next);
      applyTheme(next);
    });
    $("lang").addEventListener("change", function (e) {
      Loom.i18n.setLang(e.target.value);
      state.lang = e.target.value;
      paintChrome();
      render();
      say(t("toast.offline", "Ready."), "good");
    });
    $("export").addEventListener("click", function (e) { openExport(e.currentTarget); });
    $("export-close").addEventListener("click", function () { closeSheet("export-sheet"); });
    $("export-json").addEventListener("click", exportJSON);
    $("export-md").addEventListener("click", exportMarkdown);
    $("export-csv").addEventListener("click", exportCSV);
    $("export-sheet").addEventListener("click", function (e) { if (e.target.id === "export-sheet") closeSheet("export-sheet"); });
    $("import-confirm").addEventListener("click", confirmImport);
    $("import-cancel").addEventListener("click", cancelImport);
    $("import-cancel-x").addEventListener("click", cancelImport);
    $("import-sheet").addEventListener("click", function (e) { if (e.target.id === "import-sheet") cancelImport(); });
    $("import").addEventListener("change", function (e) {
      if (e.target.files && e.target.files[0]) doImport(e.target.files[0]);
      e.target.value = "";
    });
    $("help-btn").addEventListener("click", function (e) { openHelp(e.currentTarget); });
    $("help-close").addEventListener("click", closeHelp);
    $("help").addEventListener("click", function (e) { if (e.target.id === "help") closeHelp(); });

    document.addEventListener("keydown", function (e) {
      var mod = e.ctrlKey || e.metaKey;
      /* Escape closes the topmost thing first: the help, then the editor. */
      if (e.key === "Escape") {
        if (closeSheet("ask-sheet")) { e.preventDefault(); return; }
        if (closeSheet("map-sheet")) { e.preventDefault(); return; }
        if (closeSheet("model-sheet")) { e.preventDefault(); return; }
        if (closeSheet("export-sheet")) { e.preventDefault(); return; }
        if (!$("import-sheet").hidden) { cancelImport(); e.preventDefault(); return; }
        if (closeHelp()) { e.preventDefault(); return; }
        if (state.editing) { e.preventDefault(); closeEditor(); render(); }
        return;
      }
      if (!mod && !inField() && e.key === "?") { e.preventDefault(); openHelp($("help-btn")); return; }
      if (!mod && !inField() && !state.editing && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        switchView(VIEWS[Number(e.key) - 1]);
        return;
      }
      if (!mod && !inField() && !state.editing && e.key.toLowerCase() === "n") {
        e.preventDefault();
        switchView("records");
        openEditor(null);
        return;
      }
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); $("q").focus(); $("q").select(); }
      else if (mod && e.key.toLowerCase() === "s" && state.editing) { e.preventDefault(); saveEditor(); }
      else if (e.key === "/" && !inField() && !state.editing) { e.preventDefault(); $("q").focus(); }
    });
  }

  /* The service worker makes the app installable and lets it open offline. It
     only exists over http(s): on a file:// page there is nothing to register,
     and the single file needs no worker at all. */
  function registerWorker() {
    if (!("serviceWorker" in navigator)) return;
    /* the single-file build has its manifest stripped, and has no shell to
       cache — that link is the honest signal for "this is the multi-file app" */
    if (!document.querySelector('link[rel="manifest"]')) return;
    if (location.protocol !== "http:" && location.protocol !== "https:") return;
    try {
      navigator.serviceWorker.register("../sw.js", { scope: "../" }).catch(function () {
        /* a failed registration is not worth a toast: everything still works */
      });
    } catch (e) {}
  }

  /* ---------- boot ---------- */
  function boot() {
    try {
      Loom.storage.namespace("nidhi");
      initLang();
      applyTheme(Loom.storage.get("theme", "system"));
      $("lang").value = state.lang;
      paintChrome();
      state.deck = Loom.storage.get("review-deck", "all") || "all";
      $("currency").value = Loom.storage.get("currency", "\u20b9");
      $("sync-url").value = Loom.storage.get("sync-url", "");
      $("sync-room").value = Loom.storage.get("sync-room", "nidhi");
      $("sync-pin").value = Loom.storage.get("sync-pin", "");
      $("q").placeholder = t("nidhi_search_hint", "Search titles, text and tags");
      $("new").textContent = t("nidhi_new", "New record");
      wire();
      registerWorker();
      checkQuota();
      sweepFiles();
      loadAll().then(function () {
        state.syncLog = Loom.storage.get("sync-log", []) || [];
        loadPendingConflicts();
        switchView("records");
        if (!CK || !CK.available()) {
          say(t("toast.sealNoCrypto", "Sealing is unavailable here."), "");
        }
      });
    } catch (e) {
      document.body.insertAdjacentHTML("afterbegin",
        '<div class="fatal">' + esc(tf("toast.startFailed", { error: e.message })) + "</div>");
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.__nidhi = { state: state, build: BUILD, built: BUILT, put: put, putFile: putFile, getFile: getFile };
})();
