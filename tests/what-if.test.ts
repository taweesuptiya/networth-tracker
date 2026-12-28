import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_EOL_SETTINGS, calculateEol, type EolConfig } from "../src/lib/eol-projection.ts";
import { NO_CHANGE, applyChange, costGap, isChanged, outcome, parseChange, runPlan, type Change } from "../src/lib/what-if.ts";

const row = (year: number, monthlySalary = 100) => ({ year, monthlySalary, salaryGrowthPct: 0, cashBonus: 0, sharesVested: 0, sharePrice: 0 });
const plan = (o: Partial<EolConfig> = {}): EolConfig => ({
  ...DEFAULT_EOL_SETTINGS,
  birthYear: 2000,
  startYear: 2025,
  startNW: 1000,
  returnRate: 0,
  defaultTaxRate: 0,
  defaultMonthlyCoL: 50,
  colGrowthRate: 0,
  rows: [2025, 2026, 2027, 2028, 2029].map((y) => row(y)),
  ...o,
});
const calc = (c: EolConfig) => calculateEol(c);
const worth = (c: Partial<Change>, loan: Parameters<typeof applyChange>[3] = null, p = plan()) => {
  const change = { ...NO_CHANGE, ...c };
  return runPlan(applyChange(p, change, 2026, loan), change, 2026, calc).map((r) => Math.round(r.netWorth));
};

test("no change gives the plan itself, with rising costs and past years too", () => {
  const p = plan({ colGrowthRate: 5, returnRate: 4, defaultTaxRate: 16 });
  assert.deepEqual(worth({}, null, p), calc(p).map((r) => Math.round(r.netWorth)));
});

test("changes start next year", () => {
  assert.deepEqual(worth({}), [1600, 2200, 2800, 3400, 4000]);
  assert.deepEqual(worth({ spend: 100 }), [1600, 2200, 2200, 2200, 2200]);
  assert.deepEqual(worth({ extra: 10 }), [1600, 2200, 2810, 3420, 4030]);
  assert.deepEqual(worth({ stop: 28 }), [1600, 2200, 2800, 2200, 1600]);
});

test("a one-off cost lands once, next year unless a year is given", () => {
  assert.deepEqual(worth({ cost: 100 }), [1600, 2200, 2700, 3300, 3900]);
  assert.deepEqual(worth({ cost: 100, costYear: 2029 }), [1600, 2200, 2800, 3400, 3900]);
});

test("a pay rise builds on this year's pay", () => {
  assert.deepEqual(worth({ rise: 10 }), [1600, 2200, 2920, 3772, 4769]);
});

test("the return changes only the years ahead", () => {
  assert.deepEqual(worth({ ret: 10 }), [1600, 2200, 3020, 3922, 4914]);
});

test("a dearer loan costs more until it is cleared", () => {
  assert.deepEqual(worth({ rate: 1 }, { extraPerYear: 60, lastYear: 2028 }), [1600, 2200, 2740, 3280, 3880]);
});

test("reads the address and ignores nonsense", () => {
  const c = parseChange({ a_ret: "3", a_stop: "500", a_spend: "abc", a_cost: ["1", "2"], b_ret: "9" }, "a");
  assert.deepEqual(c, { ...NO_CHANGE, ret: 3, stop: 100 });
  assert.equal(isChanged(c), true);
  assert.equal(isChanged(parseChange({ a_costYear: "2030" }, "a")), false);
});

test("outcome finds when returns cover costs for good, and when money runs out", () => {
  const rich = runPlan(plan({ startNW: 100_000 }), { ...NO_CHANGE, ret: 5 }, 2026, calc);
  assert.equal(outcome(rich, [27, 90], 0, 2026).freeAge, 27);
  assert.equal(outcome(rich, [27, 90], 0, 2026).at[1].netWorth, null);
  const change = { ...NO_CHANGE, stop: 27, spend: 200 };
  const poor = runPlan(applyChange(plan(), change, 2026, null), change, 2026, calc);
  assert.equal(outcome(poor, [], 0, 2026).brokeAge, 28);
});

test("a plan far from what is owned starts the years ahead from the real figure", () => {
  const from = (p: EolConfig, c: Partial<Change>, gap: number) => {
    const change = { ...NO_CHANGE, ...c };
    return runPlan(applyChange(p, change, 2026, null), change, 2026, calc, gap).map((r) => Math.round(r.netWorth));
  };
  // Only this year moves by the gap; living costs keep rising from the plan's first year.
  assert.deepEqual(from(plan(), {}, -2000), [1600, 200, 800, 1400, 2000]);
  assert.deepEqual(from(plan(), { stop: 27 }, -2000), [1600, 200, -400, -1000, -1600]);
  assert.deepEqual(from(plan({ colGrowthRate: 5 }), {}, -2000).map((n, i) => n - Math.round(calc(plan({ colGrowthRate: 5 }))[i].netWorth)), [0, -2000, -2000, -2000, -2000]);
  // Less owned earns less from then on.
  const p = plan({ returnRate: 10 });
  assert.deepEqual(from(p, {}, -1000).map((n, i) => Math.round(n - calc(p)[i].netWorth)).slice(1, 4), [-1000, -1100, -1210]);
  // A loan in the plan carries on from where it was.
  const owing = plan({ startLiabilities: 1000, annualLiabPayment: 200, liabRate: 0 });
  const change = { ...NO_CHANGE };
  const rows = runPlan(applyChange(owing, change, 2026, null), change, 2026, calc, -100);
  assert.deepEqual(rows.map((r) => r.liabBalance), calc(owing).map((r) => r.liabBalance));
});

test("real spending is set against this year's living costs in the plan", () => {
  const p = plan({ colGrowthRate: 10 }); // 50 in 2025, 55 in 2026
  assert.deepEqual(costGap(p, 2026, 82.5), { planned: 55.00000000000001, percent: 50 });
  assert.equal(costGap(p, 2026, 60)?.percent ?? null, null); // close enough
  assert.equal(costGap(p, 2026, 44)?.percent, -20);
  assert.equal(costGap(p, 2026, null), null);
  assert.equal(costGap(p, 2040, 80), null);
  const own = plan({ rows: [{ ...row(2026), monthlyColOverride: 100 }] });
  assert.deepEqual(costGap(own, 2026, 200), { planned: 100, percent: 100 });
});
