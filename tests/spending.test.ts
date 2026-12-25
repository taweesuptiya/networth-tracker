import { test } from "node:test";
import assert from "node:assert/strict";
import { fullMonths, lateStarts, spendAmount, summarizeSpending, type SpendTx } from "../src/lib/spending.ts";
import { aggregateMonthly, normalizeCategory } from "../src/lib/tx-rules.ts";

let n = 0;
const tx = (o: Partial<SpendTx>): SpendTx => ({
  id: `t${++n}`, workspace_id: "p", occurred_at: "2026-11-10", description: "x", amount: 100, direction: "debit",
  tx_type: "expense", category: "Dining", principal_amount: null, target_workspace_id: null, ...o,
});
const run = (transactions: SpendTx[], o: { months?: number; household?: boolean; today?: string } = {}) =>
  summarizeSpending({ transactions, aliases: [{ workspace_id: "p", alias: "Coffee", category: "Dining" }], today: o.today ?? "2026-12-25", months: o.months ?? 3, household: o.household ?? false, normalize: normalizeCategory });

test("full months leave out the current month and cross the year", () => {
  assert.deepEqual(fullMonths("2026-12-25", 3), { start: "2026-09-01", end: "2026-11-30", months: ["2026-09", "2026-10", "2026-11"] });
  assert.deepEqual(fullMonths("2026-12-25", 3, 3).months, ["2026-06", "2026-07", "2026-08"]);
  assert.deepEqual(fullMonths("2027-02-01", 3), { start: "2026-11-01", end: "2027-01-31", months: ["2026-11", "2026-12", "2027-01"] });
  assert.equal(fullMonths("2028-03-31", 1).end, "2028-02-29");
});

test("spending is counted as the monthly totals count it", () => {
  const rows = [
    tx({ amount: 1000 }), tx({ amount: 65000, principal_amount: 29000, category: "Mortgage" }),
    tx({ amount: 300, direction: "credit", tx_type: "reimbursement" }), tx({ amount: 50, tx_type: "auto" }),
    tx({ amount: 70, tx_type: "auto", direction: "credit" }), tx({ amount: 900, tx_type: "transfer" }),
    tx({ amount: 900, tx_type: "cc_payment" }), tx({ amount: 900, tx_type: "asset_buy" }),
    tx({ amount: 80000, category: "Housing", target_workspace_id: "m" }),
  ];
  const [m] = aggregateMonthly(rows as never);
  assert.equal(rows.reduce((s, r) => s + (spendAmount(r) ?? 0), 0), m.expense);
  assert.equal(run(rows, { months: 1 }).nowPerMonth, m.expense);
});

test("compares monthly averages by category, biggest change first, and merges aliases", () => {
  const s = run([
    tx({ occurred_at: "2026-09-01", amount: 3000 }), tx({ occurred_at: "2026-11-30", amount: 600, category: "coffee" }),
    tx({ occurred_at: "2026-06-01", amount: 900 }), tx({ occurred_at: "2026-08-31", amount: 6000, category: "Travel" }),
    tx({ occurred_at: "2026-12-01", amount: 99999 }), tx({ occurred_at: "2026-05-31", amount: 99999 }),
  ]);
  assert.deepEqual(s.categories, [
    { category: "Travel", now: 0, before: 2000, change: -2000 },
    { category: "Dining", now: 1200, before: 300, change: 900 },
  ]);
  assert.equal(s.nowPerMonth, 1200);
  assert.equal(s.beforePerMonth, 2300);
  assert.deepEqual(s.emptyMonths, ["2026-07", "2026-10"]);
});

test("household leaves out money sent to the other workspace; one workspace keeps it", () => {
  const rows = [tx({ amount: 80000, category: "Housing", target_workspace_id: "m" }), tx({ workspace_id: "m", amount: 40000, category: "Mortgage" })];
  assert.equal(run(rows, { months: 1, household: true }).nowPerMonth, 40000);
  assert.equal(run([rows[0]], { months: 1 }).nowPerMonth, 80000);
});

test("large payments: only above the limit, current period, and trimmable", () => {
  const s = run([
    tx({ amount: 5000 }), tx({ amount: 5000.01, description: null }), tx({ amount: 9000, category: null }),
    tx({ amount: 9000, category: "Business Spending" }), tx({ amount: 9000, occurred_at: "2026-08-01" }),
    tx({ amount: 9000, direction: "credit", tx_type: "reimbursement" }), tx({ amount: 80000, target_workspace_id: "m", category: "Other" }),
  ]);
  assert.deepEqual(s.large.map((p) => [p.amount, p.category, p.description]), [[9000, "Uncategorized", "x"], [5000.01, "Dining", "No description"]]);
  assert.ok(Math.abs(s.overLimit - 4000.01) < 1e-6);
  assert.ok(Math.abs(s.overLimitPerYear - 16000.04) < 1e-6);
});

test("flags workspaces whose records start inside or after the compared months", () => {
  const w = [{ name: "A", first: "2025-12-26" }, { name: "B", first: "2026-06-03" }, { name: "C", first: null }];
  assert.deepEqual(lateStarts(w, "2025-12-01").map((x) => x.name), ["A", "B"]);
  assert.deepEqual(lateStarts(w, "2026-06-01"), []);
});

test("no rows: zeros, not NaN", () => {
  const s = run([]);
  assert.equal(s.nowPerMonth, 0);
  assert.equal(s.overLimitPerYear, 0);
  assert.equal(s.emptyMonths.length, 6);
});
