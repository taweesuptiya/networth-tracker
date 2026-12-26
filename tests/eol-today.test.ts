import test from "node:test";
import assert from "node:assert/strict";
import { calculateEol, DEFAULT_EOL_SETTINGS, freeAge, startFromToday, type EolConfig } from "../src/lib/eol-projection.ts";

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
  const next = startFromToday(plan, 2026, 5000.4);
  assert.deepEqual([next.startYear, next.startNW, next.rows.length, next.defaultMonthlyCoL], [2027, 5000, 2, 12]);
  assert.equal(next.rows[0].monthlySalary, 2027);
  assert.equal(startFromToday(plan, 2030, 1), plan);
});
