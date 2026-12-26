import { test } from "node:test";
import assert from "node:assert/strict";
import { daysBetween, parseTrip, suggestTrips, summarizeTrip, type TripTx } from "../src/lib/trip.ts";

let n = 0;
const tx = (occurred_at: string, amount: number, category: string | null, o: Partial<TripTx> = {}): TripTx => ({
  id: `t${n++}`,
  workspace_id: "w",
  occurred_at,
  description: "Shop",
  amount,
  direction: "debit",
  tx_type: "expense",
  category,
  target_workspace_id: null,
  ...o,
});
const run = (transactions: TripTx[], chosen: string[] = []) =>
  summarizeTrip({ transactions, from: "2026-05-10", to: "2026-05-14", chosen });

test("only usable dates are accepted", () => {
  assert.deepEqual(parseTrip("2026-05-10", "2026-05-14"), { from: "2026-05-10", to: "2026-05-14" });
  for (const [a, b] of [["2026-02-30", "2026-03-02"], ["2026-05-14", "2026-05-10"], ["2026-01-01", "2026-12-31"], ["x", "y"]])
    assert.equal(parseTrip(a, b), null);
  assert.equal(parseTrip(undefined, "2026-05-10"), null);
  assert.equal(daysBetween("2026-05-10", "2026-05-14"), 5);
});

test("counts spending on both end days and leaves out home and work costs", () => {
  const s = run([
    tx("2026-05-09", 1, "Dining"),
    tx("2026-05-10", 100, "Dining"),
    tx("2026-05-14", 50, null),
    tx("2026-05-12", 40, "Travel"),
    tx("2026-05-12", 900, "Mortgage"),
    tx("2026-05-12", 900, "Business Spending"),
    tx("2026-05-12", 900, "Food", { target_workspace_id: "x" }),
    tx("2026-05-12", 30, "Dining", { tx_type: "reimbursement", direction: "credit" }),
    tx("2026-05-15", 1, "Dining"),
  ]);
  assert.equal(s.spent, 190);
  assert.equal(s.paidBack, 30);
  assert.equal(s.perDay, 30); // travel left out
  assert.deepEqual(s.categories.map((c) => c.category), ["Dining", "No category", "Travel"]);
});

test("a normal day comes from the 90 days before, without travel", () => {
  const s = run([tx("2026-02-09", 900, "Dining"), tx("2026-02-08", 5000, "Dining"), tx("2026-04-01", 700, "Travel"), tx("2026-04-02", 9000, null)]);
  assert.equal(s.usualPerDay, 10);
  assert.equal(run([]).usualPerDay, null);
});

test("bookings count only once chosen, and only from the 180 days before", () => {
  const a = tx("2026-03-01", 400, "Travel");
  const b = tx("2026-04-01", 100, "Travel");
  const old = tx("2025-10-01", 999, "Travel");
  const s = run([a, b, old, tx("2026-05-11", 10, "Dining")], [a.id, old.id]);
  assert.deepEqual(s.bookings.map((x) => [x.id, x.chosen]), [[b.id, false], [a.id, true]]);
  assert.equal(s.booked, 400);
  assert.equal(s.total, 410);
});

test("finds trips from runs of foreign payments", () => {
  const f = (d: string, description: string) => ({ occurred_at: d, description, tx_type: "expense" });
  assert.deepEqual(
    suggestTrips([
      f("2026-05-10", "CAFE EUR 3"),
      f("2026-05-14", "CAFE (EUR 4)"),
      f("2026-06-20", "Flight IDR"),
      f("2026-07-01", "QR Cross Border Payment"),
      f("2026-07-02", "QR Cross Border Payment"),
      f("2026-08-01", "App USD 3"),
      f("2026-08-02", "App USD 3"),
    ]),
    [{ from: "2026-07-01", to: "2026-07-02" }, { from: "2026-05-10", to: "2026-05-14" }]
  );
});
