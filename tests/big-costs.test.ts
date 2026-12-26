import test from "node:test";
import assert from "node:assert/strict";
import { findBigCosts, groupByCategory, setAside, yearBefore, type CostTx } from "../src/lib/big-costs.ts";

let n = 0;
const tx = (o: Partial<CostTx>): CostTx => ({
  id: `t${++n}`,
  workspace_id: "mine",
  occurred_at: "2026-06-01",
  description: "Shop",
  amount: 20_000,
  direction: "debit",
  tx_type: "expense",
  category: "Travel",
  principal_amount: null,
  target_workspace_id: null,
  ...o,
});
const find = (transactions: CostTx[], skip: string[] = []) =>
  findBigCosts({ transactions, skip: new Set(skip), size: 10_000, today: "2026-12-26" });

test("counts big spending only, biggest first", () => {
  const s = find([
    tx({}),
    tx({ amount: 30_000 }),
    tx({ amount: 9_999 }),
    tx({ category: "Housing" }),
    tx({ category: "Mortgage" }),
    tx({ category: "Business Spending" }),
    tx({ target_workspace_id: "home" }),
    tx({ tx_type: "cc_payment" }),
    tx({ tx_type: "income", direction: "credit" }),
    tx({ tx_type: "auto", direction: "credit" }),
    tx({ occurred_at: "2025-12-26" }),
  ]);
  assert.deepEqual(s.costs.map((c) => c.amount), [30_000, 20_000]);
});

test("a second copy is skipped and no category is counted apart", () => {
  const copy = tx({});
  const s = find([tx({}), copy, tx({ category: null }), tx({ category: " " })], [copy.id]);
  assert.equal(s.costs.length, 1);
  assert.deepEqual(s.noCategory, { count: 2, total: 40_000 });
});

test("a loan's principal is not a cost", () => {
  assert.equal(find([tx({ amount: 12_000, principal_amount: 5_000 })]).costs.length, 0);
});

test("the window is a year ending today", () => {
  assert.equal(yearBefore("2026-12-26"), "2025-12-27");
  assert.equal(find([tx({ occurred_at: "2025-12-27", amount: 1 })]).months, 12);
});

test("fewer months of records spread the costs over those months", () => {
  const s = find([tx({ occurred_at: "2026-10-01", amount: 1 }), tx({ occurred_at: "2026-11-01", amount: 29_000 })]);
  assert.equal(s.months, 2.9);
  const plan = setAside(s.costs, s.months);
  assert.equal(Math.round(plan.perMonth), 10_000);
  assert.equal(Math.round(plan.perYear), 120_000);
});

test("nothing recorded gives zeros, not NaN", () => {
  const s = find([]);
  assert.deepEqual(setAside(s.costs, s.months), { total: 0, perMonth: 0, perYear: 0 });
});

test("categories come biggest first", () => {
  const g = groupByCategory([
    { category: "A", amount: 1 },
    { category: "B", amount: 5 },
    { category: "A", amount: 2 },
  ]);
  assert.deepEqual(g.map((x) => [x.category, x.total]), [["B", 5], ["A", 3]]);
});
