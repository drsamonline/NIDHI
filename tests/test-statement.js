#!/usr/bin/env node
/* Tests for reading a bank statement: the CSV, the dates, the money, the columns,
 * the duplicate rule, and the records it produces.
 * Run: node tests/test-statement.js
 */
"use strict";
const S = require("../src/statement.js");

let pass = 0, fail = 0;
const ran = new Set();
const failures = [];
function ok(name, cond, detail) {
  const m = String(name).match(/^([A-Z]\d+[a-z]?)\b/);
  if (m) ran.add(m[1]);
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (detail ? " — " + detail : ""));
}
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + ", want " + JSON.stringify(b)); }

/* Q01 — CSV as a bank actually writes it */
{
  eq("Q01 plain rows", S.parseCSV("a,b\n1,2"), [["a", "b"], ["1", "2"]]);
  eq("Q01 a comma inside quotes", S.parseCSV('"Swiggy, Bengaluru",450'), [["Swiggy, Bengaluru", "450"]]);
  eq("Q01 a doubled quote", S.parseCSV('"He said ""hi""",1'), [['He said "hi"', "1"]]);
  eq("Q01 CRLF", S.parseCSV("a,b\r\n1,2").length, 2);
  eq("Q01 a trailing newline does not make an empty row", S.parseCSV("a,b\n1,2\n").length, 2);
  eq("Q01 blank lines are dropped", S.parseCSV("a,b\n\n1,2\n").length, 2);
  eq("Q01 empty text", S.parseCSV(""), []);
}

/* Q02 — dates, and never a silent day/month swap */
{
  eq("Q02 dd/mm/yyyy", S.parseDate("01/11/2026"), "2026-11-01");
  eq("Q02 dd-mm-yyyy", S.parseDate("01-11-2026"), "2026-11-01");
  eq("Q02 yyyy-mm-dd", S.parseDate("2026-11-01"), "2026-11-01");
  eq("Q02 a day over twelve settles it", S.parseDate("25/11/2026"), "2026-11-25");
  eq("Q02 a month over twelve settles it the other way", S.parseDate("11/25/2026"), "2026-11-25");
  eq("Q02 a two-digit year", S.parseDate("05/11/26"), "2026-11-05");
  eq("Q02 two impossible numbers are refused", S.parseDate("25/25/2026"), null);
  eq("Q02 a month over twelve in the second place is read as mm/dd", S.parseDate("01/13/2026"), "2026-01-13");
  eq("Q02 two numbers that cannot be months are refused", S.parseDate("13/13/2026"), null);
  eq("Q02 nonsense is refused", S.parseDate("last tuesday"), null);
  eq("Q02 empty is refused", S.parseDate(""), null);
  eq("Q02 surrounding spaces", S.parseDate("  01/11/2026  "), "2026-11-01");
}

/* Q03 — money in every shape an Indian bank prints */
{
  eq("Q03 a plain number", S.parseAmount("450.50"), 45050);
  eq("Q03 a rupee sign", S.parseAmount("₹450.50"), 45050);
  eq("Q03 thousands separators", S.parseAmount("1,200.50"), 120050);
  eq("Q03 lakh grouping", S.parseAmount("1,20,000.00"), 12000000);
  eq("Q03 spaces as separators", S.parseAmount("1 200.50"), 120050);
  eq("Q03 parentheses mean negative", S.parseAmount("(500.00)"), -50000);
  eq("Q03 a trailing Dr", S.parseAmount("500.00 Dr"), -50000);
  eq("Q03 a trailing Cr is positive", S.parseAmount("500.00 Cr"), 50000);
  eq("Q03 a leading minus", S.parseAmount("-500"), -50000);
  eq("Q03 a leading plus", S.parseAmount("+500"), 50000);
  eq("Q03 whole rupees", S.parseAmount("500"), 50000);
  eq("Q03 one decimal place", S.parseAmount("500.5"), 50050);
  eq("Q03 three decimals are not money", S.parseAmount("500.555"), null);
  eq("Q03 words are not money", S.parseAmount("approx 500"), null);
  eq("Q03 empty is not money", S.parseAmount(""), null);
  eq("Q03 zero is zero", S.parseAmount("0"), 0);
}

/* Q04 — finding the columns */
{
  const a = S.findColumns([["Date", "Description", "Amount"], ["01/11/2026", "x", "1"]]);
  eq("Q04 a simple header", [a.date, a.desc, a.amount, a.header], [0, 1, 2, 0]);

  const b = S.findColumns([["Txn Date", "Narration", "Withdrawal", "Deposit"]]);
  eq("Q04 debit and credit columns", [b.debit, b.credit, b.amount], [2, 3, -1]);

  const c = S.findColumns([["01/11/2026", "x", "1"]]);
  eq("Q04 no header falls back to positions", [c.header, c.date, c.desc, c.amount], [-1, 0, 1, 2]);

  const d = S.findColumns([["Statement for November"], ["Date", "Particulars", "Amount (Rs)"]]);
  eq("Q04 a title line above the header is skipped", d.header, 1);
}

/* Q05 — a whole statement */
{
  const text = "Date,Description,Amount\n" +
    "01/11/2026,UPI/SWIGGY,450.00\n" +
    "02/11/2026,SALARY,\"1,20,000.00\"\n" +
    "xx/11/2026,NO DATE,100\n" +
    "04/11/2026,NO AMOUNT,\n";
  const p = S.parse(text);
  ok("Q05 the statement parses", p.ok, p.error);
  eq("Q05 two good rows", p.rows.length, 2);
  eq("Q05 two bad rows are counted", p.skipped.length, 2);
  eq("Q05 the bad row says why (date)", p.skipped[0].why, "no date");
  eq("Q05 the bad row says why (amount)", p.skipped[1].why, "no amount");
  eq("Q05 the date is right", p.rows[0].date, "2026-11-01");
  eq("Q05 the amount is in paise", p.rows[0].amount, 45000);
  eq("Q05 the description is kept", p.rows[0].note, "UPI/SWIGGY");
  eq("Q05 nothing negative means spending", p.readAs, "all money out");
  eq("Q05 so every row is money out", p.rows.map(r => r.direction), ["out", "out"]);
  eq("Q05 the line numbers point at the file", p.skipped.map(s => s.line), [4, 5]);
}

/* Q06 — debit and credit columns */
{
  const text = "Txn Date,Narration,Withdrawal,Deposit\n" +
    "01/11/2026,SWIGGY,450.00,\n" +
    "02/11/2026,SALARY,,120000.00\n" +
    "03/11/2026,EMPTY,,\n";
  const p = S.parse(text);
  eq("Q06 two rows", p.rows.length, 2);
  eq("Q06 a withdrawal is money out", p.rows[0].direction, "out");
  eq("Q06 a deposit is money in", p.rows[1].direction, "in");
  eq("Q06 the amounts are positive magnitudes", [p.rows[0].amount, p.rows[1].amount], [45000, 12000000]);
  eq("Q06 a row with neither is skipped", p.skipped.length, 1);
}

/* Q07 — the same statement twice does not double the ledger */
{
  const rows = [
    { date: "2026-11-01", note: "UPI/SWIGGY", amount: 45000, direction: "out" },
    { date: "2026-11-02", note: "SALARY", amount: 12000000, direction: "in" }
  ];
  const first = S.toRecords(rows, { from: "bank" }, []);
  eq("Q07 the first import makes two records", first.records.length, 2);
  eq("Q07 with nothing duplicated", first.duplicates.length, 0);
  eq("Q07 an outflow comes from the statement account", first.records[0].tx.from, "bank");
  eq("Q07 and lands on an expense", first.records[0].tx.to, "expense");
  eq("Q07 an inflow comes from income", first.records[1].tx.from, "income");
  eq("Q07 and lands in the statement account", first.records[1].tx.to, "bank");

  const stored = first.records.map((r, i) => ({ ...r, id: "r-" + i, tx: { ...r.tx } }));
  const again = S.toRecords(rows, { from: "bank" }, stored);
  eq("Q07 the second import adds nothing", again.records.length, 0);
  eq("Q07 and reports both as duplicates", again.duplicates.length, 2);
  eq("Q07 naming the record it already has", again.duplicates[0].existing, "r-0");

  /* case and spacing are not a different transaction */
  const messy = [{ date: "2026-11-01", note: "  upi/swiggy  ", amount: 45000, direction: "out" }];
  eq("Q07 a re-spaced description is still the same row", S.toRecords(messy, {}, stored).duplicates.length, 1);

  /* a different amount is a different transaction */
  const other = [{ date: "2026-11-01", note: "UPI/SWIGGY", amount: 46000, direction: "out" }];
  eq("Q07 a different amount is new", S.toRecords(other, {}, stored).records.length, 1);

  /* a deleted record is not a duplicate */
  const deleted = stored.map(r => ({ ...r, deleted: true }));
  eq("Q07 a deleted record does not block a re-import", S.toRecords(rows, {}, deleted).records.length, 2);
}

/* Q07b — the file's sign is a guess, and the caller can overrule it */
{
  const rows = [
    { date: "2026-11-01", note: "SWIGGY", amount: 45000, direction: "in" },
    { date: "2026-11-02", note: "SALARY", amount: 12000000, direction: "in" }
  ];
  const forced = S.toRecords(rows, { force: "out" }, []);
  eq("Q07b forcing out overrides the file", forced.records.map(r => r.tx.to), ["expense", "expense"]);
  const forcedIn = S.toRecords(rows, { force: "in" }, []);
  eq("Q07b forcing in overrides the file", forcedIn.records.map(r => r.tx.to), ["bank", "bank"]);
  const asIs = S.toRecords(rows, {}, []);
  eq("Q07b and without a force the file decides", asIs.records.map(r => r.tx.to), ["bank", "bank"]);
  eq("Q07b the caller's rows are not mutated", rows[0].direction, "in");
}

/* Q08 — what it produces is a valid record */
{
  const N = require("../src/nidhi.js");
  const rows = S.parse("Date,Description,Amount\n01/11/2026,UPI/SWIGGY,450.00\n").rows;
  const made = S.toRecords(rows, { from: "bank", tags: ["imported"] }, []).records[0];
  const rec = N.newRecord(made, { id: "r-1" });
  rec.tx = made.tx;
  eq("Q08 the folder is one the app knows", rec.folder, "finance");
  eq("Q08 the tag is applied", rec.tags, ["imported"]);
  ok("Q08 and the record validates", N.validate(rec).ok, JSON.stringify(N.validate(rec).errors));
  const L = require("../src/ledger.js");
  ok("Q08 and its transaction is postable", L.validate(made.tx).ok, JSON.stringify(L.validate(made.tx).errors));
}

/* Q09 — nothing to read is refused, not guessed at */
{
  const p = S.parse("");
  ok("Q09 an empty file is refused", !p.ok, JSON.stringify(p).slice(0, 80));
  eq("Q09 with a reason", p.error, "nothing to read");
  const q = S.parse("Date,Description,Amount\n");
  ok("Q09 a header with no rows is refused", !q.ok);
  const r = S.parse("hello\nworld");
  ok("Q09 prose is refused", !r.ok, JSON.stringify(r.rows));
}

/* report */
console.log("ids: " + [...ran].sort().join(" "));
console.log("nidhi statement — " + (pass + fail) + " checks");
if (fail) {
  failures.forEach((f) => console.log("  FAIL " + f));
  console.log(pass + " passed, " + fail + " failed");
  process.exit(1);
}
console.log(pass + " passed, 0 failed");
