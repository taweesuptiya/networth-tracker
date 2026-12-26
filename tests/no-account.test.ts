import test from "node:test";
import assert from "node:assert/strict";
import { batchRows, type HomeAccount, type PlacedTx } from "../src/lib/no-account.ts";

const accounts: HomeAccount[] = [
  { id: "bank", name: "Alpha Saving", type: "savings", workspace_id: "p" },
  { id: "spare", name: "Spare saving", type: "savings", workspace_id: "p" },
  { id: "red", name: "Beta Red", type: "credit_card", workspace_id: "p" },
  { id: "blue", name: "Beta Blue", type: "credit_card", workspace_id: "p" },
  { id: "gold", name: "Gamma Card", type: "credit_card", workspace_id: "p" },
];
let n = 0;
const tx = (description: string, account_id: string | null = null, o: Partial<PlacedTx> = {}): PlacedTx => ({
  id: `t${String(++n).padStart(3, "0")}`,
  workspace_id: "p",
  account_id,
  occurred_at: "2026-07-01",
  description,
  amount: 10,
  tx_type: "expense",
  ...o,
});
const known = [tx("From Somebody", "bank"), tx("Cafe 12", "red"), tx("Shop", "red"), tx("Shop", "blue")];
const guessFor = (t: PlacedTx) => {
  const [b] = batchRows([...known, t], accounts);
  return [b.accountId, b.reason];
};

test("the same payee on one account before is the best clue", () => {
  assert.deepEqual(guessFor(tx("CAFE 99")), ["red", "same-name"]);
  assert.deepEqual(guessFor(tx("Shop")), [null, null]);
  assert.deepEqual(guessFor(tx("Cafe 99", null, { workspace_id: "m" })), [null, null]);
});

test("bank moves and card bills go to the savings account in use", () => {
  assert.deepEqual(guessFor(tx("To Gamma Card")), ["bank", "bank-move"]);
  assert.deepEqual(guessFor(tx("Gamma payment", null, { tx_type: "cc_payment" })), ["bank", "bank-move"]);
  assert.deepEqual(guessFor(tx("Tokyo cafe")), [null, null]);
});

test("an account's name counts only when it means one account", () => {
  assert.deepEqual(guessFor(tx("Hotel (gamma alert)")), ["gold", "named"]);
  assert.deepEqual(guessFor(tx("Hotel (beta alert)")), [null, null]);
});

test("rows with no clue are split by month, newest first, after the likely ones", () => {
  const list = batchRows([...known, tx("A", null, { occurred_at: "2026-06-03" }), tx("B"), tx("C"), tx("To X")], accounts);
  assert.deepEqual(list.map((b) => [b.month, b.rows.length, b.total]), [[null, 1, 10], ["2026-07", 2, 20], ["2026-06", 1, 10]]);
  assert.deepEqual(batchRows(known, accounts), []);
});
