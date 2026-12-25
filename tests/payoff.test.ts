import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  breakEvenRate,
  firstPaymentMonth,
  paymentFor,
  payoff,
  yearsAndMonths,
} from "../src/lib/payoff.ts";

const base = { balance: 1200, rate: 0, payment: 100, firstMonth: "2026-01" };

test("without interest the loan is balance over payment", () => {
  assert.deepEqual(payoff(base), { months: 12, interest: 0, endMonth: "2026-12" });
  assert.equal(payoff({ ...base, once: 600 })?.months, 6);
});

test("matches a hand-worked loan", () => {
  // 1,000 at 12%: interest 10.00, then 5.10, then 0.15.
  assert.deepEqual(payoff({ balance: 1000, rate: 12, payment: 500, firstMonth: "2026-11" }), {
    months: 3,
    interest: 15.25,
    endMonth: "2027-01",
  });
});

test("a payment that only covers interest never clears the loan", () => {
  assert.equal(payoff({ balance: 1000, rate: 12, payment: 10, firstMonth: "2026-01" }), null);
  assert.equal(breakEvenRate(1000, 10), 12);
});

test("paymentFor clears the loan in the months asked for", () => {
  const payment = paymentFor(1_000_000, 3, 240)!;
  assert.equal(payoff({ balance: 1_000_000, rate: 3, payment: payment + 0.01, firstMonth: "2026-01" })?.months, 240);
  assert.equal(paymentFor(1200, 0, 12), 100);
});

test("first payment uses the due date unless it is stale", () => {
  assert.equal(firstPaymentMonth("2026-11-30", "2027-01-04"), "2027-01");
  assert.equal(firstPaymentMonth("2026-12-31", "2026-12-01"), "2027-01");
  assert.equal(firstPaymentMonth("2026-12-31", null), "2027-01");
});

test("dates and lengths read correctly", () => {
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(yearsAndMonths(25), "2 years 1 month");
  assert.equal(yearsAndMonths(12), "1 year");
  assert.equal(yearsAndMonths(0), "0 months");
});
