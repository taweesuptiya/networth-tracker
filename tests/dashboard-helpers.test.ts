import { test } from "node:test";
import assert from "node:assert/strict";
import { projectRecurring, type RecurringTx } from "../src/lib/recurring.ts";
import { fillSnapshotGaps } from "../src/lib/snapshot-gaps.ts";

const tx = (occurred_at: string, description: string | null, amount: number, o: Partial<RecurringTx> = {}): RecurringTx => ({
  occurred_at,
  description,
  amount,
  direction: "debit",
  tx_type: "expense",
  category: null,
  ...o,
});
const snap = (month: string, asset_id: string, value: number) => ({ month, asset_id, value, currency: "THB" });

test("a monthly bill is projected into this month and the next", () => {
  const items = projectRecurring(
    [tx("2026-09-25", "CLAUDE SUB 001", 736), tx("2026-10-24", "CLAUDE SUB 002", 742), tx("2026-11-24", "CLAUDE SUB 003", 747)],
    "2026-12-19"
  );
  assert.deepEqual(items.map((i) => [i.projectedMonth, i.likelyDay, i.alreadyOccurred]), [
    ["2026-12", 24, false],
    ["2027-01", 24, false],
  ]);
});

test("a loan payment that slips past month end still counts as monthly", () => {
  const loan = ["2026-09-30", "2026-11-02", "2026-11-30"].map((d) => tx(d, "Home loan", 65000));
  assert.equal(projectRecurring(loan, "2026-12-19")[0].likelyDay, 30);
});

test("the same item from an alert and a statement is one group", () => {
  const credit = { direction: "credit", tx_type: "income" };
  const items = projectRecurring(
    [
      tx("2026-09-29", "Agoda salary", 100, credit),
      tx("2026-10-29", "Agoda salary", 100, credit),
      tx("2026-11-27", "Agoda salary (KBank stmt)", 100, credit),
    ],
    "2026-12-19"
  );
  assert.deepEqual(items.map((i) => [i.projectedMonth, i.likelyDay]), [["2026-12", 29], ["2027-01", 29]]);
});

test("a bill already paid this month is only projected for the next", () => {
  const items = projectRecurring([tx("2026-11-05", "Rent", 100), tx("2026-12-05", "Rent", 100)], "2026-12-19");
  assert.deepEqual(items.map((i) => i.projectedMonth), ["2027-01"]);
});

test("everyday spending, varying amounts and own transfers aren't recurring", () => {
  const rides = ["10-01", "10-02", "10-03", "11-03", "11-04"].map((d) => tx(`2026-${d}`, "GRAB", 100));
  const shop = [tx("2026-10-04", "TOPS", 75), tx("2026-11-04", "TOPS", 2432)];
  const moves = ["2026-10-01", "2026-11-01"].map((d) => tx(d, "From KBANK", 500, { direction: "credit", tx_type: "transfer_in" }));
  const blank = [tx("2026-10-01", null, 5), tx("2026-11-01", null, 5)];
  assert.deepEqual(projectRecurring([...rides, ...shop, ...moves, ...blank], "2026-12-19"), []);
});

test("money paid back isn't expected again, even when two amounts are close", () => {
  const back = [tx("2026-10-07", "ACME refund", 100), tx("2026-11-05", "ACME refund", 120)];
  const as = (tx_type: string) => projectRecurring(back.map((t) => ({ ...t, direction: "credit", tx_type })), "2026-12-19").length;
  assert.equal(as("reimbursement"), 0);
  assert.equal(as("income"), 2);
});

test("Thai descriptions are grouped, and day 31 fits shorter months", () => {
  const items = projectRecurring([tx("2026-12-31", "ค่าเช่า 12", 10), tx("2027-01-31", "ค่าเช่า 01", 10)], "2027-02-10");
  assert.deepEqual(items.map((i) => i.likelyDay), [28, 31]);
});

test("a month missing a holding reuses its previous value", () => {
  const { rows, filledMonths } = fillSnapshotGaps([
    snap("2026-10-01", "a", 100), snap("2026-12-01", "a", 120),
    snap("2026-10-01", "b", 5), snap("2026-11-01", "b", 6), snap("2026-12-01", "b", 7),
  ]);
  assert.deepEqual(filledMonths, ["2026-11"]);
  assert.deepEqual(rows.filter((r) => r.month === "2026-11-01").map((r) => r.value).sort(), [100, 6]);
});

test("holdings bought later or sold earlier aren't invented", () => {
  const { rows, filledMonths } = fillSnapshotGaps([
    snap("2026-10-01", "old", 1), snap("2026-11-01", "new", 2), snap("2026-12-01", "new", 3),
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(filledMonths, []);
});
