import test from "node:test";
import assert from "node:assert/strict";
import { groupHoldings, restartPlan, startMonth, takeHomePay } from "../src/lib/plan-restart.ts";
import type { ProjectionConfig } from "../src/lib/projection.ts";

const old: ProjectionConfig = {
  start_month: "2026-01",
  months: 24,
  growth: { stock_annual: 0.05, pvd_annual: 0.03, ssf_rmf_annual: 0.05 },
  starting: { savings: 9000, stock: 1, pvd: 2, ssf_rmf: 3, marriage: 4 },
  income: {
    salary_monthly: 100,
    salary_annual_raise_pct: 0.1,
    rsu_schedule: [{ month: "2026-05", amount: 7 }, { month: "2027-05", amount: 8 }],
    bonus_stock_schedule: [],
    bonus_cash_schedule: [],
  },
  deductions: { sso_monthly: 5, provident_pct: 0.15, employer_match_pct: 0.15, withholding_tax_pct: 0.1, stock_tax_pct: 0.16, rmf_esg_monthly: 30 },
  expenses: [{ label: "Trips", monthly: 1, schedule: [{ month: "2026-02", amount: 9 }] }],
};
const pay = (occurred_at: string, amount: number, category = "Salary") => ({ occurred_at, amount, tx_type: "income", category });

test("take-home pay is the lowest of the last three full months", () => {
  const rows = [pay("2026-09-29", 80), pay("2026-10-29", 85), pay("2026-11-27", 60), pay("2026-11-28", 30), pay("2026-12-25", 1)];
  assert.equal(takeHomePay(rows, "2026-12-26"), 80);
  assert.equal(takeHomePay(rows.slice(1), "2026-12-26"), null);
});

test("puts today's assets in the plan's groups", () => {
  const starting = groupHoldings([
    { type: "Cash", name: "Savings", value: 10.4 },
    { type: "Stock", name: "A", value: 5 },
    { type: "Fund", name: "RMF", value: 20 },
    { type: "Fund", name: "Company PVD", value: 30 },
    { type: "House", name: "Home", value: 999 },
  ]);
  assert.deepEqual(starting, { savings: 10, stock: 5, pvd: 30, ssf_rmf: 20, marriage: 0 });
});

test("starts again next month, on take-home pay and the saved budget", () => {
  const starting = { savings: 1, stock: 1, pvd: 1, ssf_rmf: 1, marriage: 0 };
  const next = restartPlan(old, { month: startMonth("2026-12-26"), starting, pay: 80, lines: [{ label: "Dining", amount: 40 }] });
  assert.equal(next.start_month, "2027-01");
  assert.deepEqual(next.starting, starting);
  assert.equal(next.income.salary_monthly, 80);
  assert.deepEqual(next.income.rsu_schedule, [{ month: "2027-05", amount: 8 }]);
  assert.deepEqual([next.deductions.sso_monthly, next.deductions.withholding_tax_pct, next.deductions.rmf_esg_monthly], [0, 0, 30]);
  assert.deepEqual(next.expenses, [{ label: "Dining", monthly: 40 }]);
});

test("without steady pay or a budget, the old figures stay", () => {
  const next = restartPlan(old, { month: "2027-01", starting: old.starting, pay: null, lines: [] });
  assert.equal(next.income.salary_monthly, 100);
  assert.deepEqual(next.deductions, old.deductions);
  assert.deepEqual(next.expenses, [{ label: "Trips", monthly: 1, schedule: [] }]);
});
