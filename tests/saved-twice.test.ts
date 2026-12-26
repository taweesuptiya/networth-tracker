import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameCharge, findSavedTwice, shopKey, type SavedTx } from "../src/lib/saved-twice.ts";

let n = 0;
const tx = (workspace_id: string, occurred_at: string, amount: number, description = "SHOP ONE", o: Partial<SavedTx> = {}): SavedTx => ({ id: `t${String(++n).padStart(3, "0")}`, workspace_id, occurred_at, amount, description, category: null, linked_tx_id: null, ...o });
const days = (rows: SavedTx[]) => findSavedTwice(rows).pairs.map((p) => [p.first.occurred_at.slice(8), p.second.occurred_at.slice(8)]);

test("finds a charge saved by purchase day in one workspace and posting day in the other", () => {
  const s = findSavedTwice([tx("p", "2026-02-28", 469, "APPLE.COM/BILL CORK"), tx("m", "2026-03-02", 469, "Apple.com/bill 0800"), tx("p", "2026-02-10", 50)]);
  assert.equal(s.pairs.length, 1);
  assert.deepEqual([s.pairs[0].first.workspace_id, s.pairs[0].second.workspace_id, s.total], ["p", "m", 469]);
  assert.deepEqual(s.months, [{ month: "2026-03", count: 1, total: 469 }]);
});

test("same workspace, another shop, another amount or too many days apart: not a pair", () => {
  assert.deepEqual(days([tx("p", "2026-03-01", 80), tx("p", "2026-03-01", 80)]), []);
  assert.deepEqual(days([tx("p", "2026-03-01", 80, "KOFFA"), tx("m", "2026-03-02", 80, "TRANSFER")]), []);
  assert.deepEqual(days([tx("p", "2026-03-01", 80), tx("m", "2026-03-02", 80.01)]), []);
  assert.deepEqual(days([tx("p", "2026-03-01", 80), tx("m", "2026-03-05", 80)]), []);
  assert.deepEqual(days([tx("p", "2026-03-01", 80, "123"), tx("m", "2026-03-01", 80, null as never)]), []);
});

test("each row is used once, and a linked move is left alone", () => {
  assert.deepEqual(days([tx("p", "2026-03-20", 124), tx("p", "2026-03-21", 124), tx("p", "2026-03-25", 124), tx("m", "2026-03-23", 124), tx("m", "2026-03-23", 124)]), [["20", "23"], ["21", "23"]]);
  assert.deepEqual(days([tx("p", "2026-03-01", 80, "A SHOP", { linked_tx_id: "x" }), tx("m", "2026-03-01", 80, "A SHOP")]), []);
});

test("shop key keeps Thai letters and ignores case, digits and spacing", () => {
  assert.equal(shopKey("7-Eleven #123"), "eleve");
  assert.equal(shopKey("ร้านกาแฟ 12"), "ร้านก");
  assert.equal(findSavedTwice([]).total, 0);
});

test("a copy is set aside only when the two rows still look like one purchase", () => {
  const a = { id: "a", workspace_id: "w1", occurred_at: "2026-03-10", description: "CAFE ONE", amount: 120.5, category: null, linked_tx_id: null };
  const b = { ...a, id: "b", workspace_id: "w2", occurred_at: "2026-03-12", description: "Cafe One 2" };
  assert.equal(isSameCharge(a, b), true);
  for (const change of [{ workspace_id: "w1" }, { amount: 120 }, { occurred_at: "2026-03-14" }, { description: "OTHER" }, { linked_tx_id: "x" }])
    assert.equal(isSameCharge(a, { ...b, ...change }), false);
  assert.equal(isSameCharge({ ...a, description: "" }, { ...b, description: "" }), false);
});

test("once a copy is set aside, a later purchase of the same amount isn't flagged", () => {
  const row = (id: string, ws: string, day: string) => ({ id, workspace_id: ws, occurred_at: day, description: "RIDE", amount: 123, category: "Transport", linked_tx_id: null, tx_type: "expense" });
  const rows = [row("p1", "p", "2026-03-20"), row("m1", "m", "2026-03-23"), row("p2", "p", "2026-03-26")];
  assert.deepEqual(findSavedTwice(rows).pairs.map((x) => [x.first.id, x.second.id]), [["p1", "m1"]]);
  for (const id of ["p1", "m1"]) {
    const after = rows.map((r) => (r.id === id ? { ...r, tx_type: "transfer", category: "Saved twice" } : r));
    assert.equal(findSavedTwice(after).pairs.length, 0);
  }
});
