import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeBudget, type BudgetMonth } from "../src/lib/budget.ts";
import { aggregateMonthly } from "../src/lib/tx-rules.ts";

const b = (month: string, lines: Record<string, number>): BudgetMonth => ({ month, lines: Object.entries(lines).map(([label, amount]) => ({ label, amount })) });
const s = (month: string, spend: Record<string, number>) => ({ month, expense_by_category: new Map(Object.entries(spend)) });
const run = (budgets: BudgetMonth[], spending: ReturnType<typeof s>[], today = "2026-03-10", recorded?: string[]) =>
  summarizeBudget({ budgets, spending, recordedMonths: new Set(recorded ?? spending.map((x) => x.month)), today });

test("adds up full months this year and keeps the current month apart", () => {
  const r = run(
    [b("2025-12", { Dining: 999 }), b("2026-01", { Dining: 100 }), b("2026-02", { Dining: 100 }), b("2026-03", { Dining: 120 }), b("2026-04", { Dining: 999 })],
    [s("2025-12", { Dining: 999 }), s("2026-01", { Dining: 150 }), s("2026-02", { dining: 90 }), s("2026-03", { Dining: 30 })]
  );
  assert.deepEqual(r.months, ["2026-01", "2026-02"]);
  assert.deepEqual(r.budgeted, [{ category: "Dining", budget: 200, spent: 240, left: -40, spentPerMonth: 120, monthBudget: 120, monthSpent: 30 }]);
  assert.equal(r.overCount, 1);
});

test("spending with no budget, or a budget of zero, is listed apart but still in the totals", () => {
  const r = run([b("2026-01", { Dining: 100, Travel: 0, Misc: 50 })], [s("2026-01", { Dining: 40, Travel: 500, Shopping: 70, Work: -30 })]);
  assert.deepEqual(r.budgeted.map((x) => [x.category, x.left]), [["Misc", 50], ["Dining", 60]]);
  assert.deepEqual(r.unbudgeted.map((x) => [x.category, x.spent]), [["Travel", 500], ["Shopping", 70], ["Work", -30]]);
  assert.equal(r.unplanned, 540);
  assert.equal(r.budget, 150);
  assert.equal(r.spent, 580);
  assert.equal(r.left, -430);
  assert.equal(r.overCount, 0);
});

test("a month with a budget but no records is skipped, not counted as money saved", () => {
  const r = run([b("2026-01", { Dining: 100 }), b("2026-02", { Dining: 100 })], [s("2026-02", { Dining: 80 })]);
  assert.deepEqual(r.skipped, ["2026-01"]);
  assert.equal(r.budget, 100);
  // Records but no spending: a real zero, so it counts.
  assert.equal(run([b("2026-01", { Dining: 100 })], [], "2026-03-10", ["2026-01"]).left, 100);
});

test("January has no full month yet; nothing saved gives zeros", () => {
  const r = run([b("2026-01", { Dining: 100 })], [s("2026-01", { Dining: 10 })], "2026-01-20");
  assert.deepEqual(r.months, []);
  assert.equal(r.budgeted[0].spentPerMonth, 0);
  assert.equal(r.monthSpent, 10);
  assert.equal(run([], []).spent, 0);
});

test("totals match aggregateMonthly", () => {
  const monthly = aggregateMonthly([
    { occurred_at: "2026-01-05", amount: 65000, direction: "debit", tx_type: "expense", category: "Mortgage", principal_amount: 29000 },
    { occurred_at: "2026-01-06", amount: 400.55, direction: "debit", tx_type: "expense", category: "Dining" },
    { occurred_at: "2026-01-07", amount: 100.1, direction: "credit", tx_type: "reimbursement", category: "Dining" },
    { occurred_at: "2026-01-08", amount: 9000, direction: "debit", tx_type: "transfer", category: "Transfer" },
  ]);
  assert.equal(run([b("2026-01", { Dining: 1 })], monthly).spent, 36300.45);
  assert.equal(monthly[0].expense, 36300.45);
});

test("January looks back at the year just finished", () => {
  const budgets = [{ month: "2026-12", lines: [{ label: "Dining", amount: 100 }] }, { month: "2027-01", lines: [{ label: "Dining", amount: 7 }] }];
  const r = run(budgets, [s("2026-12", { Dining: 60 })], "2027-01-02");
  assert.deepEqual([r.months, r.budget, r.spent, r.monthBudget], [["2026-12"], 100, 60, 7]);
});

test("a month not all saved is left out, its budget too", () => {
  const budgets = [b("2026-01", { Dining: 100 }), b("2026-02", { Dining: 100 })];
  const spending = [s("2026-01", { Dining: 150 }), s("2026-02", { Dining: 5 })];
  const r = summarizeBudget({ budgets, spending, recordedMonths: new Set(["2026-01", "2026-02"]), today: "2026-03-10", leaveOut: ["2026-02"] });
  assert.deepEqual([r.months, r.budget, r.spent, r.left], [["2026-01"], 100, 150, -50]);
  assert.equal(run(budgets, spending).left, 45);
});
