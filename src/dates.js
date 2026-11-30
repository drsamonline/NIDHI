/* nidhi — dates.
 *
 * Every date in the app used to be an ISO slice: 2026-11-28. This module turns a
 * stored timestamp into something a person reads, in the language they chose,
 * and it stays out of the way of the translation layer by returning a *kind*
 * rather than a sentence — the view picks the words.
 *
 * Pure and DOM-free. PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiDates = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";
  var LOCALES = { en: "en-IN", hi: "hi-IN", gu: "gu-IN" };

  /**
   * The locale to format in, from the app's language.
   */
 function locale(lang) { return LOCALES[lang] || LOCALES.en; }

  /**
   * A date from a stored value, or null. Accepts what the vault writes and what a person types.
   */
 function parse(value) {
    if (value == null) return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value === "number") return isFinite(value) ? new Date(value) : null;
    var d = new Date(String(value));
    return isNaN(d.getTime()) ? null : d;
  }

  /* Calendar days between two instants, not 24-hour blocks: something at 23:00
     yesterday is "yesterday", not "0 days ago". */
  /**
   * Calendar days between two dates, counted on the calendar rather than by dividing milliseconds.
   */
 function dayDiff(then, now) {
    var a = new Date(then.getFullYear(), then.getMonth(), then.getDate());
    var b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((b - a) / 86400000);
  }

  /* {kind, days, iso} — the view turns this into words.
     kind: "invalid" | "today" | "yesterday" | "days" | "date" | "future" */
  /**
   * How long ago, in words — today, yesterday, three days ago.
   */
 function describe(value, now) {
    var d = parse(value);
    if (!d) return { kind: "invalid", days: null, iso: null };
    var ref = now == null ? new Date() : (parse(now) || new Date());
    var diff = dayDiff(d, ref);
    var out = { days: diff, iso: d.toISOString() };
    if (diff === 0) out.kind = "today";
    else if (diff === 1) out.kind = "yesterday";
    else if (diff > 1) out.kind = "days";
    else out.kind = "future";
    return out;
  }

  /**
   * A date as the reader writes dates in their language.
   */
 function formatDate(value, lang) {
    var d = parse(value);
    if (!d) return "";
    try {
      return new Intl.DateTimeFormat(locale(lang), { day: "numeric", month: "short", year: "numeric" }).format(d);
    } catch (e) {
      /* a browser without Intl, or a locale it does not know */
      return d.toISOString().slice(0, 10);
    }
  }

  /**
   * A date and a time, in the reader's locale.
   */
 function formatDateTime(value, lang) {
    var d = parse(value);
    if (!d) return "";
    try {
      return new Intl.DateTimeFormat(locale(lang), {
        day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
      }).format(d);
    } catch (e) {
      return d.toISOString().slice(0, 16).replace("T", " ");
    }
  }

  /* A short form for a dense list: the date alone, no year when it is this year. */
  /**
   * A compact date, for a table column.
   */
 function formatShort(value, lang, now) {
    var d = parse(value);
    if (!d) return "";
    var ref = now == null ? new Date() : (parse(now) || new Date());
    try {
      var opts = { day: "numeric", month: "short" };
      if (d.getFullYear() !== ref.getFullYear()) opts.year = "numeric";
      return new Intl.DateTimeFormat(locale(lang), opts).format(d);
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }

  /* "2026-11" from the ledger's month bucket -> "Nov 2026" in the reader's locale. */
  /**
   * A month key (`2026-11`) as the reader's month name.
   */
 function formatMonth(key, lang) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ""));
    if (!m) return String(key || "");
    var d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    try {
      return new Intl.DateTimeFormat(locale(lang), { month: "short", year: "numeric" }).format(d);
    } catch (e) {
      return key;
    }
  }

  return {
    VERSION: VERSION,
    formatMonth: formatMonth,
    locale: locale,
    parse: parse,
    dayDiff: dayDiff,
    describe: describe,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    formatShort: formatShort
  };
});
