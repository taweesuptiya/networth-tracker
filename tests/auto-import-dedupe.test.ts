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
  // and the bank-side match is exact-date only
  const later = [{ occurred_at: "2026-11-10", amount: 53390.46, direction: "debit", tx_type: "expense" }];
  assert.deepEqual(markDuplicates(later, existing, 6, null, true), [false]);
});
