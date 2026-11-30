/* nidhi — a summary a doctor can read.
 *
 * The vault is for the person keeping it. This is the one artefact meant for
 * somebody else: one printable page of what was recorded, in order, with dates and
 * severities, and a heading that says exactly what it is and what it is not.
 *
 * It is not a diagnosis, not a clinical opinion, and not a substitute for the
 * consultation. It is a patient's own log, formatted so a clinician does not have
 * to read JSON. The disclaimer is not decoration and it is not removable: a
 * summary of symptoms that looks like a medical document but does not say what it
 * is would be worse than no summary at all.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiClinician = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  var DISCLAIMER = "This is a record kept by the patient, not a clinical document. " +
    "It is not a diagnosis, not medical advice, and not a substitute for assessment by a qualified clinician. " +
    "Severity is the patient's own rating from 1 (mild) to 5 (severe).";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function day(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 10);
  }

  /* Wiki links are the vault's own syntax. A clinician should read "Reading list",
     not "[[Reading list]]", so the brackets come off and the text stays. */
  /**
   * The vault's wiki syntax removed from a string, keeping the words.
   */
 function plain(text) {
    return String(text || "")
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, "$1");
  }

  /* The entries, in order, with the fields a clinician actually reads. A sealed
     record contributes its existence and nothing else — the point of sealing is
     that the text is not available, and a summary must not quietly defeat it. */
  /**
   * The health records as rows a clinician reads, in order, with sealed text omitted and wiki brackets removed.
   */
 function entries(records) {
    return (records || [])
      .filter(function (r) { return r && !r.deleted && !r.purged && r.folder === "health"; })
      .slice()
      .sort(function (a, b) { return Date.parse(a.created) - Date.parse(b.created); })
      .map(function (r) {
        var sev = Number(r.severity);
        return {
          date: day(Date.parse(r.created)),
          title: plain(r.title) || "(untitled)",
          body: r.sealed ? "" : plain(r.body),
          sealed: !!r.sealed,
          severity: isNaN(sev) ? null : Math.max(1, Math.min(5, Math.round(sev))),
          tags: (r.tags || []).slice()
        };
      });
}

  /* One page. Inline CSS, no scripts, no external anything — it prints, it opens
     from a USB stick, and it does not call home from a doctor's computer. */
  /**
   * One self-contained printable page, with the disclaimer it must carry.
   */
 function report(records, opts) {
    opts = opts || {};
    var rows = entries(records);
    var name = String(opts.name || "").trim();
    var from = rows.length ? rows[0].date : "";
    var to = rows.length ? rows[rows.length - 1].date : "";
    var generated = opts.today || new Date().toISOString().slice(0, 10);
    var scored = rows.filter(function (r) { return r.severity !== null; });
    var avg = scored.length
      ? (scored.reduce(function (a, r) { return a + r.severity; }, 0) / scored.length).toFixed(1)
      : null;

    var table = rows.length
      ? '<table><thead><tr><th>Date</th><th>Severity</th><th>Entry</th><th>Tags</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return "<tr><td class=\"d\">" + esc(r.date) + "</td>" +
            '<td class="s">' + (r.severity === null ? "—" : esc(r.severity) + "/5") + "</td>" +
            "<td><b>" + esc(r.title) + "</b>" + (r.sealed
              ? ' <i>(sealed — text not included)</i>'
              : (r.body ? "<br>" + esc(r.body) : "")) + "</td>" +
            '<td class="t">' + esc(r.tags.join(", ")) + "</td></tr>";
        }).join("") + "</tbody></table>"
      : '<p class="none">No health entries in this record.</p>';

    return "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\">" +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<title>" + esc(name ? name + " — health summary" : "Health summary") + "</title>" +
      "<style>" +
      "@page{margin:18mm}" +
      "body{font:12pt/1.5 Georgia,serif;color:#1a1a1a;max-width:46em;margin:0 auto;padding:16px}" +
      "h1{font-size:17pt;margin:0 0 2px}" +
      ".meta{color:#555;font-size:10pt;margin:0 0 14px}" +
      ".warn{border:1px solid #b45309;background:#fffbeb;padding:9px 11px;font-size:9.5pt;margin:0 0 16px}" +
      "table{width:100%;border-collapse:collapse;font-size:10pt}" +
      "th{text-align:left;border-bottom:1.5px solid #333;padding:5px 6px;font-size:9pt;text-transform:uppercase;letter-spacing:.04em}" +
      "td{border-bottom:1px solid #ddd;padding:6px;vertical-align:top}" +
      "td.d{white-space:nowrap;font-family:ui-monospace,monospace;font-size:9.5pt}" +
      "td.s{white-space:nowrap;text-align:right}" +
      "td.t{color:#555;font-size:9pt}" +
      ".none{color:#555;font-style:italic}" +
      "footer{margin-top:18px;border-top:1px solid #ddd;padding-top:8px;font-size:9pt;color:#555}" +
      "@media print{body{padding:0}.warn{border-color:#999}}" +
      "</style></head><body>" +
      "<h1>" + esc(name ? name + " — health summary" : "Health summary") + "</h1>" +
      '<p class="meta">' +
      (from ? esc(from) + " to " + esc(to) + " · " : "") +
      esc(rows.length + (rows.length === 1 ? " entry" : " entries")) +
      (avg !== null ? " · average severity " + esc(avg) + "/5" : "") +
      " · generated " + esc(generated) +
      "</p>" +
      '<div class="warn"><b>Please read.</b> ' + esc(DISCLAIMER) + "</div>" +
      table +
      "<footer>Produced by Nidhi, a personal record vault. " +
      "Nothing here has been verified by anyone other than the person who wrote it.</footer>" +
      "</body></html>";
  }

  return {
    VERSION: VERSION,
    DISCLAIMER: DISCLAIMER,
    entries: entries,
    plain: plain,
    report: report
  };
});
