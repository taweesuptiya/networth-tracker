import test from "node:test";
import assert from "node:assert/strict";
import { fromToday, householdNow, outOfDate, worthNow } from "../src/lib/marriage-plan.ts";
import { defaultMarriageConfig, projectMarriage } from "../src/lib/projection.ts";

const now = householdNow(
  "2027-01",
  [
    { type: "Cash", value: 100 },
    { type: "House", value: 9000 },
    { type: "Fund", value: 500 },
    { type: "Other", value: 50 },
  ],
  [
    { debt_type: "home_loan", balance: 6000, interest_rate: 2.4 },
    { debt_type: "credit_card", balance: 20, interest_rate: null },
  ]
);

test("what is owned and owed today adds up to worth after debts", () => {
  assert.deepEqual(
    { ...now, loan_annual: Number(now.loan_annual!.toFixed(6)) },
    { month: "2027-01", savings: 100, condo_value: 9000, condo_loan: 6000, loan_annual: 0.024, other: 530 }
  );
  assert.equal(worthNow(now), 9100 + 550 - 6000 - 20);
});

test("a plan from today starts there and pays the loan down with its mortgage line", () => {
  const plan = fromToday(
    { ...defaultMarriageConfig(), months: 2, growth: { savings_annual: 0, condo_annual: 0 }, income_lines: [{ label: "In", monthly: 100 }], expense_lines: [{ label: "Mortgage", monthly: 72 }] },
    now
  );
  const [a, b] = projectMarriage(plan);
  assert.equal(a.month, "2027-01");
  // interest 6000 * 2.4% / 12 = 12, so 60 comes off the loan
  assert.ok(Math.abs(a.condo_loan - 5940) < 1e-6);
  assert.ok(Math.abs(a.total_networth - (100 + 28 + 9000 - 5940 + 530)) < 1e-6);
  assert.ok(Math.abs(b.condo_loan - (5940 - (72 - 11.88))) < 1e-6);
});

test("a plan saved before this keeps its loan flat, and the last payment stops at zero", () => {
  const base = { ...defaultMarriageConfig(), months: 3, expense_lines: [{ label: "Mortgage", monthly: 72 }] };
  const old = projectMarriage({ ...base, starting: { savings: 0, condo_value: 100, condo_loan: 50 } });
  assert.deepEqual(old.map((r) => r.condo_loan), [50, 50, 50]);
  const last = projectMarriage({ ...base, starting: { savings: 0, condo_value: 100, condo_loan: 50 }, growth: { ...base.growth, loan_annual: 0 } });
  assert.deepEqual(last.map((r) => r.condo_loan), [0, 0, 0]);
});

test("a plan is out of date when it is more than a tenth away", () => {
  assert.equal(outOfDate(95, 100), false);
  assert.equal(outOfDate(26, 100), true);
  assert.equal(outOfDate(0, 0), false);
});
