/* nidhi — the health timeline.
 *
 * Health records become a case-kit case: each record is a dated symptom entry,
 * its tags become symptom tags, and an optional `severity` (1–5) is carried
 * through. case-kit then supplies the timeline and the summary, so the maths is
 * the fleet's, not a second implementation of it.
 *
 * Pure and DOM-free. PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiTimeline = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";
  var FOLDER = "health";

  function Case() {
    if (typeof window !== "undefined" && window.Case) return window.Case;
    try { return require("../kits/case-kit.js"); } catch (e) { return null; }
  }

  function isHealth(rec) {
    return !!(rec && !rec.deleted && rec.folder === FOLDER);
  }

  function ms(dateish) {
    if (typeof dateish === "number") return dateish;
    var t = Date.parse(String(dateish || ""));
    return isNaN(t) ? 0 : t;
  }

  /* One case from many records. A sealed record contributes its title and date
     but never its text — the timeline must not leak a sealed body. */
  function buildCase(records, opts) {
    opts = opts || {};
    var C = opts.Case || Case();
    var live = (records || []).filter(isHealth).slice()
      .sort(function (a, b) { return ms(a.created) - ms(b.created); });

    if (!C) return { unavailable: true, records: live };

    var c = C.create({ id: opts.id || "health", title: opts.title || "Health", created: live.length ? ms(live[0].created) : Date.now() });
    live.forEach(function (r) {
      var sev = Number(r.severity);
      C.addSymptom(c, {
        note: r.sealed ? (r.title || "(sealed)") + " — sealed" : (r.title || "(untitled)") + (r.body ? ": " + r.body : ""),
        severity: isNaN(sev) ? 1 : Math.max(1, Math.min(5, Math.round(sev))),
        tags: r.tags || [],
        date: ms(r.created)
      });
    });
    return c;
  }

  function timeline(records, opts) {
    var C = (opts && opts.Case) || Case();
    var c = buildCase(records, opts);
    if (!C || c.unavailable) return [];
    return C.timeline(c).map(function (e) {
      return { kind: e.kind, date: e.date, when: new Date(e.date).toISOString().slice(0, 10), text: e.text, severity: e.severity, tags: e.tags || [] };
    });
  }

  function summary(records, opts) {
    var C = (opts && opts.Case) || Case();
    var c = buildCase(records, opts);
    if (!C || c.unavailable) {
      return { available: false, count: (records || []).filter(isHealth).length };
    }
    var s = C.summary(c);
    return {
      available: true,
      count: s.symptoms,
      maxSeverity: s.maxSeverity,
      avgSeverity: s.avgSeverity,
      lastEvent: s.lastEvent,
      firstDay: s.created
    };
  }

  /* Severity over time, for the small sparkline the view draws. One point per
     record that declares a severity. */
  function severitySeries(records) {
    return (records || []).filter(isHealth).slice()
      .sort(function (a, b) { return ms(a.created) - ms(b.created); })
      .filter(function (r) { return r.severity != null && !isNaN(Number(r.severity)); })
      .map(function (r) {
        return { date: new Date(ms(r.created)).toISOString().slice(0, 10), severity: Math.max(1, Math.min(5, Math.round(Number(r.severity)))), title: r.title };
      });
  }

  /* The series a line chart needs: x from the first to the last point in real
     time (not one step per record, which would lie about the gaps), y from 0 to 5,
     and a point carries what a tooltip should say. `gapDays` is the largest silence
     between two points, so the chart can say "3 weeks with nothing recorded"
     rather than drawing a straight line across it as if that were an improvement. */
  function severityChart(records) {
    var points = severitySeries(records);
    if (!points.length) return { points: [], min: null, max: null, span: 0, gapDays: 0 };

    var times = points.map(function (p) { return Date.parse(p.date + "T00:00:00Z"); });
    var min = Math.min.apply(null, times), max = Math.max.apply(null, times);
    var span = max - min;
    var gapDays = 0;
    for (var i = 1; i < times.length; i++) {
      var d = Math.round((times[i] - times[i - 1]) / 86400000);
      if (d > gapDays) gapDays = d;
    }
    return {
      points: points.map(function (p, i) {
        return {
          date: p.date, severity: p.severity, title: p.title,
          x: span === 0 ? 0.5 : (times[i] - min) / span,
          y: p.severity / 5
        };
      }),
      min: points[0].date, max: points[points.length - 1].date, span: span, gapDays: gapDays
    };
  }

  return {
    VERSION: VERSION,
    FOLDER: FOLDER,
    isHealth: isHealth,
    buildCase: buildCase,
    timeline: timeline,
    summary: summary,
    severitySeries: severitySeries,
    severityChart: severityChart
  };
});
