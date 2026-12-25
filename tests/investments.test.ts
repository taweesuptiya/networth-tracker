import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeInvestments, type Holding, type HoldingSnapshot } from "../src/lib/investments.ts";

const asset = (o: Partial<Holding>): Holding => ({ id: "a", workspace_id: "p", name: "Fund A", type: "Fund", units: 10, price_per_unit: 12, manual_value: null, currency: "THB", cost_basis: 90, ...o });
const snap = (month: string, units: number | null, price: number | null, value?: number, asset_id = "a"): HoldingSnapshot => ({ asset_id, month: `${month}-01`, units, price, value: value ?? (units ?? 0) * (price ?? 0) });
const run = (assets: Holding[], snapshots: HoldingSnapshot[], today = "2026-12-25") =>
  summarizeInvestments({ assets, snapshots, today, toBase: (n, a) => (a.currency === "USD" ? n * 30 : n) });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("splits a change into units bought and price moves, and the parts add up", () => {
  const s = run([asset({ units: 15, price_per_unit: 11 })], [snap("2026-01", 10, 10), snap("2026-02", 15, 12)]);
  const [h] = s.holdings;
  near(h.start, 100);
  near(h.added, 60); // 5 bought at 12
  near(h.priceChange, 5); // 10 × (12 − 10) + 15 × (11 − 12)
  near(h.start + h.added + h.priceChange, h.now);
  near(h.priceReturn!, 10);
  near(h.gain!, 75);
});

test("selling lowers money added", () => {
  const [h] = run([asset({ units: 4, price_per_unit: 10 })], [snap("2026-01", 10, 10)]).holdings;
  near(h.added, -60);
  near(h.priceChange, 0);
});

test("a holding first recorded later counts as added, not as a gain", () => {
  const s = run([asset({}), asset({ id: "b", name: "New", units: 5, price_per_unit: 22, cost_basis: null })], [snap("2026-01", 10, 10), snap("2026-05", 5, 20, undefined, "b")]);
  const b = s.holdings.find((h) => h.id === "b")!;
  assert.deepEqual([b.start, b.added, b.priceChange, b.firstMonth], [0, 100, 10, "2026-05"]);
  assert.deepEqual(s.noCost, ["New"]);
  near(s.gain!, 30); // Fund A only
  assert.deepEqual([s.added, s.firstRecorded], [100, 100]);
  // No cost anywhere: unknown, not zero.
  assert.equal(run([asset({ cost_basis: null })], []).gain, null);
});

test("ignores other years and this month's snapshot, and other asset types", () => {
  const s = run([asset({}), asset({ id: "c", type: "Cash", manual_value: 999 })], [snap("2025-12", 10, 1), snap("2026-01", 10, 10), snap("2026-12", 10, 99)]);
  assert.equal(s.holdings.length, 1);
  near(s.priceChange, 20);
  near(s.now, 120);
});

test("typed-in values count changes as price; foreign currency converts", () => {
  near(run([asset({ manual_value: 130, units: null, price_per_unit: null })], [snap("2026-01", null, null, 100)]).priceChange, 30);
  const usd = run([asset({ currency: "USD" })], [snap("2026-01", 10, 10)]);
  near(usd.priceChange, 600);
  near(usd.cost!, 2700);
});

test("nothing recorded: zeros and no start month", () => {
  const s = run([], []);
  assert.deepEqual([s.startMonth, s.now, s.gain, s.holdings.length], [null, 0, null, 0]);
  assert.equal(run([asset({})], []).holdings[0].priceReturn, null);
});

test("January looks back at the year just finished", () => {
  const r = run([asset({})], [snap("2026-11", 10, 10)], "2027-01-02");
  assert.equal(r.startMonth, "2026-11");
});
