import test from "node:test";
import assert from "node:assert/strict";
import { actualWorth, cashByMonth, owedAt } from "../src/lib/actual-worth.ts";

test("each month uses its best source, and months ahead stay empty", () => {
  const got = actualWorth({
    months: ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"],
    current: "2026-12",
    today: 100,
    saved: new Map([["2026-11", 90], ["2026-12", 55]]),
    daily: new Map([["2026-10", 80], ["2026-11", 1]]),
    cash: new Map([["2026-09", 7], ["2026-10", 5], ["2026-11", 10], ["2026-12", 20]]),
  });
  assert.deepEqual(got.map((x) => [x.month, x.total]), [
    ["2026-09", 75], // the 80 known for October, less its 5
    ["2026-10", 80], // daily
    ["2026-11", 90], // saved wins over daily
    ["2026-12", 100], // today wins
  ]);
});

test("paying a loan down uses cash and lowers the debt, so worth after debts only moves by net", () => {
  const months = [
    { month: "2026-10", net: 5, debt_principal: 0 },
    { month: "2026-11", net: 10, debt_principal: 30 },
    { month: "2026-12", net: -20, debt_principal: 0 },
  ];
  assert.deepEqual([...cashByMonth(months).values()], [5, -20, -20]);
  assert.equal(owedAt("2026-12", 500, months), 500);
  assert.equal(owedAt("2026-10", 500, months), 530);
  const worth = actualWorth({
    months: ["2026-10"],
    current: "2026-12",
    today: 1000,
    saved: new Map(),
    daily: new Map(),
    cash: cashByMonth(months),
  });
  assert.equal(worth[0].total, 1040);
  // 500 after debts today, less -20 and +10 since
  assert.equal(worth[0].total - owedAt("2026-10", 500, months), 510);
});
