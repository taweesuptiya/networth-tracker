import { test } from "node:test";
import assert from "node:assert/strict";
import { markDuplicates, statementPeriod } from "../src/lib/statements/dedupe.ts";

const c = (occurred_at: string, amount: number, direction = "debit", tx_type: string | null = "expense") => ({
  occurred_at,
  amount,
  direction,
  tx_type,
});
const dec = { start: "2026-11-26", end: "2026-12-25" };

test("a 65-baht coffee from last month's statement doesn't swallow this month's", () => {
  // 25 Nov is before this statement's period, so it's another statement's row.
  assert.deepEqual(markDuplicates([c("2026-11-28", 65)], [c("2026-11-25", 65)], 6, dec), [false]);
});

test("overlap: the same purchase in both statements is still caught on its exact date", () => {
  assert.deepEqual(markDuplicates([c("2026-11-25", 65)], [c("2026-11-25", 65)], 6, dec), [true]);
});

test("a row stored under another date inside this period is still caught", () => {
  // e.g. an e-receipt stored the purchase on 1 Dec; the statement posts it on 3 Dec.
  assert.deepEqual(markDuplicates([c("2026-12-03", 1200)], [c("2026-12-01", 1200)], 6, dec), [true]);
});

test("two same-amount purchases in one statement are both kept", () => {
  assert.deepEqual(markDuplicates([c("2026-12-02", 65), c("2026-12-04", 65)], [], 6, dec), [false, false]);
});

test("one stored row covers only one new row", () => {
  assert.deepEqual(
    markDuplicates([c("2026-12-02", 65), c("2026-12-04", 65)], [c("2026-12-02", 65)], 6, dec),
    [true, false]
  );
});

test("the same statement imported twice is fully caught", () => {
  const rows = [c("2026-12-02", 65), c("2026-12-04", 65), c("2026-12-10", 300)];
  assert.deepEqual(markDuplicates(rows, rows, 6, dec), [true, true, true]);
});

test("a card purchase isn't mistaken for a card bill payment of the same amount", () => {
  assert.deepEqual(
    markDuplicates([c("2026-12-05", 5000, "debit", "expense")], [c("2026-12-05", 5000, "debit", "cc_payment")], 6, dec),
    [false]
  );
});

test("statement period: parsed period used when it covers every row, else row dates", () => {
  assert.deepEqual(statementPeriod(dec, ["2026-12-01", "2026-12-20"]), dec);
  assert.deepEqual(statementPeriod({ start: "2026-12-05", end: "bad" }, ["2026-12-01", "2026-12-20"]), {
    start: "2026-12-01",
    end: "2026-12-20",
  });
  assert.equal(statementPeriod(null, []), null);
});

test("bank statement: a plain debit matches a stored card bill payment on the same date", () => {
  const existing = [{ occurred_at: "2026-11-08", amount: 53390.46, direction: "debit", tx_type: "cc_payment" }];
  const cand = [{ occurred_at: "2026-11-08", amount: 53390.46, direction: "debit", tx_type: "expense" }];
  assert.deepEqual(markDuplicates(cand, existing, 6, null, true), [true]);
  // card statements keep purchases apart from bank-side payments
  assert.deepEqual(markDuplicates(cand, existing, 6, null, false), [false]);
  // and a bank-side debit a couple of days later is the same payment too
  const later = [{ occurred_at: "2026-11-10", amount: 53390.46, direction: "debit", tx_type: "expense" }];
  assert.deepEqual(markDuplicates(later, existing, 6, null, true), [true]);
});

// Cases from 19 Dec, when imports added rows that were already recorded.
const marriageBills = [
  c("2026-10-22", 75965.89, "debit", "cc_payment"),
  c("2026-10-22", 75, "debit", "cc_payment"),
  c("2026-11-08", 53390.46, "debit", "cc_payment"),
  c("2026-11-08", 8937.77, "debit", "cc_payment"),
  c("2026-12-10", 19780.01, "debit", "cc_payment"),
  c("2026-12-10", 4926.56, "debit", "cc_payment"),
];
const ktbPeriod = { start: "2026-10-01", end: "2026-12-19" };

test("19 Dec: Krungthai statement's KTC bill payments (22 Oct, 8 Nov, 10 Dec) are already recorded", () => {
  // The bank describes them as ordinary debits, sometimes a day later.
  const ktb = [
    c("2026-10-22", 75965.89),
    c("2026-10-22", 75),
    c("2026-11-09", 53390.46),
    c("2026-11-08", 8937.77, "debit", "cc_payment"),
    c("2026-12-10", 19780.01),
    c("2026-12-11", 4926.56),
  ];
  assert.deepEqual(markDuplicates(ktb, marriageBills, 6, ktbPeriod, true), [true, true, true, true, true, true]);
});

test("19 Dec: a new bill payment that isn't recorded yet is still added", () => {
  assert.deepEqual(markDuplicates([c("2026-12-18", 1234.5)], marriageBills, 6, ktbPeriod, true), [false]);
});

const fundBuys = [
  c("2026-12-08", 5000, "debit", "asset_buy"),
  c("2026-12-17", 100000, "debit", "asset_buy"),
  c("2026-12-17", 50000, "debit", "asset_buy"),
  c("2026-12-17", 90000, "debit", "asset_buy"),
];
const kbPeriod = { start: "2026-07-01", end: "2026-12-18" };

test("17 Dec: one 240,000 Finnomena debit is the three fund buys already recorded", () => {
  assert.deepEqual(markDuplicates([c("2026-12-17", 240000)], fundBuys, 6, kbPeriod, true), [true]);
});

test("8 Dec: a single fund buy of the same amount is already recorded", () => {
  assert.deepEqual(markDuplicates([c("2026-12-08", 5000)], fundBuys, 6, kbPeriod, true), [true]);
});

test("fund buys are used once: a second 240,000 debit is new", () => {
  assert.deepEqual(
    markDuplicates([c("2026-12-17", 240000), c("2026-12-17", 240000)], fundBuys, 6, kbPeriod, true),
    [true, false]
  );
});

test("a debit that doesn't add up to any recorded fund buys is new", () => {
  assert.deepEqual(markDuplicates([c("2026-12-17", 230000)], fundBuys, 6, kbPeriod, true), [false]);
});

test("card statements never match fund buys or bill payments", () => {
  assert.deepEqual(markDuplicates([c("2026-12-17", 240000)], fundBuys, 6, kbPeriod, false), [false]);
});
