import { test } from "node:test";
import assert from "node:assert/strict";
import { savingsFrom, summarizeSavings, type SavingsTx } from "../src/lib/savings.ts";

let n = 0;
const tx = (occurred_at: string, tx_type: string, amount: number, o: Partial<SavingsTx> = {}): SavingsTx => ({ id: `t${++n}`, workspace_id: "p", occurred_at, amount, tx_type, category: "Dining", direction: ["income", "reimbursement", "transfer_in"].includes(tx_type) ? "credit" : "debit", principal_amount: null, target_workspace_id: null, ...o });
const run = (transactions: SavingsTx[], cash = 0, today = "2026-12-25") =>
  summarizeSavings({ transactions, cash, today, workspaces: [{ id: "p", name: "Personal" }, { id: "m", name: "Marriage" }] });

test("kept is earned less spending, with loan paydown kept", () => {
  const s = run([
    tx("2026-11-01", "income", 1000), tx("2026-11-02", "expense", 300), tx("2026-11-03", "reimbursement", 50),
    tx("2026-11-04", "expense", 200, { workspace_id: "m", principal_amount: 80 }), tx("2026-11-05", "auto", 30),
  ]);
  assert.deepEqual(s.months, [{ month: "2026-11", earned: 1000, spent: 400, loanPaidDown: 80, kept: 600, rate: 60, missing: [] }]);
});

test("spending with no category is reported, as part of what was spent", () => {
  const s = run([tx("2026-11-01", "expense", 300), tx("2026-11-02", "expense", 200, { category: null, principal_amount: 50 }), tx("2026-11-03", "auto", 30, { category: " " }), tx("2026-11-04", "income", 9, { category: null }), tx("2026-12-01", "expense", 7, { category: null })]);
  assert.deepEqual([s.spent, s.unsortedSpending], [480, 180]);
});

test("moves between workspaces, accounts and investments are neither earned nor spent", () => {
  const s = run([
    tx("2026-11-01", "expense", 800, { target_workspace_id: "m" }), tx("2026-11-01", "transfer_in", 800, { workspace_id: "m" }),
    tx("2026-11-02", "transfer", 5), tx("2026-11-03", "asset_buy", 900), tx("2026-11-04", "cc_payment", 700), tx("2026-11-05", "auto", 9, { direction: "credit" }),
  ]);
  assert.deepEqual([s.earned, s.spent, s.kept, s.rate], [0, 0, 0, null]);
});

test("full months of this year only, newest first, naming workspaces with no records", () => {
  const s = run([tx("2025-12-31", "income", 9), tx("2026-01-01", "income", 10), tx("2026-02-01", "income", 20, { workspace_id: "m" }), tx("2026-12-01", "income", 9)]);
  assert.deepEqual(s.months.map((m) => [m.month, m.missing.join()]), [["2026-02", "Personal"], ["2026-01", "Marriage"]]);
  assert.equal(s.earned, 30);
});

test("cash cover uses the last six full months, loan paydown included", () => {
  const rows = ["04", "05", "06", "07", "08", "09", "10", "11"].map((m) => tx(`2026-${m}-01`, "expense", m < "06" ? 9999 : 100, { principal_amount: 40 }));
  const s = run(rows, 250);
  assert.deepEqual([s.outgoPerMonth, s.outgoMonths, s.coverMonths], [100, 6, 2.5]);
  assert.equal(run([], 250).coverMonths, null);
  assert.equal(run(rows, 250, "2026-01-10").months.length, 0);
});

test("January looks back at the year just finished", () => {
  const row = { id: "1", workspace_id: "p", occurred_at: "2026-12-10", amount: 100, direction: "credit", tx_type: "income", category: "Salary", principal_amount: null, target_workspace_id: null };
  assert.equal(run([row], 0, "2027-01-02").earned, 100);
  assert.equal(run([row], 0, "2027-02-02").earned, 0);
});

test("early in a year the average reaches back, and skips an unfinished newest month", () => {
  const rows = ["07", "08", "09", "10", "11", "12"].map((m) => tx(`2026-${m}-05`, "expense", 100, { category: null }));
  const empty = run(rows, 250, "2027-02-14");
  assert.deepEqual([empty.months.length, empty.unsortedSpending, empty.outgoPerMonth, empty.outgoMonths, empty.outgoUnsorted], [0, 0, 100, 6, 600]);
  const twice = [...rows, ...rows];
  const few = run([...twice, tx("2027-01-03", "expense", 900)], 250, "2027-02-14");
  assert.deepEqual([few.spent, few.outgoPerMonth, few.recent[0].month], [900, 200, "2026-12"]);
  // As many records as usual: a cheap month still counts.
  const cheap = run([...twice, tx("2027-01-03", "expense", 1), tx("2027-01-04", "expense", 1)], 250, "2027-02-14");
  assert.equal(cheap.recent[0].month, "2027-01");
});

test("records load from the year on show, or further back when it is new", () => {
  assert.deepEqual(["2026-12-27", "2027-01-03", "2027-02-14"].map(savingsFrom), ["2026-01-01", "2026-01-01", "2026-05-01"]);
});

test("a lower outgo is given only when spending with no category matters", () => {
  const month = (m: string, bills: number) => [tx(`2026-${m}-01`, "expense", 300), tx(`2026-${m}-02`, "expense", bills, { category: null })];
  assert.deepEqual([run([...month("10", 100), ...month("11", 100)]).outgoPerMonth, run([...month("10", 100), ...month("11", 100)]).outgoLow], [400, 300]);
  assert.equal(run([...month("10", 5), ...month("11", 5)]).outgoLow, null);
  assert.equal(run([]).outgoLow, null);
});

test("spending known to be real stays in the lower outgo", () => {
  const bill = tx("2026-11-02", "expense", 100, { category: null });
  const rows = [tx("2026-11-01", "expense", 300), bill, tx("2026-11-03", "expense", 50, { category: null })];
  const s = summarizeSavings({ transactions: rows, cash: 0, today: "2026-12-25", workspaces: [], real: new Set([bill.id]) });
  assert.deepEqual([s.outgoPerMonth, s.outgoLow, s.unsortedSpending], [450, 400, 150]);
});

test("a month not all saved is listed but kept out of the year's totals", () => {
  const rows = [tx("2026-10-01", "income", 100), tx("2026-10-02", "expense", 40), tx("2026-11-02", "expense", 70, { category: null })];
  const s = summarizeSavings({ transactions: rows, cash: 0, today: "2026-12-25", workspaces: [], leaveOut: ["2026-11"] });
  assert.deepEqual([s.months.length, s.counted, s.earned, s.spent, s.kept, s.rate, s.unsortedSpending], [2, 1, 100, 40, 60, 60, 0]);
});

test("a month with nothing from one workspace, between months that have it, is not in the totals", () => {
  const both = (month: string, earned: number) => [tx(`${month}-01`, "income", earned), tx(`${month}-02`, "expense", 10, { workspace_id: "m" })];
  const s = run([...both("2026-04", 100), tx("2026-05-01", "income", 5000), ...both("2026-06", 100), tx("2026-07-01", "income", 100)]);
  assert.deepEqual([s.gaps, s.counted, s.kept, s.months.length], [["2026-05"], 3, 280, 4]); // July may just be the last one so far
});
