import { test } from "node:test";
import assert from "node:assert/strict";
import { typedByHand, worthChanges, type MonthValue, type OwnedAsset } from "../src/lib/worth-change.ts";

const assets: OwnedAsset[] = [
  { id: "fund", name: "Fund", type: "Fund" },
  { id: "usd", name: "Shares", type: "Stock" },
  { id: "cash", name: "Bank", type: "Cash" },
  { id: "home", name: "Home", type: "House" },
  { id: "late", name: "Later fund", type: "Fund" },
];
const row = (asset_id: string, month: string, value: number, units: number | null = null, price: number | null = null): MonthValue => ({
  asset_id, month: `${month}-01`, value, units, price,
});
const toBase = (n: number, id: string) => (id === "usd" ? n * 30 : n);
const sum = (o: Record<string, number>) => Object.values(o).reduce((s, n) => s + n, 0);

test("splits a month into prices, purchases, cash, edits and new holdings, and it all adds up", () => {
  const [m, ...rest] = worthChanges(
    assets,
    [
      row("fund", "2026-03", 1000, 100, 10), row("fund", "2026-04", 1650, 150, 11),
      row("usd", "2026-03", 50, 10, 5), row("usd", "2026-04", 40, 10, 4),
      row("cash", "2026-03", 500), row("cash", "2026-04", 300),
      row("home", "2026-03", 9000), row("home", "2026-04", 9500),
      row("late", "2026-04", 200),
    ],
    toBase
  );
  assert.equal(rest.length, 0);
  // Fund: the 100 units already held gained 1 each; the 50 new ones cost 11 each.
  assert.deepEqual(m.totals, { price: 100 - 300, bought: 550, cash: -200, edited: 500, new: 200, gone: 0 });
  assert.equal(m.end - m.start, sum(m.totals));
  assert.equal(m.changes[0].name, "Fund");
  assert.equal(m.changes[0].kind, "bought");
});

test("a holding that disappears is taken off, and a missing month compares with the last recorded one", () => {
  const list = worthChanges(assets, [row("fund", "2026-01", 100, 10, 10), row("cash", "2026-01", 50), row("cash", "2026-03", 80)], toBase);
  assert.deepEqual([list[0].month, list[0].from, list[0].totals.gone, list[0].totals.cash], ["2026-03", "2026-01", -100, 30]);
});

test("units that don't make up the value aren't called a price move", () => {
  const [m] = worthChanges(assets, [row("fund", "2026-01", 100, 10, 10), row("fund", "2026-02", 500, 10, 11)], toBase);
  assert.equal(m.totals.price, 0);
  assert.equal(m.totals.edited, 400);
});

test("one recorded month has nothing to compare, newest month comes first", () => {
  assert.deepEqual(worthChanges(assets, [row("cash", "2026-01", 5)], toBase), []);
  const list = worthChanges(assets, [row("cash", "2026-01", 5), row("cash", "2026-02", 6), row("cash", "2026-03", 7)], toBase);
  assert.deepEqual(list.map((m) => m.month), ["2026-03", "2026-02"]);
});

test("finds holdings with a typed value in the latest month only", () => {
  const values = [row("fund", "2026-01", 100), row("fund", "2026-02", 100, 10, 10), row("late", "2026-02", 200), row("home", "2026-02", 9000)];
  assert.deepEqual(typedByHand(assets, values, ["Fund", "Stock"]), ["Later fund"]);
});
