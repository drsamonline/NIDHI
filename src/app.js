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

  var BUILD = "0.5.0";
  var BUILT = "2026-11-28T08:05:00Z";
  var DB = "nidhi-db", STORE = "records";
  var STAMP = "build v" + BUILD + " \u00b7 " + BUILT;

  var N = window.Nidhi, Loom = window.Loom, Search = window.Search, CK = window.CryptoKit, Sg = window.NidhiSuggest;
  var Cards = window.NidhiCards, TL = window.NidhiTimeline, Lg = window.NidhiLedger, Sy = window.NidhiSync;

  /* web-kit's theme module writes its own token names over design.css's warm
     palette, so persistence only: data-theme is what design.css reads. */
  function applyTheme(mode) {
    var dark = mode === "dark" || (mode === "system" && window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  }

  var state = { records: [], query: "", folder: "all", editing: null, index: null, lang: "en", conflicts: [], view: "records", reviewOpen: false, sync: null, applyingRemote: false,
    syncLog: [], indexDirty: false, indexTimer: null, cacheTimer: null, backlinks: {}, draft: null };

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
    el.textContent = msg;
    el.className = "toast show " + (kind || "");
    clearTimeout(say._t);
    say._t = setTimeout(function () { el.className = "toast"; }, 4200);
  }

  /* ---------- i18n ---------- */
  function initLang() {
    if (!Loom || !Loom.i18n) return;
    Loom.i18n.extend("en", { nidhi_records: "records", nidhi_new: "New record", nidhi_empty: "Nothing here yet.",
      nidhi_empty_hint: "Press New record to write the first one.", nidhi_saved: "Saved.",
      nidhi_deleted: "Deleted.", nidhi_search_hint: "Search titles, text and tags",
      nidhi_offline: "Ready. Everything stays on this device." });
    Loom.i18n.extend("hi", { nidhi_records: "रिकॉर्ड", nidhi_new: "नया रिकॉर्ड", nidhi_empty: "अभी कुछ नहीं है।",
      nidhi_empty_hint: "पहला रिकॉर्ड लिखने के लिए नया रिकॉर्ड दबाएँ।", nidhi_saved: "सहेजा गया।",
      nidhi_deleted: "हटाया गया।", nidhi_search_hint: "शीर्षक, पाठ और टैग खोजें",
      nidhi_offline: "तैयार। सब कुछ इसी डिवाइस पर रहता है।" });
    Loom.i18n.extend("gu", { nidhi_records: "રેકોર્ડ", nidhi_new: "નવો રેકોર્ડ", nidhi_empty: "હજી કંઈ નથી.",
      nidhi_empty_hint: "પહેલો રેકોર્ડ લખવા નવો રેકોર્ડ દબાવો.", nidhi_saved: "સાચવ્યું.",
      nidhi_deleted: "કાઢી નાખ્યું.", nidhi_search_hint: "શીર્ષક, લખાણ અને ટૅગ શોધો",
      nidhi_offline: "તૈયાર. બધું આ જ ઉપકરણ પર રહે છે." });
    state.lang = Loom.storage.get("lang", "en");
    Loom.i18n.setLang(state.lang);
  }
  function t(k, f) { return (Loom && Loom.i18n) ? Loom.i18n.t(k, f) : (f || k); }

  /* ---------- persistence ---------- */
  function loadAll() {
    return Loom.storage.all(DB, STORE).then(function (rows) {
      state.records = (rows || []).filter(function (r) { return r && r.id; });
      rebuildIndex();
    }).catch(function (e) {
      state.records = Loom.storage.get("records-cache", []) || [];
      rebuildIndex();
      say("Could not open the local database; running from the last saved copy. " + e.message, "bad");
    });
  }

  function put(rec) {
    var at = -1;
    for (var i = 0; i < state.records.length; i++) if (state.records[i].id === rec.id) { at = i; break; }
    if (at === -1) state.records.push(rec); else state.records[at] = rec;
    scheduleIndex();
    scheduleCache();
    if (state.sync && state.sync.ok && state.sync.status === "connected" && !state.applyingRemote) {
      state.sync.send([rec]);
    }
    return Loom.storage.put(DB, STORE, rec.id, rec).catch(function (e) {
      say("Saved on this device only \u2014 the database refused the write: " + e.message, "bad");
    });
  }

  /* The index is O(vault) to build and the backlink map is O(vault) to compute,
     so neither may run on every save or every keystroke. Both are coalesced
     behind one timer: twenty edits in a second cost one rebuild, not twenty. */
  function scheduleIndex() {
    state.indexDirty = true;
    if (state.indexTimer) return;
    state.indexTimer = setTimeout(function () {
      state.indexTimer = null;
      if (state.indexDirty) rebuildIndex();
    }, 120);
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

  /* The last-200 cache is a fallback for a browser that refuses IndexedDB. It
     is written once a second at most, not on every keystroke-save. */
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
    if (!state.query.trim()) {
      return live.slice().sort(function (a, b) { return String(b.updated).localeCompare(String(a.updated)); });
    }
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

  function snippet(rec) {
    if (rec.sealed) return "\u25a0 sealed \u2014 passphrase required";
    var body = String(rec.body || "").replace(/[#>*_`]/g, " ").replace(/\s+/g, " ").trim();
    return body.slice(0, 160) || "no text yet";
  }

  function renderNav() {
    var s = N.stats(state.records);
    var total = s.count;
    var html = '<button class="chip' + (state.folder === "all" ? " on" : "") + '" data-folder="all">all <b>' + total + "</b></button>";
    N.FOLDERS.forEach(function (f) {
      html += '<button class="chip' + (state.folder === f ? " on" : "") + '" data-folder="' + f + '">' + f +
        " <b>" + (s.byFolder[f] || 0) + "</b></button>";
    });
    var gone = N.deleted(state.records).length;
    if (gone) {
      html += '<button class="chip gone' + (state.folder === "__deleted" ? " on" : "") + '" data-folder="__deleted">' +
        "recently deleted <b>" + gone + "</b></button>";
    }
    $("folders").innerHTML = html;
  }

  function renderList() {
    var rows = visible();
    var host = $("list");
    if (!rows.length) {
      host.innerHTML = '<div class="empty"><h2>' + esc(t("nidhi_empty", "Nothing here yet.")) + "</h2><p>" +
        esc(state.query ? "No record matches \u201c" + state.query + "\u201d." : t("nidhi_empty_hint", "Press New record to write the first one.")) + "</p></div>";
      return;
    }
    if (state.folder === "__deleted") {
      host.innerHTML = rows.length ? rows.map(function (r) {
        return '<article class="card tomb">' +
          "<h3>" + esc(r.title || "Untitled") + (r.purged ? ' <span class="tag">purged</span>' : "") + "</h3>" +
          "<p>" + esc(r.purged ? "text was purged — only the marker is left" : snippet(r)) + "</p>" +
          '<div class="meta"><span class="when">deleted ' + esc(String(r.deletedAt || "").slice(0, 10)) + "</span></div>" +
          '<div class="actions">' +
          '<button data-act="restore" data-id="' + esc(r.id) + '">Restore</button>' +
          (r.purged ? "" : '<button data-act="purge" data-id="' + esc(r.id) + '" class="danger">Purge</button>') +
          "</div></article>";
      }).join("") : '<div class="empty"><h2>Nothing deleted.</h2><p>Records you delete wait here until you purge them.</p></div>';
      return;
    }
    host.innerHTML = rows.map(function (r) {
      return '<article class="card" data-id="' + esc(r.id) + '" tabindex="0" role="button">' +
        '<h3>' + esc(r.title || "Untitled") + (r.sealed ? ' <span class="tag seal">sealed</span>' : "") + "</h3>" +
        "<p>" + esc(snippet(r)) + "</p>" +
        '<div class="meta"><span class="tag">' + esc(r.folder) + "</span>" +
        (r.tags || []).slice(0, 4).map(function (g) { return '<span class="tag">#' + esc(g) + "</span>"; }).join("") +
        '<span class="when">' + esc(String(r.updated).slice(0, 10)) + "</span></div></article>";
    }).join("");
  }

  function renderFooter() {
    var s = N.stats(state.records);
    $("foot").innerHTML = "<span>" + s.count + " " + esc(t("nidhi_records", "records")) +
      " \u00b7 " + s.tagged + " tagged \u00b7 " + s.orphan + " with no working links" +
      (s.sealed ? " \u00b7 " + s.sealed + " sealed" : "") + '</span><span class="stamp">' + esc(STAMP) + "</span>";
  }

  var VIEWS = ["records", "review", "health", "money", "sync"];

  function switchView(v) {
    if (VIEWS.indexOf(v) === -1) v = "records";
    state.view = v;
    state.reviewOpen = false;
    [].forEach.call($("views").children, function (b) {
      b.classList.toggle("on", b.getAttribute("data-view") === v);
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
    renderList();
    if (state.view === "review") renderReview();
    else if (state.view === "health") renderHealth();
    else if (state.view === "money") renderMoney();
    else if (state.view === "sync") renderSync();
    renderFooter();
  }

  /* ---------- review (srs-kit) ---------- */
  function renderReview() {
    var host = $("review-card");
    if (!Cards) { host.innerHTML = '<div class="done">The scheduler did not load.</div>'; return; }
    var st = Cards.stats(state.records);
    $("review-stats").innerHTML = "<span><b>" + st.due + "</b> due now</span><span><b>" + st.learned +
      "</b> seen</span><span><b>" + st.unseen + "</b> unseen</span><span><b>" + st.total + "</b> card" + (st.total === 1 ? "" : "s") + "</span>";
    var list = Cards.due(state.records);
    if (!list.length) {
      host.innerHTML = '<div class="done"><h2>' + (st.total ? "Nothing due." : "No cards yet.") + "</h2><p>" +
        (st.total ? "Come back later, or add a record to the learning folder."
                  : "A record in the learning folder becomes a card: its title is the front, its text is the back.") + "</p></div>";
      return;
    }
    var rec = list[0];
    if (!state.reviewOpen) {
      host.innerHTML = '<div class="front">' + esc(rec.title || "(untitled)") + "</div>" +
        '<div class="actions"><button id="r-show" class="primary">Show answer</button></div>';
      return;
    }
    var c = Cards.cardFor(rec);
    host.innerHTML = '<div class="front">' + esc(rec.title || "(untitled)") + "</div>" +
      '<div class="back">' + esc(rec.body || "(no text)") + "</div>" +
      '<div class="statline" style="margin-top:12px"><span>seen <b>' + c.reps + "</b> times</span><span>lapses <b>" + c.lapses +
      "</b></span><span>ease <b>" + c.ease + "</b></span></div>" +
      '<div class="actions">' + Cards.GRADES.map(function (g) {
        return '<button class="grade-' + g.key + '" data-grade="' + g.quality + '" title="' + esc(g.hint) + '">' + esc(g.label) + "</button>";
      }).join("") + "</div>";
  }

  function gradeCurrent(quality) {
    var list = Cards.due(state.records);
    if (!list.length) return;
    var rec = Cards.grade(list[0], quality);
    state.reviewOpen = false;
    put(rec).then(function () { render(); });
  }

  /* ---------- health (case-kit) ---------- */
  function renderHealth() {
    if (!TL) { $("health-timeline").innerHTML = '<p class="mut">The timeline module did not load.</p>'; return; }
    var sum = TL.summary(state.records);
    if (!sum.available || !sum.count) {
      $("health-stats").innerHTML = "";
      $("health-spark").innerHTML = "";
      $("health-timeline").innerHTML = '<div class="empty"><h2>No health records yet.</h2><p>Anything in the health folder appears here, oldest first. Add a severity from 1 to 5 to see the trend.</p></div>';
      return;
    }
    $("health-stats").innerHTML = "<span><b>" + sum.count + "</b> entries</span><span>worst <b>" + sum.maxSeverity +
      "</b>/5</span><span>average <b>" + sum.avgSeverity + "</b>/5</span>" +
      (sum.lastEvent ? "<span>last <b>" + esc(sum.lastEvent) + "</b></span>" : "");

    var series = TL.severitySeries(state.records);
    $("health-spark").innerHTML = series.length
      ? series.map(function (p) {
          return '<i class="s' + p.severity + '" style="height:' + (p.severity / 5 * 100) + '%" title="' +
            esc(p.date + " · " + p.title + " · severity " + p.severity) + '"></i>';
        }).join("")
      : '<span class="mut" style="font-size:.8rem">No severity recorded yet.</span>';

    var ev = TL.timeline(state.records);
    $("health-timeline").innerHTML = '<div class="tl">' + ev.map(function (e) {
      return '<div class="ev"><div class="when">' + esc(e.when) + "</div>" +
        '<div class="what">' + esc(e.text || "") + (e.severity > 1 ? '<span class="sev">severity ' + e.severity + "</span>" : "") +
        ((e.tags || []).length ? " " + e.tags.map(function (g) { return '<span class="tag">#' + esc(g) + "</span>"; }).join(" ") : "") +
        "</div></div>";
    }).join("") + "</div>";
  }

  /* ---------- money (ledger) ---------- */
  function renderMoney() {
    if (!Lg) { $("money-body").innerHTML = '<p class="mut">The ledger did not load.</p>'; return; }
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
    $("money-stats").innerHTML = "<span>net worth <b>₹" + Lg.rupees(nw) + "</b></span><span><b>" + txCount +
      "</b> transaction" + (txCount === 1 ? "" : "s") + "</span>" + (months.length ? "<span>this month out <b>₹" + Lg.rupees(months[months.length - 1].out) + "</b></span>" : "");

    var html = "";
    if (!txCount) {
      html = '<div class="empty"><h2>No transactions yet.</h2><p>Post one above. Every transaction writes both sides, so the books cannot drift.</p></div>';
    } else {
      html += "<h3>By month</h3><table><thead><tr><th>Month</th><th class='num'>In</th><th class='num'>Out</th><th class='num'>Net</th></tr></thead><tbody>" +
        months.map(function (m) {
          var net = m.in - m.out;
          return "<tr><td>" + esc(m.month) + '</td><td class="num pos">₹' + Lg.rupees(m.in) + '</td><td class="num neg">₹' +
            Lg.rupees(m.out) + '</td><td class="num ' + (net < 0 ? "neg" : "") + '">₹' + Lg.rupees(net) + "</td></tr>";
        }).join("") + "</tbody></table>";
      if (spend.length) {
        html += "<h3>Spend by account</h3><table><thead><tr><th>Account</th><th class='num'>Total</th></tr></thead><tbody>" +
          spend.map(function (x) {
            return "<tr><td>" + esc(x.account) + '</td><td class="num">₹' + Lg.rupees(x.paise) + "</td></tr>";
          }).join("") + "</tbody></table>";
      }
      var bal = Lg.balances(state.records);
      html += "<h3>Balances</h3><table><thead><tr><th>Account</th><th>Type</th><th class='num'>Balance</th></tr></thead><tbody>" +
        Object.keys(bal).sort().map(function (a) {
          var t = Lg.typeOf(a, accounts);
          return "<tr><td>" + esc(a) + "</td><td>" + esc(t) + '</td><td class="num ' + (bal[a] < 0 ? "neg" : "") + '">₹' +
            Lg.rupees(Math.abs(bal[a])) + (bal[a] < 0 ? " cr" : "") + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    $("money-body").innerHTML = html;
  }

  /* ---------- sync ---------- */
  function renderSync() {
    var https = location.protocol === "https:";
    var note = $("sync-note");
    if (!Sy) { note.className = "note warn"; note.innerHTML = "The sync module did not load. Everything else still works."; return; }
    note.className = "note" + (https ? " warn" : "");
    note.innerHTML = "<b>Two devices, one room, on your own Wi-Fi.</b> Start the host on one machine — " +
      "<code>node tools/sync-host.js --pin 4821</code> — and point both devices at the address it prints. " +
      "The host stores nothing and the room never leaves your network. A PIN stops other people <b>writing</b> " +
      "to the room; it does not stop them reading it, because the event stream is open to anyone who can reach the host. " +
      "That is lan-kit's design, not a setting here. " +
      (https ? "<br><b>This page is on https, so a plain-http LAN host will be blocked by the browser.</b> " +
               "Open Nidhi from <code>file://</code> or <code>http://localhost</code> to use sync." : "") +
      "<br>What arrives is merged field by field, newest wins, tags unioned. That is conflict-<i>aware</i>, not conflict-free: " +
      "if two devices edit the same record at once you get the newer text and a line in the log below.";

    var st = state.sync;
    $("sync-status").textContent = st && st.status ? st.status + (st.peer ? " \u00b7 room " + st.peer : "") : "not connected";
    $("sync-status").className = st && st.status === "connected" ? "on" : (st && st.error ? "bad" : "");
    $("sync-stop").hidden = !(st && st.ok);
    $("sync-connect").textContent = st && st.status === "connected" ? "Reconnect" : "Connect";

    $("sync-log").innerHTML = state.syncLog.length
      ? "<h3 style='font-size:1rem;margin:0 0 6px'>What arrived</h3>" + state.syncLog.slice(0, 20).map(function (e) {
          return '<div class="entry"><div class="when">' + esc(e.when) + "</div>" + esc(e.text) + "</div>";
        }).join("")
      : '<p class="mut">Nothing has arrived yet.</p>';
  }

  function syncNote(text) {
    state.syncLog.unshift({ when: new Date().toISOString().slice(11, 19), text: text });
    state.syncLog = state.syncLog.slice(0, 50);
  }

  function connectSync(e) {
    if (e) e.preventDefault();
    if (!Sy) return;
    var url = $("sync-url").value.trim();
    if (!/^https?:\/\//.test(url)) { say("The host address must start with http://", "bad"); return; }
    if (state.sync && state.sync.close) state.sync.close();
    state.sync = null;
    Loom.storage.set("sync-url", url);
    Loom.storage.set("sync-pin", $("sync-pin").value);

    $("sync-status").textContent = "checking the host\u2026";
    $("sync-status").className = "";

    Sy.probe(url, $("sync-pin").value, { room: "nidhi" }).then(function (res) {
      if (!res.ok) {
        state.sync = { ok: false, status: "not connected", error: res.error };
        syncNote("could not join: " + res.error);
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
      room: "nidhi",
      device: "nidhi-" + Math.random().toString(36).slice(2, 7),
      onStatus: function () { renderSync(); },
      onOpen: function (hello) {
        syncNote("joined the room" + (hello && hello.clients ? " with " + hello.clients + " device(s)" : ""));
        /* offer the room our vault, so the other side can merge it */
        handle.send(N.alive(state.records));
        renderSync();
      },
      onRecords: function (env) {
        var res = Sy.mergeIncoming(state.records, env.records, { Nidhi: N });
        if (!res.ok) { syncNote("ignored a message: " + res.error); renderSync(); return; }
        var touched = res.log.added.length + res.log.merged.length;
        if (!touched) { syncNote("received " + env.count + " record(s), nothing new"); renderSync(); return; }
        state.applyingRemote = true;
        Promise.all(res.records.filter(function (r) {
          return res.log.added.indexOf(r.id) !== -1 || res.log.merged.some(function (m) { return m.id === r.id; });
        }).map(put)).then(function () {
          state.applyingRemote = false;
          syncNote("from " + (env.device || "the other device") + ": " + res.log.added.length + " new, " +
            res.log.merged.length + " merged" + (res.log.rejected.length ? ", " + res.log.rejected.length + " rejected" : ""));
          render();
        });
      }
    });
    state.sync = handle;
    if (!handle.ok) { say(handle.error, "bad"); }
    renderSync();
  }

  function stopSync() {
    if (state.sync && state.sync.close) state.sync.close();
    state.sync = null;
    syncNote("disconnected");
    renderSync();
  }

  function postTransaction(e) {
    if (e) e.preventDefault();
    if (!Lg) return;
    var paise = Lg.toPaise($("tx-amount").value);
    if (paise == null) { say("That is not an amount. Try 450 or 450.50.", "bad"); return; }
    var res = Lg.post({
      amount: paise,
      from: $("tx-from").value,
      to: $("tx-to").value,
      note: $("tx-note").value
    });
    if (!res.ok) { say("Cannot post: " + res.errors.join("; "), "bad"); return; }
    var rec = N.newRecord({
      title: ($("tx-note").value || "").trim() || (res.tx.from + " \u2192 " + res.tx.to),
      body: "\u20b9" + Lg.rupees(res.tx.amount) + " from " + res.tx.from + " to " + res.tx.to,
      folder: "finance",
      tags: ["transaction"]
    });
    rec.tx = res.tx;
    put(rec).then(function () {
      $("tx-amount").value = ""; $("tx-note").value = "";
      render();
      say("Posted \u20b9" + Lg.rupees(res.tx.amount) + ".", "good");
    });
  }

  /* ---------- editor ---------- */
  function openEditor(rec) {
    state.editing = rec || N.newRecord({ folder: state.folder === "all" ? "inbox" : state.folder });
    $("e-title").value = state.editing.title || "";
    $("e-body").value = state.editing.body || "";
    $("e-folder").value = state.editing.folder;
    $("e-tags").value = (state.editing.tags || []).join(", ");
    $("e-title").disabled = !!state.editing.sealed;
    $("e-body").disabled = !!state.editing.sealed;
    $("e-seal").textContent = state.editing.sealed ? "Unseal" : "Seal";
    $("e-del").hidden = !state.records.some(function (r) { return r.id === state.editing.id; });
    $("e-suggest").hidden = true;
    $("e-suggest").innerHTML = "";
    state.draftTouched = false;
    offerDraft(state.editing);
    $("editor").hidden = false;
    $("list").hidden = true;
    $("folders").hidden = true;
    $("e-title").focus();
    drawBacklinks();
  }

  function closeEditor() {
    if (state.draftTimer) { clearTimeout(state.draftTimer); state.draftTimer = null; saveDraft(); }
    state.editing = null;
    $("editor").hidden = true;
    $("list").hidden = state.view !== "records";
    $("folders").hidden = state.view !== "records";
  }

  function drawBacklinks() {
    var rec = state.editing;
    if (!rec) return;
    var host = $("e-links");
    if (rec.sealed) { host.innerHTML = '<span class="mut">Sealed \u2014 links are inside the cipher.</span>'; return; }
    var links = N.parseLinks(rec.body);
    var bl = (state.backlinks || {})[rec.id] || [];
    var titles = {};
    N.alive(state.records).forEach(function (r) { titles[r.title.toLowerCase()] = r; });
    var out = "";
    if (links.length) {
      out += "<b>Links out</b> " + links.map(function (l) {
        var target = titles[l.toLowerCase()];
        return target ? '<span class="tag">' + esc(l) + "</span>" : '<span class="tag dead">' + esc(l) + " \u2014 missing</span>";
      }).join(" ");
    }
    if (bl.length) {
      var names = bl.map(function (id) {
        var r = state.records.filter(function (x) { return x.id === id; })[0];
        return '<span class="tag">' + esc(r ? r.title : id) + "</span>";
      });
      out += (out ? "<br>" : "") + "<b>Linked from</b> " + names.join(" ");
    }
    host.innerHTML = out || '<span class="mut">Type [[Another record]] to link.</span>';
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
    banner.innerHTML = "<b>Unsaved draft</b> from " + esc(String(draft.at).slice(11, 16)) +
      ' <button id="draft-restore" class="sugg">Restore it</button>' +
      ' <button id="draft-discard" class="sugg">Discard</button>';
    $("draft-restore").addEventListener("click", function () {
      $("e-title").value = draft.title || "";
      $("e-body").value = draft.body || "";
      $("e-folder").value = draft.folder || rec.folder;
      $("e-tags").value = draft.tags || "";
      banner.hidden = true;
      state.draftTouched = true;
      drawBacklinks();
      say("Draft restored.", "good");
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

  /* ---------- filing suggestions ---------- */
  function runSuggest() {
    var rec = state.editing;
    if (!rec) return;
    var host = $("e-suggest");
    if (!Sg) { host.hidden = false; host.innerHTML = '<span class="why">The suggester did not load.</span>'; return; }
    var res;
    try {
      res = Sg.suggest({ title: $("e-title").value, body: $("e-body").value, tags: $("e-tags").value }, state.records);
    } catch (e) {
      host.hidden = false; host.innerHTML = '<span class="why">Could not suggest: ' + esc(e.message) + "</span>"; return;
    }
    host.hidden = false;
    if (!res.canSuggest) {
      host.innerHTML = '<b>No suggestion.</b> <span class="why">' + esc(res.reason) + "</span>";
      return;
    }
    var html = "<b>Suggested</b>";
    html += '<div class="line"><span class="lead">folder</span><button class="sugg" data-folder="' + esc(res.folder) + '">' +
      esc(res.folder) + (res.folderConfidence ? " \u00b7 " + Math.round(res.folderConfidence * 100) + "%" : "") + "</button></div>";
    if (res.tags.length) {
      html += '<div class="line"><span class="lead">tags</span>' + res.tags.map(function (g) {
        return '<button class="sugg" data-tag="' + esc(g) + '">#' + esc(g) + "</button>";
      }).join("") + "</div>";
    }
    if (res.basis.length) {
      html += '<div class="line"><span class="why">because of ' + res.basis.map(function (b) {
        return esc(b.title) + " (" + esc(b.folder) + ")";
      }).join(", ") + "</span></div>";
    }
    if (res.reason && res.folder === "inbox") html += '<div class="line"><span class="why">' + esc(res.reason) + "</span></div>";
    host.innerHTML = html;
  }

  function applySuggestionFolder(f) {
    $("e-folder").value = f;
    say("Folder set to " + f + ". Save to keep it.", "good");
  }
  function applySuggestionTag(g) {
    var cur = N.cleanTags($("e-tags").value);
    if (cur.indexOf(g) === -1) cur.push(g);
    $("e-tags").value = cur.join(", ");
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
    var v = N.validate(next);
    if (!v.ok) { say("Cannot save: " + v.errors.join("; "), "bad"); return; }
    clearDraft(next);
    put(next).then(function () { say(t("nidhi_saved", "Saved."), "good"); closeEditor(); render(); });
  }

  function deleteEditor() {
    var rec = state.editing;
    if (!rec) return;
    if (!confirm("Move \u201c" + (rec.title || "Untitled") + "\u201d to Recently deleted?\n\nIt stays there with its text until you purge it, and the deletion still travels to your other devices.")) return;
    clearDraft(rec);
    put(N.remove(rec)).then(function () {
      say("Moved to Recently deleted. Open the folder to restore or purge it.", "good");
      closeEditor(); render();
    });
  }

  function restoreRecord(id) {
    var rec = state.records.filter(function (r) { return r.id === id; })[0];
    if (!rec) return;
    if (rec.purged) { say("That record was purged \u2014 only the marker is left, and it cannot be restored.", "bad"); return; }
    put(N.restore(rec)).then(function () {
      say("Restored \u201c" + (rec.title || "Untitled") + "\u201d.", "good");
      render();
    });
  }

  function purgeRecord(id) {
    var rec = state.records.filter(function (r) { return r.id === id; })[0];
    if (!rec) return;
    if (!confirm("Purge \u201c" + (rec.title || "Untitled") + "\u201d?\n\nThe text, tags and any cipher are erased for good. This cannot be undone.")) return;
    put(N.purge(rec)).then(function () {
      say("Purged. The text is gone; the deletion marker stays so it travels.", "good");
      render();
    });
  }

  /* ---------- sealing ---------- */
  function toggleSeal() {
    var rec = state.editing;
    if (!rec) return;
    if (!CK || !CK.available()) {
      say("Sealing needs a secure context: open the app over https or from localhost. From a plain file:// path the browser withholds Web Crypto.", "bad");
      return;
    }
    var pass = prompt(rec.sealed ? "Passphrase to unseal:" : "Passphrase to seal this record with:");
    if (!pass) return;
    if (rec.sealed) {
      CK.openString(rec.cipher, pass).then(function (text) {
        var open = N.touch(rec, { body: text });
        open.sealed = false; open.cipher = null;
        return put(open).then(function () { say("Unsealed. Seal it again when you are done.", "good"); openEditor(open); render(); });
      }).catch(function () { say("That passphrase does not open this record.", "bad"); });
      return;
    }
    var body = $("e-body").value;
    if (!body.trim()) { say("There is nothing to seal yet.", "bad"); return; }
    CK.sealString(body, pass).then(function (b64) {
      var sealed = N.touch(rec, { title: $("e-title").value, body: "" });
      sealed.sealed = true; sealed.cipher = b64;
      sealed.tags = N.cleanTags($("e-tags").value);
      sealed.folder = $("e-folder").value;
      return put(sealed).then(function () { say("Sealed. The plaintext is gone from this device.", "good"); openEditor(sealed); render(); });
    }).catch(function (e) { say("Sealing failed: " + e.message, "bad"); });
  }

  /* ---------- export / import ---------- */
  function download(name, text) {
    try {
      var blob = new Blob([text], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      say("Exported " + name, "good");
    } catch (e) { say("Export failed: " + e.message, "bad"); }
  }

  function doImport(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var read;
      try { read = N.parseExport(String(fr.result)); }
      catch (e) { say("Could not read that file: " + e.message, "bad"); return; }
      if (!read.ok) { say("Import refused: " + read.error, "bad"); return; }

      var res = N.reconcile(read.records, state.records);
      state.conflicts = res.conflicts.slice();

      var work = res.fresh.map(put);
      Promise.all(work).then(function () {
        render();
        if (res.conflicts.length) {
          drawConflicts();
          say("Imported " + res.fresh.length + " new. " + res.conflicts.length +
            " record" + (res.conflicts.length === 1 ? "" : "s") + " differ \u2014 review below.", "");
        } else {
          say("Imported " + res.fresh.length + " new, " + res.identical.length + " already here" +
            (res.invalid.length ? ", " + res.invalid.length + " unreadable" : "") + ".", "good");
        }
      });
    };
    fr.onerror = function () { say("Could not open that file.", "bad"); };
    fr.readAsText(file);
  }

  /* ---------- conflict review ---------- */
  function drawConflicts() {
    var host = $("review");
    var list = state.conflicts;
    if (!list.length) { host.hidden = true; $("review-body").innerHTML = ""; return; }
    host.hidden = false;
    $("review-title").textContent = list.length + " record" + (list.length === 1 ? "" : "s") + " differ";
    $("review-note").textContent = "The same record was edited in both places. Nothing has been overwritten \u2014 choose per record. Merge keeps the newer text field by field and unions the tags.";
    $("review-body").innerHTML = list.map(function (c, i) {
      var fields = c.fields.map(function (f) {
        return f === "deleted" ? "deleted" : f;
      }).join(", ");
      return '<div class="conflict" data-i="' + i + '">' +
        "<h3>" + esc(c.local.title || c.remote.title || "(untitled)") + "</h3>" +
        '<div class="fields">differs in: ' + esc(fields) + " \u00b7 yours " + esc(String(c.local.updated).slice(0, 16).replace("T", " ")) +
        " \u00b7 theirs " + esc(String(c.remote.updated).slice(0, 16).replace("T", " ")) + "</div>" +
        '<div class="actions">' +
        '<button data-act="merge" class="primary">Merge</button>' +
        '<button data-act="mine">Keep mine</button>' +
        '<button data-act="theirs">Take theirs</button>' +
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
    put(next).then(function () {
      drawConflicts();
      render();
      say(how === "mine" ? "Kept your copy." : how === "theirs" ? "Took theirs." : "Merged.", "good");
    });
  }

  /* ---------- events ---------- */
  function wire() {
    $("q").addEventListener("input", function (e) { state.query = e.target.value; renderList(); });
    $("new").addEventListener("click", function () { switchView("records"); openEditor(null); });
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
    $("sync-form").addEventListener("submit", connectSync);
    $("sync-stop").addEventListener("click", stopSync);
    ["tx-from", "tx-to"].forEach(function (id) {
      $(id).addEventListener("change", function () { $(id).setAttribute("data-pick", $(id).value); });
    });
    $("folders").addEventListener("click", function (e) {
      var b = e.target.closest("[data-folder]");
      if (!b) return;
      state.folder = b.getAttribute("data-folder");
      state.query = "";
      $("q").value = "";
      render();
    });
    $("list").addEventListener("click", function (e) {
      var act = e.target.closest("[data-act]");
      if (act) {
        var id = act.getAttribute("data-id");
        if (act.getAttribute("data-act") === "restore") restoreRecord(id);
        else if (act.getAttribute("data-act") === "purge") purgeRecord(id);
        return;
      }
      if (state.folder === "__deleted") return;
      var card = e.target.closest("[data-id]");
      if (!card) return;
      var rec = state.records.filter(function (r) { return r.id === card.getAttribute("data-id"); })[0];
      if (rec) openEditor(rec);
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
    $("e-suggest").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-folder")) applySuggestionFolder(b.getAttribute("data-folder"));
      if (b.hasAttribute("data-tag")) applySuggestionTag(b.getAttribute("data-tag"));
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
      render();
      say(t("nidhi_offline", "Ready."), "good");
    });
    $("export").addEventListener("click", function () {
      download("nidhi-" + new Date().toISOString().slice(0, 10) + ".json", N.exportJSON(state.records));
    });
    $("import").addEventListener("change", function (e) {
      if (e.target.files && e.target.files[0]) doImport(e.target.files[0]);
      e.target.value = "";
    });
    document.addEventListener("keydown", function (e) {
      var mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); $("q").focus(); $("q").select(); }
      else if (mod && e.key.toLowerCase() === "s" && state.editing) { e.preventDefault(); saveEditor(); }
      else if (e.key === "Escape" && state.editing) { closeEditor(); render(); }
      else if (e.key === "/" && !inField() && !state.editing) { e.preventDefault(); $("q").focus(); }
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    try {
      Loom.storage.namespace("nidhi");
      initLang();
      applyTheme(Loom.storage.get("theme", "system"));
      $("lang").value = state.lang;
      $("sync-url").value = Loom.storage.get("sync-url", "");
      $("sync-pin").value = Loom.storage.get("sync-pin", "");
      $("q").placeholder = t("nidhi_search_hint", "Search titles, text and tags");
      $("new").textContent = t("nidhi_new", "New record");
      wire();
      loadAll().then(function () {
        switchView("records");
        if (!CK || !CK.available()) {
          say("Sealing is unavailable here: this page is not a secure context. Everything else works offline.", "");
        }
      });
    } catch (e) {
      document.body.insertAdjacentHTML("afterbegin",
        '<div class="fatal">Nidhi could not start: ' + esc(e.message) + "</div>");
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.__nidhi = { state: state, build: BUILD, built: BUILT };
})();
