/* nidhi — the ledger.
 *
 * Double-entry bookkeeping over finance records. A transaction that does not
 * balance cannot be posted: that is the rule app-ledger is built on, and it is
 * the rule here.
 *
 * Money is integer paise. Never a float — 0.1 + 0.2 is not 0.3, and a ledger
 * that rounds is a ledger that lies by a paisa a month.
 *
 * A transaction is a record in the finance folder carrying `tx`:
 *   { amount: 45000, from: "bank", to: "expense", date: "2026-11-28", note: "..." }
 * `from` is credited, `to` is debited. Both sides are written; there is no
 * single-entry path in or out.
 *
 * Pure and DOM-free. PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiLedger = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";
  var FOLDER = "finance";

  /* The five kinds. Net worth is assets minus liabilities; income and expense
     are flows, not balances, and equity is the plug. */
  var TYPES = ["asset", "liability", "income", "expense", "equity"];

  var DEFAULT_ACCOUNTS = {
    cash: "asset",
    bank: "asset",
    upi: "asset",
    wallet: "asset",
    card: "liability",
    loan: "liability",
    income: "income",
    expense: "expense",
    equity: "equity"
  };

  /**
   * True when a record is a live transaction — the one predicate every other function here filters on.
   */
 function isTxRecord(rec) {
    return !!(rec && !rec.deleted && rec.tx && typeof rec.tx === "object");
  }

  /**
   * The account map for a set of records: the defaults, plus any account a transaction names.
   */
 function accountsOf(records) {
    var out = {};
    Object.keys(DEFAULT_ACCOUNTS).forEach(function (k) { out[k] = DEFAULT_ACCOUNTS[k]; });
    (records || []).forEach(function (r) {
      if (r && r.meta && r.meta.accounts) {
        Object.keys(r.meta.accounts).forEach(function (k) { out[k] = r.meta.accounts[k]; });
      }
    });
    return out;
  }

  /**
   * What kind of account this is: asset, liability, income, expense or equity. An unknown account is treated as an asset, which is the safe guess.
   */
 function typeOf(account, accounts) {
    return (accounts && accounts[account]) || "asset";
  }

  /* Validate a transaction before it becomes a record. Every failure is named,
     because "invalid" teaches nobody anything. */
  /**
   * Every reason a transaction cannot be posted, named. Returns {ok, errors} and never repairs anything — the caller decides.
   */
 function validate(tx, accounts) {
    accounts = accounts || DEFAULT_ACCOUNTS;
    var errors = [];
    if (!tx || typeof tx !== "object") return { ok: false, errors: ["no transaction"] };
    var amount = tx.amount;
    if (typeof amount !== "number" || !isFinite(amount)) errors.push("amount must be a number");
    else if (amount <= 0) errors.push("amount must be greater than zero");
    else if (Math.round(amount) !== amount) errors.push("amount must be whole paise, not a fraction");
    if (!tx.from) errors.push("a transaction needs an account to take from");
    if (!tx.to) errors.push("a transaction needs an account to put to");
    if (tx.from && tx.to && tx.from === tx.to) errors.push("from and to must be different accounts");
    [tx.from, tx.to].forEach(function (a) {
      if (a && !accounts[a]) errors.push("unknown account: " + a);
    });
    if (tx.date && isNaN(Date.parse(String(tx.date)))) errors.push("date is not a date");
    return { ok: errors.length === 0, errors: errors };
  }

  /* Build the record to save. Refuses rather than fixing. */
  /**
   * Build the record to save for a transaction, or refuse with the reasons. Amounts are whole paise; a fraction is refused rather than rounded.
   */
 function post(tx, opts) {
    opts = opts || {};
    var accounts = opts.accounts || DEFAULT_ACCOUNTS;
    var v = validate(tx, accounts);
    if (!v.ok) return { ok: false, errors: v.errors };
    var amount = Math.round(tx.amount);
    return {
      ok: true,
      tx: {
        amount: amount,
        from: tx.from,
        to: tx.to,
        date: tx.date || new Date(opts.now == null ? Date.now() : opts.now).toISOString().slice(0, 10),
        note: tx.note || ""
      },
      /* the two postings, both written, always equal */
      postings: [
        { account: tx.from, debit: 0, credit: amount },
        { account: tx.to, debit: amount, credit: 0 }
      ]
    };
  }

  /* Signed balance per account: debit-positive for assets and expenses,
     credit-positive for liabilities, income and equity. */
  /**
   * The balance of every account, credit-negative: a debit adds, a credit subtracts. That one convention is why the rest of this file is short.
   */
 function balances(records) {
    var accounts = accountsOf(records);
    var out = {};
    (records || []).filter(isTxRecord).forEach(function (r) {
      var t = r.tx;
      var amount = Math.round(Number(t.amount) || 0);
      if (!t.from || !t.to || !amount) return;
      out[t.to] = (out[t.to] || 0) + amount;      /* debit */
      out[t.from] = (out[t.from] || 0) - amount;  /* credit */
    });
    return out;
  }

  /**
   * Assets plus liabilities. A liability balance is already negative when money is owed, so it is added like an asset rather than subtracted.
   */
 function netWorth(records) {
    var accounts = accountsOf(records);
    var b = balances(records);
    var total = 0;
    Object.keys(b).forEach(function (a) {
      var t = typeOf(a, accounts);
      /* a liability's balance is already negative when money is owed, so it is
         added like an asset — subtracting it counted the debt twice */
      if (t === "asset" || t === "liability") total += b[a];
    });
    return total;
  }

  /* Money in and out per calendar month, and the closing balance at the end of
     each month — the number a person wants and the one a flow table never gives. */
  /**
   * Money in and out per calendar month, and the closing balance at the end of each. The last closing equals net worth, which the tests assert.
   */
 function byMonth(records) {
    var accounts = accountsOf(records);
    var months = {};
    var running = 0;

    (records || []).filter(isTxRecord).slice().sort(function (a, b) {
      return String(a.tx.date || "").localeCompare(String(b.tx.date || ""));
    }).forEach(function (r) {
      var t = r.tx;
      var amount = Math.round(Number(t.amount) || 0);
      var key = String(t.date || "").slice(0, 7) || "undated";
      months[key] = months[key] || { month: key, in: 0, out: 0, count: 0, closing: 0 };

      var fromType = typeOf(t.from, accounts);
      var toType = typeOf(t.to, accounts);
      if (fromType === "income") months[key].in += amount;
      if (toType === "expense") months[key].out += amount;
      months[key].count++;

      /* balances are credit-negative, so a credit to any balance-sheet account
         (asset or liability) takes value away and a debit puts it back — the
         same sign for both, which is the point of double entry */
      var delta = 0;
      if (fromType === "asset" || fromType === "liability") delta -= amount;
      if (toType === "asset" || toType === "liability") delta += amount;
      running += delta;
      months[key].closing = running;
    });

    return Object.keys(months).sort().map(function (k) { return months[k]; });
  }

  /**
   * Spend per expense account, biggest first — the one number a person actually
   * looks at.
   */
  function spendByAccount(records) {
    var accounts = accountsOf(records);
    var b = balances(records);
    return Object.keys(b)
      .filter(function (a) { return typeOf(a, accounts) === "expense"; })
      .map(function (a) { return { account: a, paise: b[a] }; })
      .sort(function (x, y) { return y.paise - x.paise; });
  }

  /* ---------- recurring ----------
     A repeat rule is a date and a period. The hard part is the calendar: 31 January
     plus one month is 28 or 29 February, and it must not become 3 March, because a
     rent due on the 31st is still due in February. So the day is clamped to the end
     of the target month, and the original day is kept on the rule so March returns
     to the 31st rather than sticking at 28. */
  var REPEATS = { weekly: 7, monthly: 1, quarterly: 3, yearly: 12 };

  function daysInMonth(year, month) {          /* month is 1-12 */
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  /**
   * The date one period after another, for a repeat rule. The day is clamped to the end of the target month, so 31 January is 28 February and 31 March.
   */
 function addPeriod(date, repeat, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ""));
    if (!m) return null;
    var step = REPEATS[repeat];
    if (!step) return null;
    n = n == null ? 1 : n;
    if (repeat === "weekly") {
      var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
      d.setUTCDate(d.getUTCDate() + 7 * n);
      return d.toISOString().slice(0, 10);
    }
    var year = Number(m[1]), month = Number(m[2]) - 1 + step * n, day = Number(m[3]);
    var y = year + Math.floor(month / 12);
    var mo = ((month % 12) + 12) % 12 + 1;
    var clamped = Math.min(day, daysInMonth(y, mo));
    return y + "-" + String(mo).padStart(2, "0") + "-" + String(clamped).padStart(2, "0");
  }

  /* Every instance of a recurring transaction that is due on or before `today` and
     has not been posted. The rule keeps `anchor` (the first date) and `posted` (how
     many instances have been written), and each instance is computed from the anchor
     rather than from the previous one — stepping from the previous date would let a
     February clamp drag every later month back to the 28th. */
  /**
   * Every instance of a recurring rule that is due and unposted, oldest first. Computed from the rule's anchor, never from the previous instance.
   */
 function dueInstances(records, today, opts) {
    opts = opts || {};
    var max = opts.max == null ? 12 : opts.max;
    var out = [];
    (records || []).filter(function (r) {
      return r && !r.deleted && !r.purged && r.tx && r.tx.repeat;
    }).forEach(function (r) {
      var anchor = r.tx.anchor || String(r.tx.date || "").slice(0, 10);
      var posted = Number(r.tx.posted) || 0;
      var k = posted, guard = 0;
      var date = addPeriod(anchor, r.tx.repeat, k);
      while (date && date <= today && guard < max) {
        out.push({ template: r, date: date, index: k });
        k++;
        guard++;
        date = addPeriod(anchor, r.tx.repeat, k);
      }
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }

  /* What each budget has left this month. A budget is a limit in paise on a tag —
     "groceries", "fuel" — because there is one expense account and many things you
     spend on, and the tag is the only thing that tells them apart. Spending is what
     landed on an expense account inside the month with that tag; deletions do not
     count. A record tagged twice counts in both budgets, which is right: it belongs
     to both. */
  /**
   * What each budget has left this month. A budget is a limit in paise on a tag, because there is one expense account and many things you spend on.
   */
 function budgetStatus(records, budgets, month) {
    var accounts = accountsOf(records);
    budgets = budgets || {};
    var spent = {};
    Object.keys(budgets).forEach(function (t) { spent[t] = 0; });

    (records || []).filter(isTxRecord).forEach(function (r) {
      var t = r.tx;
      var key = String(t.date || "").slice(0, 7);
      if (month && key !== month) return;
      if (typeOf(t.to, accounts) !== "expense") return;
      var amount = Math.round(Number(t.amount) || 0);
      (r.tags || []).forEach(function (tag) {
        if (spent[tag] !== undefined) spent[tag] += amount;
      });
    });

    return Object.keys(budgets).filter(function (t) {
      return (Number(budgets[t]) || 0) > 0;
    }).map(function (t) {
      var limit = Math.round(Number(budgets[t]) || 0);
      var used = spent[t] || 0;
      var left = limit - used;
      return {
        tag: t,
        limit: limit,
        spent: used,
        left: left,
        over: left < 0,
        pct: limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0
      };
    }).sort(function (x, y) { return y.pct - x.pct; });
  }

  /**
   * Paise as a grouped decimal string, without a symbol. Indian grouping.
   */
 function rupees(paise) {
    var neg = paise < 0;
    var p = Math.abs(Math.round(paise));
    var s = Math.floor(p / 100).toLocaleString("en-IN") + "." + String(p % 100).padStart(2, "0");
    return (neg ? "-" : "") + s;
  }

  /* Money as a person reads it, with whatever symbol they use. The vault stores
     minor units and does not care which currency they belong to — a paise, a cent
     and a fils are all one hundredth. The symbol is the only thing that differs, so
     it is a setting rather than a rewrite. */
  /**
   * Paise with a currency symbol. Grouping follows the symbol — lakh for the rupee, thousands for the rest — and a negative takes a minus, not a bracket.
   */
 function money(paise, symbol) {
    var sym = symbol == null ? "\u20b9" : String(symbol);
    var neg = Number(paise) < 0;
    var p = Math.abs(Math.round(Number(paise) || 0));
    /* lakh grouping is right for rupees and wrong for dollars: 1,20,000.00 is not
       how anyone writes $120,000.00 */
    var locale = sym === "\u20b9" ? "en-IN" : "en-US";
    var whole = Math.floor(p / 100).toLocaleString(locale);
    return (neg ? "\u2212" : "") + sym + whole + "." + String(p % 100).padStart(2, "0");
  }

  /* "450" or "450.5" typed by a person -> 45000 paise, or null if it is not money. */
  /**
   * What a person typed as money, in paise, or null if it is not money.
   */
 function toPaise(input) {
    var s = String(input == null ? "" : input).replace(/[,\s\u20b9]/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    var parts = s.split(".");
    var rupeesPart = parseInt(parts[0], 10);
    var paisePart = parts[1] ? parseInt((parts[1] + "00").slice(0, 2), 10) : 0;
    return rupeesPart * 100 + paisePart;
  }

  /* Revise a posted transaction. A change goes through the same rule as a new
     one: an edit that would unbalance the books is refused, not applied and then
     noticed. */
  /**
   * A posted transaction with a patch applied, revalidated. An edit that would unbalance the books is refused rather than applied and noticed later.
   */
 function revise(record, patch, accounts) {
    if (!record || !record.tx) return { ok: false, errors: ["not a transaction"], record: null };
    var next = {};
    Object.keys(record).forEach(function (k) { next[k] = record[k]; });
    next.tx = {};
    Object.keys(record.tx).forEach(function (k) { next.tx[k] = record.tx[k]; });
    Object.keys(patch || {}).forEach(function (k) { next.tx[k] = patch[k]; });

    var check = validate(next.tx, accounts || DEFAULT_ACCOUNTS);
    if (!check.ok) return { ok: false, errors: check.errors, record: null };
    return { ok: true, errors: [], record: next };
  }

  return {
    revise: revise,
    VERSION: VERSION,
    FOLDER: FOLDER,
    TYPES: TYPES,
    DEFAULT_ACCOUNTS: DEFAULT_ACCOUNTS,
    isTxRecord: isTxRecord,
    accountsOf: accountsOf,
    typeOf: typeOf,
    validate: validate,
    post: post,
    balances: balances,
    netWorth: netWorth,
    byMonth: byMonth,
    spendByAccount: spendByAccount,
    budgetStatus: budgetStatus,
    addPeriod: addPeriod,
    dueInstances: dueInstances,
    REPEATS: REPEATS,
    rupees: rupees,
    money: money,
    toPaise: toPaise
  };
});
