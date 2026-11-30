/* nidhi — read a bank statement, and turn it into transactions.
 *
 * Three jobs, kept apart so each can be tested without a browser:
 *
 *   parse(text)      CSV text -> rows, each one valid or with a reason it is not
 *   fingerprint(row) a stable identity for a row, so the same statement imported
 *                    twice does not double the ledger
 *   toRecords(rows)  rows -> records, with duplicates against the existing vault
 *                    reported rather than silently skipped
 *
 * It reads the shapes Indian banks actually export — date/description/amount,
 * separate debit and credit columns, withdrawals and deposits, a trailing Dr/Cr,
 * lakh-style digit grouping — and it refuses what it cannot read instead of
 * guessing at it. A row it does not understand is counted and named; it never
 * becomes a wrong number in the ledger.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiStatement = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  /* ---------- CSV ----------
     Quoted fields, doubled quotes, commas inside quotes, CRLF or LF. A statement
     with a comma in a merchant name is not an edge case. */
  /**
   * CSV as a bank writes it: quoted fields, doubled quotes, commas inside quotes, CRLF.
   */
 function parseCSV(text) {
    var rows = [], field = "", row = [], inQuotes = false;
    var s = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (inQuotes) {
        if (c === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
        continue;
      }
      if (c === '"') { inQuotes = true; continue; }
      if (c === ",") { row.push(field); field = ""; continue; }
      if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; continue; }
      field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) {
      return r.some(function (f) { return String(f).trim() !== ""; });
    });
  }

  function iso(y, mo, d) {
    var yy = Number(y), mm = Number(mo), dd = Number(d);
    if (!(mm >= 1 && mm <= 12) || !(dd >= 1 && dd <= 31)) return null;
    return String(yy) + "-" + String(mm).padStart(2, "0") + "-" + String(dd).padStart(2, "0");
  }

  /* ---------- dates ----------
     dd/mm/yyyy is what a bank in India prints, so it is the reading when both
     numbers could be a month. A value over 12 in the first place settles it the
     other way, and a four-digit year leads. It never silently swaps day and month
     without evidence. */
  /**
   * A date from a statement. dd/mm is the reading when both numbers could be a month, and an impossible date is refused rather than guessed.
   */
 function parseDate(value) {
    var s = String(value || "").trim().replace(/^["']|["']$/g, "");
    var m;
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s))) return iso(m[1], m[2], m[3]);
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) {
      var a = Number(m[1]), b = Number(m[2]);
      if (a > 12 && b > 12) return null;
      if (a > 12) return iso(m[3], m[2], m[1]);
      if (b > 12) return iso(m[3], m[1], m[2]);
      return iso(m[3], m[2], m[1]);
    }
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/.exec(s))) return iso("20" + m[3], m[2], m[1]);
    return null;
  }

  /* ---------- money ----------
     "1,200.50", "₹1 200.50", "(500.00)", "500.00 Dr", "1,20,000.00". Returns paise,
     or null. A Dr is money out, so it comes back negative. */
  /**
   * Money as printed, in paise: rupee signs, lakh grouping, parentheses for negatives, a trailing Dr or Cr.
   */
 function parseAmount(value) {
    var s = String(value == null ? "" : value).trim();
    if (!s) return null;
    var negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    if (/\bdr\.?$/i.test(s)) { negative = true; s = s.replace(/\bdr\.?$/i, ""); }
    if (/\bcr\.?$/i.test(s)) { s = s.replace(/\bcr\.?$/i, ""); }
    s = s.replace(/[₹$€£]/g, "").replace(/[\s,]/g, "");
    if (s.charAt(0) === "-") { negative = true; s = s.slice(1); }
    else if (s.charAt(0) === "+") s = s.slice(1);
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    var parts = s.split(".");
    var paise = Number(parts[0]) * 100 + Number((parts[1] || "0").padEnd(2, "0"));
    if (!isFinite(paise)) return null;
    return negative ? -paise : paise;
  }

  /* ---------- the shape of the file ---------- */

  var DATE_HINT = /date|txn|transaction|posting|value\s*date/i;
  var DESC_HINT = /description|particular|narration|detail|remarks|payee|merchant/i;
  var AMOUNT_HINT = /^amount$|amount\s*\(|^amt$/i;
  var DEBIT_HINT = /debit|withdraw|paid\s*out/i;
  var CREDIT_HINT = /credit|deposit|paid\s*in/i;

  /* Which column is which. The header is the first row that names dates and money;
     if there is none, the columns are taken positionally. */
  /**
   * Which column is the date, the description and the money — by header where there is one, by position where there is not.
   */
 function findColumns(rows) {
    for (var i = 0; i < Math.min(rows.length, 8); i++) {
      var cells = rows[i].map(function (c) { return String(c).trim(); });
      var date = -1, desc = -1, amount = -1, debit = -1, credit = -1;
      cells.forEach(function (c, j) {
        if (date === -1 && DATE_HINT.test(c)) date = j;
        else if (desc === -1 && DESC_HINT.test(c)) desc = j;
        else if (amount === -1 && AMOUNT_HINT.test(c)) amount = j;
        else if (debit === -1 && DEBIT_HINT.test(c)) debit = j;
        else if (credit === -1 && CREDIT_HINT.test(c)) credit = j;
      });
      if (date !== -1 && (amount !== -1 || debit !== -1 || credit !== -1)) {
        return { header: i, date: date, desc: desc, amount: amount, debit: debit, credit: credit };
      }
    }
    return { header: -1, date: 0, desc: 1, amount: 2, debit: -1, credit: -1 };
  }

  /**
   * A whole statement: the rows that could be read, the ones that could not with a reason, and how amounts were interpreted.
   */
 function parse(text) {
    var rows = parseCSV(text);
    if (!rows.length) return { ok: false, error: "nothing to read", rows: [], skipped: [], columns: null, header: null };

    var cols = findColumns(rows);
    var body = rows.slice(cols.header + 1);
    var out = [], skipped = [];

    body.forEach(function (cells, n) {
      var lineNo = cols.header + 2 + n;
      var date = parseDate(cells[cols.date]);
      var note = cols.desc === -1 ? "" : String(cells[cols.desc] || "").trim().replace(/\s+/g, " ").slice(0, 200);

      var amount = null;
      if (cols.amount !== -1) amount = parseAmount(cells[cols.amount]);
      if (amount === null && (cols.debit !== -1 || cols.credit !== -1)) {
        var dr = cols.debit === -1 ? null : parseAmount(cells[cols.debit]);
        var cr = cols.credit === -1 ? null : parseAmount(cells[cols.credit]);
        if (dr !== null && dr !== 0) amount = -Math.abs(dr);
        else if (cr !== null && cr !== 0) amount = Math.abs(cr);
      }

      if (!date) { skipped.push({ line: lineNo, why: "no date", raw: cells.join(",").slice(0, 120) }); return; }
      if (amount === null || amount === 0) {
        skipped.push({ line: lineNo, why: "no amount", raw: cells.join(",").slice(0, 120) });
        return;
      }
      out.push({ date: date, note: note, amount: Math.abs(amount), direction: amount < 0 ? "out" : "in", line: lineNo });
    });

    /* A single Amount column is read by its sign. If nothing in the file is
       negative it is a spending statement, and every row is money out — saying so
       is better than turning a month of groceries into income. */
    var anyNegative = out.some(function (r) { return r.direction === "out"; });
    if (!anyNegative) out.forEach(function (r) { r.direction = "out"; });

    return {
      ok: out.length > 0,
      error: out.length ? null : "no row could be read",
      readAs: anyNegative ? "by sign" : "all money out",
      rows: out,
      skipped: skipped,
      columns: cols,
      header: cols.header === -1 ? null : rows[cols.header]
    };
  }

  /* ---------- identity ----------
     The same statement imported twice must not double the ledger. Not every export
     carries a reference, so the fingerprint is date, amount, direction and the
     description with its case and spacing flattened. */
  /**
   * A stable identity for a row, so importing the same statement twice does not double the ledger.
   */
 function fingerprint(row) {
    var note = String(row.note || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return [row.date, row.amount, row.direction || "out", note].join("|");
  }

  /**
   * The fingerprints of the transactions already in the vault.
   */
 function fingerprintsOf(records) {
    var seen = {};
    (records || []).forEach(function (r) {
      if (!r || !r.tx || r.deleted) return;
      var base = {
        date: String(r.tx.date || "").slice(0, 10),
        amount: Math.round(Number(r.tx.amount) || 0),
        note: r.tx.note || ""
      };
      seen[fingerprint({ date: base.date, amount: base.amount, direction: "out", note: base.note })] = r.id;
      seen[fingerprint({ date: base.date, amount: base.amount, direction: "in", note: base.note })] = r.id;
    });
    return seen;
  }

  /* ---------- rows to records ----------
     opts: { from, to, income, tags }
     `from` is the account the statement belongs to; `to` is where an outflow lands,
     `income` where an inflow comes from. */
  /**
   * Rows as records to save, with the duplicates against the vault reported rather than silently skipped.
   */
 function toRecords(rows, opts, existing) {
    opts = opts || {};
    var from = opts.from || "bank";
    var expenseTo = opts.to || "expense";
    var incomeFrom = opts.income || "income";
    var tags = opts.tags || [];
    var seen = fingerprintsOf(existing || []);
    var out = [], duplicates = [];

    (rows || []).forEach(function (row) {
      /* The file's own sign is a guess about a bank's convention. `force` is the
         person saying otherwise, and it wins. */
      if (opts.force === "out" || opts.force === "in") row = Object.assign({}, row, { direction: opts.force });
      var fp = fingerprint(row);
      if (seen[fp]) { duplicates.push({ row: row, existing: seen[fp] }); return; }
      seen[fp] = "new";

      var tx = row.direction === "in"
        ? { amount: row.amount, from: incomeFrom, to: from, date: row.date, note: row.note }
        : { amount: row.amount, from: from, to: expenseTo, date: row.date, note: row.note };

      out.push({
        title: row.note || (row.direction === "in" ? "Money in" : "Money out"),
        body: "",
        folder: "finance",
        tags: tags.slice(),
        tx: tx
      });
    });

    return { records: out, duplicates: duplicates, total: out.length + duplicates.length };
  }

  return {
    VERSION: VERSION,
    parseCSV: parseCSV,
    parseDate: parseDate,
    parseAmount: parseAmount,
    findColumns: findColumns,
    parse: parse,
    fingerprint: fingerprint,
    fingerprintsOf: fingerprintsOf,
    toRecords: toRecords
  };
});
