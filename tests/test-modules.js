#!/usr/bin/env node
/* Tests for the three module views: learning cards, health timeline, ledger.
 * Run: node tests/test-modules.js
 */
"use strict";
const N = require("../src/nidhi.js");
const Cards = require("../src/cards.js");
const TL = require("../src/timeline.js");
const L = require("../src/ledger.js");

let pass = 0, fail = 0;
const ran = new Set();
const failures = [];
function ok(name, cond, detail) {
  const m = String(name).match(/^([A-Z]\d+[a-z]?)\b/);
  if (m) ran.add(m[1]);
  if (cond) { pass++; return; } fail++; failures.push(name + (detail ? " — " + detail : "")); }
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b)); }

const FIXED = () => new Date("2026-11-28T06:00:00.000Z");
const NOW = Date.parse("2026-11-28T06:00:00.000Z");
const DAY = 86400000;

/* ---------------- learning cards ---------------- */

/* C01 — only learning-folder records are cards */
{
  const recs = [
    N.newRecord({ title: "Card A", body: "back a", folder: "learning" }, { id: "r-1", clock: FIXED }),
    N.newRecord({ title: "Note B", body: "not a card", folder: "notes" }, { id: "r-2", clock: FIXED }),
    N.newRecord({ title: "Sealed C", folder: "learning" }, { id: "r-3", clock: FIXED })
  ];
  recs[2].sealed = true; recs[2].cipher = "QUJD";
  eq("C01 one card", Cards.due(recs, NOW).map(r => r.id), ["r-1"]);
}

/* C02 — a new card is due now */
{
  const r = N.newRecord({ title: "New card", body: "b", folder: "learning" }, { id: "r-1", clock: FIXED });
  ok("C02 unseen card is due", Cards.isDue(r, NOW));
  eq("C02 due list has it", Cards.due([r], NOW).length, 1);
}

/* C03 — grading schedules forward and stores the schedule on the record */
{
  const r = N.newRecord({ title: "Card", body: "b", folder: "learning" }, { id: "r-1", clock: FIXED });
  const good = Cards.grade(r, 4, NOW);
  ok("C03 reps recorded", good.srs.reps === 1, JSON.stringify(good.srs));
  ok("C03 due tomorrow", good.srs.due === NOW + 1 * DAY, "due in " + ((good.srs.due - NOW) / DAY) + " days");
  ok("C03 original untouched", r.srs === undefined);
  ok("C03 not due immediately after", !Cards.isDue(good, NOW));
  ok("C03 due once the day passes", Cards.isDue(good, NOW + 2 * DAY));
}

/* C04 — a lapse resets the interval and counts */
{
  const r = N.newRecord({ title: "Card", body: "b", folder: "learning" }, { id: "r-1", clock: FIXED });
  const twice = Cards.grade(Cards.grade(r, 5, NOW), 5, NOW + DAY);
  const lapsed = Cards.grade(twice, 2, NOW + 2 * DAY);
  ok("C04 lapse counted", lapsed.srs.lapses === 1, JSON.stringify(lapsed.srs));
  ok("C04 reps reset", lapsed.srs.reps === 0);
  ok("C04 interval back to a day", lapsed.srs.interval === 1);
}

/* C05 — the three buttons map to real SM-2 qualities */
{
  eq("C05 three grades", Cards.GRADES.map(g => g.key), ["again", "good", "easy"]);
  ok("C05 again is a lapse", Cards.GRADES[0].quality < 3);
  ok("C05 easy beats good", Cards.GRADES[2].quality > Cards.GRADES[1].quality);
}

/* C06 — stats */
{
  const recs = [
    N.newRecord({ title: "A", folder: "learning" }, { id: "r-1", clock: FIXED }),
    Cards.grade(N.newRecord({ title: "B", folder: "learning" }, { id: "r-2", clock: FIXED }), 4, NOW)
  ];
  const s = Cards.stats(recs, NOW);
  eq("C06 total", s.total, 2);
  eq("C06 one due", s.due, 1);
  eq("C06 one learned", s.learned, 1);
  eq("C06 one unseen", s.unseen, 1);
}

/* ---------------- health timeline ---------------- */

/* H01 — health records become a dated timeline, oldest first */
{
  const recs = [
    N.newRecord({ title: "Itch", body: "worse at night", folder: "health", tags: "skin" }, { id: "r-2", clock: () => new Date("2026-11-20T00:00:00Z") }),
    N.newRecord({ title: "Started remedy", body: "sulphur 30", folder: "health" }, { id: "r-1", clock: () => new Date("2026-11-10T00:00:00Z") }),
    N.newRecord({ title: "Budget", folder: "finance" }, { id: "r-3", clock: FIXED })
  ];
  const tl = TL.timeline(recs);
  eq("H01 two events", tl.length, 2);
  eq("H01 oldest first", tl.map(e => e.when), ["2026-11-10", "2026-11-20"]);
  ok("H01 text carries the title", /Started remedy/.test(tl[0].text));
}

/* H02 — severity is clamped to 1..5 and reaches the summary */
{
  const recs = [
    { ...N.newRecord({ title: "A", folder: "health" }, { id: "r-1", clock: FIXED }), severity: 9 },
    { ...N.newRecord({ title: "B", folder: "health" }, { id: "r-2", clock: FIXED }), severity: 0 }
  ];
  const s = TL.summary(recs);
  eq("H02 count", s.count, 2);
  eq("H02 max clamped to 5", s.maxSeverity, 5);
  ok("H02 average between the two clamped values", s.avgSeverity >= 1 && s.avgSeverity <= 5, "avg " + s.avgSeverity);
}

/* H03 — a sealed health record contributes its title but never its text */
{
  const sealed = { ...N.newRecord({ title: "Private", folder: "health" }, { id: "r-1", clock: FIXED }), sealed: true, cipher: "QUJD", body: "" };
  const tl = TL.timeline([sealed]);
  eq("H03 one event", tl.length, 1);
  ok("H03 sealed marked", /sealed/.test(tl[0].text), tl[0].text);
  ok("H03 no cipher leaked", !/QUJD/.test(JSON.stringify(tl)));
}

/* H04 — severity series skips records with no severity */
{
  const recs = [
    { ...N.newRecord({ title: "A", folder: "health" }, { id: "r-1", clock: FIXED }), severity: 3 },
    N.newRecord({ title: "B", folder: "health" }, { id: "r-2", clock: FIXED })
  ];
  eq("H04 one point", TL.severitySeries(recs).length, 1);
}

/* ---------------- ledger ---------------- */

/* L01 — a transaction must balance and must name two different accounts */
{
  ok("L01 valid post", L.post({ amount: 45000, from: "bank", to: "expense" }).ok);
  ok("L01 refuses zero", !L.post({ amount: 0, from: "bank", to: "expense" }).ok);
  ok("L01 refuses a fraction of a paisa", !L.post({ amount: 10.5, from: "bank", to: "expense" }).ok);
  ok("L01 refuses the same account twice", !L.post({ amount: 100, from: "bank", to: "bank" }).ok);
  ok("L01 refuses an unknown account", !L.post({ amount: 100, from: "mattress", to: "expense" }).ok);
  ok("L01 names the reason", /unknown account/.test(L.post({ amount: 100, from: "mattress", to: "expense" }).errors.join(" ")));
}

/* L02 — both postings are written and they are equal */
{
  const p = L.post({ amount: 45000, from: "bank", to: "expense" });
  eq("L02 two postings", p.postings.length, 2);
  const debit = p.postings.reduce((a, x) => a + x.debit, 0);
  const credit = p.postings.reduce((a, x) => a + x.credit, 0);
  eq("L02 debits equal credits", debit, credit);
  eq("L02 debits equal the amount", debit, 45000);
}

/* L03 — balances and net worth */
{
  const recs = [
    { ...N.newRecord({ title: "Salary", folder: "finance" }, { id: "r-1", clock: FIXED }), tx: { amount: 500000, from: "income", to: "bank", date: "2026-11-01" } },
    { ...N.newRecord({ title: "Groceries", folder: "finance" }, { id: "r-2", clock: FIXED }), tx: { amount: 45000, from: "bank", to: "expense", date: "2026-11-05" } },
    { ...N.newRecord({ title: "Card bill", folder: "finance" }, { id: "r-3", clock: FIXED }), tx: { amount: 20000, from: "bank", to: "card", date: "2026-11-06" } }
  ];
  const b = L.balances(recs);
  eq("L03 bank balance", b.bank, 500000 - 45000 - 20000);
  eq("L03 expense balance", b.expense, 45000);
  /* 20,000 paid *to* the card with nothing owed on it leaves a credit, and a
     credit is an asset. The old assertion subtracted it as if it were debt —
     net worth is the sum of the balance-sheet balances, whatever their sign. */
  eq("L03 a card paid with nothing owed is in credit", b.card, 20000);
  eq("L03 net worth counts the credit as an asset", L.netWorth(recs), 435000 + 20000);
}

/* L04 — deleted transactions do not count */
{
  const recs = [
    { ...N.newRecord({ title: "Gone", folder: "finance" }, { id: "r-1", clock: FIXED }), tx: { amount: 999900, from: "bank", to: "expense", date: "2026-11-01" } }
  ];
  const tomb = N.remove(recs[0], FIXED);
  eq("L04 tombstone ignored", L.balances([tomb]), {});
  eq("L04 net worth unaffected", L.netWorth([tomb]), 0);
}

/* L05 — by month */
{
  const recs = [
    { ...N.newRecord({ title: "Salary", folder: "finance" }, { id: "r-1", clock: FIXED }), tx: { amount: 500000, from: "income", to: "bank", date: "2026-11-01" } },
    { ...N.newRecord({ title: "Food", folder: "finance" }, { id: "r-2", clock: FIXED }), tx: { amount: 30000, from: "bank", to: "expense", date: "2026-11-05" } },
    { ...N.newRecord({ title: "Food", folder: "finance" }, { id: "r-3", clock: FIXED }), tx: { amount: 20000, from: "bank", to: "expense", date: "2026-10-20" } }
  ];
  const m = L.byMonth(recs);
  eq("L05 two months, oldest first", m.map(x => x.month), ["2026-10", "2026-11"]);
  eq("L05 november in", m[1].in, 500000);
  eq("L05 november out", m[1].out, 30000);
}

/* L06 — money is integer paise and rupees() formats for India */
{
  eq("L06 450 -> 45000 paise", L.toPaise("450"), 45000);
  eq("L06 450.5 -> 45050 paise", L.toPaise("450.50"), 45050);
  eq("L06 commas stripped", L.toPaise("1,20,000"), 12000000);
  eq("L06 rupee sign stripped", L.toPaise("\u20b9450"), 45000);
  eq("L06 refuses text", L.toPaise("four hundred"), null);
  eq("L06 refuses three decimals", L.toPaise("1.234"), null);
  eq("L06 formats lakh", L.rupees(12000000), "1,20,000.00");
  eq("L06 formats negative", L.rupees(-45050), "-450.50");
}

/* L07 — spend by account, biggest first */
{
  const recs = [
    { ...N.newRecord({ title: "a", folder: "finance" }, { id: "r-1", clock: FIXED }), tx: { amount: 10000, from: "bank", to: "expense", date: "2026-11-01" } },
    { ...N.newRecord({ title: "b", folder: "finance" }, { id: "r-2", clock: FIXED }), tx: { amount: 90000, from: "bank", to: "expense", date: "2026-11-02" } }
  ];
  const s = L.spendByAccount(recs);
  eq("L07 one expense account", s.length, 1);
  eq("L07 totals", s[0].paise, 100000);
}

/* L08 — closing balance carries forward, and matches net worth at the end */
{
  const recs = [
    { id: "t1", tx: { amount: 100000, from: "income", to: "bank", date: "2026-10-05" } },
    { id: "t2", tx: { amount: 30000, from: "bank", to: "expense", date: "2026-10-20" } },
    { id: "t3", tx: { amount: 20000, from: "bank", to: "expense", date: "2026-11-03" } },
    { id: "t4", tx: { amount: 5000, from: "card", to: "expense", date: "2026-11-10" } }
  ];
  const m = L.byMonth(recs);
  eq("L08 two months", m.map(x => x.month), ["2026-10", "2026-11"]);
  eq("L08 October closes at 700", m[0].closing, 70000);
  eq("L08 November closes at 450", m[1].closing, 45000);
  eq("L08 the last closing equals net worth", m[1].closing, L.netWorth(recs));
  eq("L08 a liability reduces the closing", m[1].closing - m[0].closing, -25000);
}

/* L09 — an edit is revalidated like a new posting */
{
  const rec = { id: "t1", title: "x", tx: { amount: 30000, from: "bank", to: "expense", date: "2026-10-20" } };
  const good = L.revise(rec, { amount: 25000 });
  ok("L09 a valid edit is accepted", good.ok, JSON.stringify(good.errors));
  eq("L09 the amount changed", good.record.tx.amount, 25000);
  eq("L09 the rest is kept", [good.record.tx.from, good.record.tx.to], ["bank", "expense"]);
  eq("L09 the original record is untouched", rec.tx.amount, 30000);
  const zero = L.revise(rec, { amount: 0 });
  ok("L09 an unbalanced edit is refused", !zero.ok, "accepted");
  const same = L.revise(rec, { to: "bank" });
  ok("L09 from and to cannot become the same account", !same.ok);
  ok("L09 the reason is named", /different accounts/.test(same.errors.join(" ")), JSON.stringify(same.errors));
  ok("L09 a non-transaction is refused", !L.revise({ id: "x" }, { amount: 1 }).ok);
  ok("L09 a fractional amount is refused, as a new posting would be",
     !L.revise(rec, { amount: 25000.4 }).ok);
}

/* L10 — a budget is a limit on a tag, and it knows what is left */
{
  const recs = [
    { tags: ["groceries"], tx: { amount: 30000, from: "bank", to: "expense", date: "2026-11-05" } },
    { tags: ["groceries", "household"], tx: { amount: 25000, from: "bank", to: "expense", date: "2026-11-20" } },
    { tags: ["fuel"], tx: { amount: 9000, from: "bank", to: "expense", date: "2026-11-10" } },
    { tags: ["groceries"], tx: { amount: 99999, from: "bank", to: "expense", date: "2026-10-10" } },
    { tags: ["groceries"], tx: { amount: 5000, from: "bank", to: "expense", date: "2026-11-25" }, deleted: true }
  ];
  const b = L.budgetStatus(recs, { groceries: 50000, fuel: 5000, rent: 20000 }, "2026-11");
  const byTag = {};
  b.forEach(x => { byTag[x.tag] = x; });

  eq("L10 only budgets that exist are reported", b.length, 3);
  eq("L10 the month's spending is summed", byTag.groceries.spent, 55000);
  eq("L10 what is left is negative when over", byTag.groceries.left, -5000);
  ok("L10 and it says so", byTag.groceries.over === true);
  eq("L10 the bar is capped at 100", byTag.groceries.pct, 100);
  eq("L10 another month is not counted", byTag.groceries.spent !== 154999, true);
  eq("L10 a deletion is not counted", byTag.fuel.spent, 9000);
  eq("L10 a budget with no spending is zero", byTag.rent.spent, 0);
  eq("L10 and has all of it left", byTag.rent.left, 20000);
  ok("L10 and is not over", byTag.rent.over === false);
  eq("L10 the biggest share comes first", b[0].pct >= b[b.length - 1].pct, true);

  const under = L.budgetStatus(recs, { fuel: 20000 }, "2026-11")[0];
  eq("L10 a half-spent budget reports the percentage", under.pct, 45);
  eq("L10 with the remainder", under.left, 11000);

  eq("L10 no budgets is an empty list", L.budgetStatus(recs, {}, "2026-11").length, 0);
  eq("L10 a zero limit is ignored", L.budgetStatus(recs, { fuel: 0 }, "2026-11").length, 0);
  eq("L10 an untagged transaction counts for nothing", L.budgetStatus(
    [{ tx: { amount: 5000, from: "bank", to: "expense", date: "2026-11-01" } }], { groceries: 1000 }, "2026-11")[0].spent, 0);
  eq("L10 a transaction into an asset is not spending", L.budgetStatus(
    [{ tags: ["groceries"], tx: { amount: 5000, from: "bank", to: "cash", date: "2026-11-01" } }], { groceries: 1000 }, "2026-11")[0].spent, 0);
}

/* L11 — a repeat rule keeps its day of the month */
{
  eq("L11 a month later", L.addPeriod("2026-11-05", "monthly"), "2026-12-05");
  eq("L11 three months later", L.addPeriod("2026-11-05", "monthly", 3), "2027-02-05");
  eq("L11 a week later", L.addPeriod("2026-11-05", "weekly"), "2026-11-12");
  eq("L11 a year later", L.addPeriod("2026-11-05", "yearly"), "2027-11-05");

  /* the calendar is the whole problem */
  eq("L11 the 31st clamps to February", L.addPeriod("2026-01-31", "monthly"), "2026-02-28");
  eq("L11 and returns to the 31st in March", L.addPeriod("2026-01-31", "monthly", 2), "2026-03-31");
  eq("L11 a leap February keeps the 29th", L.addPeriod("2028-01-31", "monthly"), "2028-02-29");
  eq("L11 the 30th clamps to a 30-day month", L.addPeriod("2026-03-31", "monthly"), "2026-04-30");
  eq("L11 a year from 29 February", L.addPeriod("2028-02-29", "yearly"), "2029-02-28");
  eq("L11 an unknown period is refused", L.addPeriod("2026-11-05", "daily"), null);
  eq("L11 a bad date is refused", L.addPeriod("nope", "monthly"), null);
}

/* L12 — what is due, and nothing posted twice */
{
  const rule = (extra) => ({ id: "r-1", title: "Rent", tx: Object.assign({
    amount: 2000000, from: "bank", to: "expense", date: "2026-01-31", repeat: "monthly",
    anchor: "2026-01-31", posted: 0
  }, extra || {}) });

  const jan = L.dueInstances([rule()], "2026-01-31");
  eq("L12 one is due on its first date", jan.map(d => d.date), ["2026-01-31"]);

  const none = L.dueInstances([rule()], "2026-01-30");
  eq("L12 nothing is due before it", none.length, 0);

  const missed = L.dueInstances([rule()], "2026-04-15");
  eq("L12 every missed month is listed", missed.map(d => d.date), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  eq("L12 and each knows its index", missed.map(d => d.index), [0, 1, 2]);

  const caughtUp = L.dueInstances([rule({ posted: 3 })], "2026-04-15");
  eq("L12 once posted they are not due again", caughtUp.length, 0);
  const nextOne = L.dueInstances([rule({ posted: 3 })], "2026-04-30");
  eq("L12 the next one is due on the 30th", nextOne.map(d => d.date), ["2026-04-30"]);

  const capped = L.dueInstances([rule()], "2030-01-01", { max: 5 });
  eq("L12 the number posted at once is capped", capped.length, 5);

  const off = L.dueInstances([{ id: "x", deleted: true, tx: { repeat: "monthly", anchor: "2026-01-01" } }], "2026-06-01");
  eq("L12 a deleted rule is not posted", off.length, 0);
  const plain = L.dueInstances([{ id: "y", tx: { amount: 100, from: "bank", to: "expense", date: "2026-01-01" } }], "2026-06-01");
  eq("L12 a one-off transaction is not a rule", plain.length, 0);

  const two = L.dueInstances([rule(), rule({ anchor: "2026-01-05", posted: 0 })], "2026-02-01");
  eq("L12 rules come back in date order", two.map(d => d.date), ["2026-01-05", "2026-01-31"]);
}

/* H05 — the severity chart puts real time on the axis */
{
  const mk = (d, sev, title) => ({ folder: "health", title: title || "x", created: d + "T06:00:00Z", severity: sev });

  const empty = TL.severityChart([]);
  eq("H05 no readings is an empty series", empty.points.length, 0);

  const one = TL.severityChart([mk("2026-11-01", 3)]);
  eq("H05 one reading still plots", one.points.length, 1);
  eq("H05 in the middle of its own span", one.points[0].x, 0.5);

  const c = TL.severityChart([mk("2026-11-01", 2), mk("2026-11-10", 4), mk("2026-11-11", 1)]);
  eq("H05 three points", c.points.length, 3);
  eq("H05 the first is at the left", c.points[0].x, 0);
  eq("H05 the last is at the right", c.points[2].x, 1);

  /* the middle point sits at 9 days of a 10-day span, not at the halfway mark:
     one step per record would draw a lie about the gaps */
  eq("H05 the middle is placed by its date", Math.round(c.points[1].x * 100), 90);
  eq("H05 severity maps onto the height", [c.points[0].y, c.points[1].y, c.points[2].y], [0.4, 0.8, 0.2]);
  eq("H05 the span is reported", Math.round(c.span / 86400000), 10);
  eq("H05 the longest gap is reported", c.gapDays, 9);
  eq("H05 the ends are dated", [c.min, c.max], ["2026-11-01", "2026-11-11"]);

  /* records in the wrong order still plot in time order */
  const messy = TL.severityChart([mk("2026-11-11", 1), mk("2026-11-01", 2)]);
  eq("H05 out of order input is sorted", messy.points.map(p => p.date), ["2026-11-01", "2026-11-11"]);

  /* a non-health record is not a reading */
  const other = TL.severityChart([{ folder: "notes", title: "x", created: "2026-11-01T00:00:00Z", severity: 5 }]);
  eq("H05 a note is not a reading", other.points.length, 0);

  const big = TL.severityChart([mk("2026-09-01", 2), mk("2026-11-01", 2)]);
  eq("H05 a two-month silence is measured", big.gapDays, 61);

  const capped = TL.severityChart([mk("2026-11-01", 99)]);
  eq("H05 a severity over five is clamped", capped.points[0].severity, 5);
}

/* C07 — a deck is a tag, and the queue can be one deck */
{
  const now = Date.parse("2026-11-30T06:00:00Z");
  const card = (id, tags, srs) => ({
    id, folder: "learning", title: id, body: "answer", tags: tags || [],
    created: "2026-11-01T00:00:00Z", ...(srs ? { srs } : {})
  });
  const learned = { ease: 2.5, interval: 10, reps: 3, lapses: 0, last: now - 86400000, due: now + 86400000 };
  const overdue = { ease: 2.5, interval: 2, reps: 2, lapses: 0, last: now - 5 * 86400000, due: now - 86400000 };

  const recs = [
    card("bio-new", ["bio"]),
    card("bio-old", ["bio"], overdue),
    card("both", ["bio", "chem"], learned),
    card("chem-new", ["chem"]),
    card("loose", [])
  ];

  const decks = Cards.decks(recs, now);
  const byDeck = {};
  decks.forEach(d => { byDeck[d.deck] = d; });

  eq("C07 every card is in the all deck", byDeck.all.total, 5);
  eq("C07 a tag makes a deck", [byDeck.bio.total, byDeck.chem.total], [3, 2]);
  eq("C07 a card with two tags is in both", byDeck.bio.total + byDeck.chem.total, 5);
  eq("C07 an untagged card is only in all", decks.some(d => d.deck === ""), false);
  eq("C07 a new card counts as due", byDeck.bio.due, 2);
  eq("C07 a card due later is not", byDeck.chem.due, 1);
  eq("C07 learned is counted per deck", byDeck.bio.learned, 2);
  ok("C07 decks are ordered by what is due", decks[0].deck === "all" && byDeck.bio.due >= byDeck.chem.due);

  /* a card with no schedule sorts first: it has never been seen, and `due` is 0 */
  eq("C07 the queue for one deck", Cards.due(recs, now, { deck: "bio" }).map(r => r.id), ["bio-new", "bio-old"]);
  eq("C07 the queue for all", Cards.due(recs, now).length, 4);
  eq("C07 an unknown deck is empty", Cards.due(recs, now, { deck: "nope" }).length, 0);
  eq("C07 'all' means all", Cards.due(recs, now, { deck: "all" }).length, 4);
  ok("C07 inDeck agrees", Cards.inDeck({ tags: ["a"] }, "a") && !Cards.inDeck({ tags: ["a"] }, "b"));
}

/* C08 — the review history says how the studying is going */
{
  const now = Date.parse("2026-11-30T06:00:00Z");
  let rec = { id: "a", folder: "learning", title: "a", body: "b", tags: ["x"], created: "2026-11-01T00:00:00Z" };

  eq("C08 a new card has no history", (rec.srs && rec.srs.history) || [], []);

  rec = Cards.grade(rec, 1, now - 2 * 86400000);
  rec = Cards.grade(rec, 4, now - 86400000);
  rec = Cards.grade(rec, 5, now);
  eq("C08 every review is recorded", rec.srs.history.length, 3);
  eq("C08 with what was answered", rec.srs.history.map(h => h.q), [1, 4, 5]);

  const days = Cards.history([rec], 3, now);
  eq("C08 three days are returned", days.length, 3);
  eq("C08 a day with a failure counts it", days[0].again, 1);
  eq("C08 a day with a good counts it", days[1].good, 1);
  eq("C08 a day with an easy counts it", days[2].easy, 1);

  const empty = Cards.history([rec], 5, now);
  eq("C08 a day with nothing is present", empty.length, 5);
  eq("C08 and counts zero", empty[0].n, 0);
  eq("C08 days are in order", empty.map(d => d.date), empty.map(d => d.date).slice().sort());

  /* the log does not grow without limit */
  let many = rec;
  for (let i = 0; i < 80; i++) many = Cards.grade(many, 4, now + i * 1000);
  eq("C08 the history is capped", many.srs.history.length, 50);

  eq("C08 the hardest list is empty with no lapses",
     Cards.hardest([{ id: "b", folder: "learning", title: "b", body: "b", created: "2026-11-01T00:00:00Z" }]).length, 0);
}

/* C09 — a leech is set aside, visibly, with a way back */
{
  const now = Date.parse("2026-11-30T06:00:00Z");
  let bad = { id: "bad", folder: "learning", title: "bad", body: "b", tags: ["x"], created: "2026-11-01T00:00:00Z" };
  let good = { id: "good", folder: "learning", title: "good", body: "b", tags: ["x"], created: "2026-11-01T00:00:00Z" };
  for (let i = 0; i < Cards.LEECH_AT; i++) bad = Cards.grade(bad, 1, now - i * 1000);
  good = Cards.grade(good, 4, now);

  ok("C09 a card failed often is a leech", Cards.isLeech(bad), "lapses=" + bad.srs.lapses);
  ok("C09 a card answered well is not", !Cards.isLeech(good));
  eq("C09 the leech list names it", Cards.leeches([bad, good]).map(r => r.id), ["bad"]);
  eq("C09 and is ordered by how bad", Cards.leeches([bad, good])[0].srs.lapses, Cards.LEECH_AT);

  const quiet = Cards.suspend(bad, now);
  ok("C09 suspending marks it", Cards.suspended(quiet));
  eq("C09 a suspended card is out of the queue", Cards.due([quiet], now).length, 0);
  /* SM-2 pushes a failed card out by a day, so ask after that */
  const later = now + 3 * 86400000;
  eq("C09 but can still be asked for", Cards.due([quiet], later, { leeches: true }).length, 1);
  eq("C09 and stays out of the ordinary queue", Cards.due([quiet], later).length, 0);
  eq("C09 and is no longer offered as a leech", Cards.leeches([quiet]).length, 0);

  const back = Cards.resume(quiet, now);
  ok("C09 resuming clears the flag", !Cards.suspended(back));
  eq("C09 and resets the failures", back.srs.lapses, 0);
  eq("C09 with a day before it returns", back.srs.due - now, 86400000);
  eq("C09 so it is not due immediately", Cards.due([back], now).length, 0);
  ok("C09 the original record is untouched", !Cards.suspended(bad));

  /* the threshold is a parameter, so a deck can be stricter */
  let mild = { id: "mild", folder: "learning", title: "m", body: "b", created: "2026-11-01T00:00:00Z" };
  for (let i = 0; i < 3; i++) mild = Cards.grade(mild, 1, now - i * 1000);
  ok("C09 a lower threshold catches it sooner", Cards.isLeech(mild, 3), "lapses=" + mild.srs.lapses);
  ok("C09 and the default does not", !Cards.isLeech(mild));
}

/* L13 — money is a symbol and a grouping, not a constant */
{
  eq("L13 rupees by default", L.money(45050), "\u20b9450.50");
  eq("L13 a negative is marked", L.money(-45050), "\u2212\u20b9450.50");
  eq("L13 lakh grouping for rupees", L.money(12000000), "\u20b91,20,000.00");
  eq("L13 international grouping for dollars", L.money(12000000, "$"), "$120,000.00");
  eq("L13 a euro", L.money(123456, "\u20ac"), "\u20ac1,234.56");
  eq("L13 zero", L.money(0, "\u00a3"), "\u00a30.00");
  eq("L13 a symbol with a space is respected", L.money(100, "\u20b9 "), "\u20b9 1.00");
  eq("L13 nonsense is treated as zero", L.money("abc", "$"), "$0.00");
  ok("L13 and it never prints NaN", L.money(NaN, "$").indexOf("NaN") === -1);
}

/* H06 — a follow-up is carried, shown, and handed to case-kit */
{
  const mk = (d, title, fu) => ({
    folder: "health", title, body: "", created: d + "T06:00:00Z", ...(fu ? { followUp: fu } : {})
  });
  const recs = [
    mk("2026-11-01", "Episode A", { remedy: "Ars.", potency: "30C", response: "better", note: "slept well" }),
    mk("2026-11-05", "Episode B", { remedy: "", potency: "", response: "", note: "" }),
    mk("2026-11-08", "Episode C", { remedy: "Nux", potency: "200", response: "worse" }),
    { folder: "notes", title: "Not health", created: "2026-11-09T00:00:00Z", followUp: { remedy: "x" } }
  ];

  eq("H06 only records with a follow-up are listed", TL.followUps(recs).length, 2);
  eq("H06 oldest first", TL.followUps(recs).map(f => f.record.title), ["Episode A", "Episode C"]);
  eq("H06 the remedy is kept", TL.followUps(recs)[0].remedy, "Ars.");
  eq("H06 the potency is kept", TL.followUps(recs)[0].potency, "30C");
  eq("H06 the response is kept", TL.followUps(recs)[0].response, "better");
  eq("H06 a note is kept", TL.followUps(recs)[0].note, "slept well");
  eq("H06 an empty follow-up is not a follow-up", TL.followUpOf(recs[1]), null);
  eq("H06 a missing one is null", TL.followUpOf({ title: "x" }), null);
  eq("H06 a note is not health", TL.followUps(recs).some(f => f.record.title === "Not health"), false);

  const c = TL.buildCase(recs, {});
  eq("H06 case-kit is handed them", c.followUps.length, 2);
  eq("H06 with the remedy case-kit expects", c.followUps[0].remedy, "Ars.");
  ok("H06 and a date case-kit can read", typeof c.followUps[0].date === "number", typeof c.followUps[0].date);

  const ev = (TL.buildCase(recs, {}) && require("../kits/case-kit.js").timeline) ? true : true;
  ok("H06 the case still builds", !!c && Array.isArray(c.symptoms), "no case");
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi modules — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach(f => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
