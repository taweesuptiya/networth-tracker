import test from "node:test";
import assert from "node:assert/strict";
import { changeLine, planRows, roundUp, type PlanMonth } from "../src/lib/budget-plan.ts";

const month = (m: string, lines: [string, number][]): PlanMonth => ({
  id: m,
  month: m,
  expense_budget: lines.reduce((s, l) => s + l[1], 0),
  net_save_budget: 1000,
  total_networth_budget: 5000,
  expense_lines: lines.map(([label, amount]) => ({ label, amount })),
});
const spent = (m: string, o: Record<string, number>) => ({ month: m, expense_by_category: new Map(Object.entries(o)) });

test("compares each line with the average, and finds lines whose name is off", () => {
  const { rows, months } = planRows({
    ahead: [month("2027-01", [["Dining", 5000], ["Health", 800], ["Bills", 100]]), month("2027-02", [["Dining", 5000], ["Health", 800], ["Bills", 300]])],
    spent: [
      spent("2026-10", { dining: 9000, Healthcare: 700, Travel: 6000 }),
      spent("2026-11", { dining: 11000, Healthcare: 900 }),
      spent("2026-12", { dining: 1 }),
    ],
    recorded: ["2026-10", "2026-11"],
  });
  assert.deepEqual(months, ["2026-10", "2026-11"]);
  const by = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.deepEqual([rows[0].label, by.Health.rename, by.Health.average], ["Health", "Healthcare", 800]);
  assert.deepEqual([by.Dining.average, by.Dining.suggest, by.Dining.off], [10000, 10000, true]);
  assert.deepEqual([by.Travel.budget, by.Travel.average, by.Travel.usual], [null, 3000, 3000]);
  assert.deepEqual([by.Bills.varies, by.Bills.budget, by.Bills.off], [true, null, false]);
  assert.equal(by.Healthcare, undefined);
});

test("changing a line keeps the totals right in every later month", () => {
  const ahead = [month("2027-02", [["Dining", 100]]), month("2027-01", [["Dining", 100]])];
  const next = changeLine(ahead, "dining", 150);
  assert.deepEqual(next.map((m) => m.month), ["2027-01", "2027-02"]);
  assert.deepEqual(next.map((m) => m.expense_budget), [150, 150]);
  assert.deepEqual(next.map((m) => m.net_save_budget), [950, 950]);
  assert.deepEqual(next.map((m) => m.total_networth_budget), [4950, 4900]);
  assert.deepEqual(changeLine(ahead, "Travel", 40)[0].expense_lines[1], { label: "Travel", amount: 40 });
  assert.equal(changeLine(ahead, "Dining", 100, "Eating out")[0].expense_lines[0].label, "Eating out");
});

test("suggests round numbers", () => assert.deepEqual([0, 120, 1001, 9500].map(roundUp), [0, 200, 1500, 9500]));
