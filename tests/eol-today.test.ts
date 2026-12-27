import test from "node:test";
import assert from "node:assert/strict";
import { calculateEol, DEFAULT_EOL_SETTINGS, freeAge, owedNow, plannedBy, startFromToday, yearToLeave, type EolConfig } from "../src/lib/eol-projection.ts";

const plan: EolConfig = {
  ...DEFAULT_EOL_SETTINGS,
  birthYear: 1990,
  startYear: 2025,
  startNW: 1000,
  returnRate: 10,
  defaultTaxRate: 0,
  defaultMonthlyCoL: 10,
  colGrowthRate: 10,
  rows: [2025, 2026, 2027, 2028].map((year) => ({
    year,
    monthlySalary: year,
    salaryGrowthPct: 0,
    cashBonus: 0,
    sharesVested: 0,
    sharePrice: 0,
  })),
};

test("returns that cover living costs count, even while still paid", () => {
  const rows = calculateEol(plan);
  assert.ok(rows.every((r) => r.activeIncome > 0));
  // 100 of returns against 120 of costs in 2025; far more from 2026.
  assert.equal(freeAge(rows, 0), 36);
  assert.equal(freeAge(rows, 100), null);
});

test("starts next year from what is owned now, with the same pay and costs", () => {
  const next = startFromToday(plan, 2026, 5000.4, owedNow([]));
  assert.deepEqual([next.startYear, next.startNW, next.rows.length, next.defaultMonthlyCoL], [2027, 5000, 2, 12]);
  assert.equal(next.rows[0].monthlySalary, 2027);
  assert.equal(startFromToday(plan, 2030, 1, owedNow([])), plan);
});

test("starting from today counts every debt, and carries loans but not cards", () => {
  const owed = owedNow([
    { debt_type: "home_loan", balance: 3000, interest_rate: 2, monthly_payment: 10 },
    { debt_type: "car_loan", balance: 1000, interest_rate: 6, monthly_payment: null },
    { debt_type: "credit_card", balance: 500, interest_rate: null, monthly_payment: null },
  ]);
  assert.deepEqual(owed, { total: 4500, loan: 4000, yearlyPayment: 120, rate: 3 });
  const next = startFromToday(plan, 2026, 10000, owed);
  assert.deepEqual([next.startNW, next.startLiabilities, next.annualLiabPayment, next.liabRate], [5500, 4000, 120, 3]);
});

test("a card alone lowers the start and leaves the plan's own loan", () => {
  const own = { ...plan, startLiabilities: 700, annualLiabPayment: 70, liabRate: 4 };
  const owed = owedNow([{ debt_type: "credit_card", balance: 500, interest_rate: null, monthly_payment: null }]);
  const next = startFromToday(own, 2026, 2000, owed);
  assert.deepEqual([next.startNW, next.startLiabilities, next.annualLiabPayment, next.liabRate], [1500, 700, 70, 4]);
});

test("the plan is compared part-way through the year, not with its year end", () => {
  const rows = calculateEol(plan);
  assert.equal(plannedBy(rows, plan.startNW, "2025-01-01"), 1000);
  assert.equal(plannedBy(rows, plan.startNW, "2026-01-01"), rows[0].netWorth);
  const july = plannedBy(rows, plan.startNW, "2026-07-02")!;
  assert.ok(Math.abs(july - (rows[0].netWorth + rows[1].netWorth) / 2) < rows[1].netWorth * 0.01);
  assert.equal(plannedBy(rows, plan.startNW, "2024-06-01"), null);
});

test("a restart begins at the nearer new year", () => {
  assert.equal(yearToLeave("2026-12-27"), 2026);
  assert.equal(yearToLeave("2027-01-02"), 2026);
  assert.equal(yearToLeave("2027-07-01"), 2027);
});
