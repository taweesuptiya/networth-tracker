import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  breakEvenRate,
  compareOffer,
  firstPaymentMonth,
  paymentFor,
  payoff,
  readNumber,
  worthMovingBelow,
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

test("an offer is compared over the same months, after its costs", () => {
  // Month 1: 12,000 at 12% is 120, at 6% is 60. Month 2: 11,120 and 11,060 give 111.20 and 55.30.
  const base = { balance: 12000, payment: 1000, stayRate: 12, offerRate: 6, months: 2 };
  assert.deepEqual(compareOffer({ ...base, costs: 100 }), { stay: 231.2, move: 115.3, net: 15.9, paidBackIn: 2, growsAt: [] });
  assert.deepEqual(compareOffer({ ...base, costs: 200 }), { stay: 231.2, move: 115.3, net: -84.1, paidBackIn: null, growsAt: [] });
  assert.equal(compareOffer({ ...base, costs: 0 }).paidBackIn, 1);
});
test("the same or a higher rate never pays back its costs", () => {
  const base = { balance: 12000, payment: 1000, stayRate: 6, costs: 0, months: 12 };
  assert.deepEqual([compareOffer({ ...base, offerRate: 6 })?.net, compareOffer({ ...base, offerRate: 6 }).paidBackIn], [0, null]);
  assert.ok(compareOffer({ ...base, offerRate: 7 }).net < 0);
});
test("a payment below the interest still compares and says so, and a cleared loan stops costing", () => {
  // 12,000 at 12% is 120, then 12,020 gives 120.20. At 2%: 20, then 11,920 gives 19.87.
  assert.deepEqual(compareOffer({ balance: 12000, payment: 100, stayRate: 12, offerRate: 2, costs: 0, months: 2 }), { stay: 240.2, move: 39.87, net: 200.33, paidBackIn: 1, growsAt: [12] });
  assert.equal(compareOffer({ balance: 100, payment: 1000, stayRate: 12, offerRate: 0, costs: 0, months: 24 }).stay, 1);
});
test("the highest rate worth moving for", () => {
  const base = { balance: 1_000_000, payment: 10_000, stayRate: 3, costs: 10_000, months: 36 };
  const r = worthMovingBelow(base)!;
  assert.ok(compareOffer({ ...base, offerRate: r }).net >= 0);
  assert.ok(compareOffer({ ...base, offerRate: r + 0.01 }).net < 0);
  assert.equal(worthMovingBelow({ ...base, costs: 9_000_000 }), null);
  assert.equal(worthMovingBelow({ ...base, costs: 0 }), 3);
});
test("typed numbers", () => {
  assert.equal(readNumber("1.99%", 0, 25), 1.99);
  assert.equal(readNumber("50,000", 0, 1e6), 50000);
  for (const t of [undefined, "", " ", "abc", "-1", "26"]) assert.equal(readNumber(t, 0, 25), null);
});
