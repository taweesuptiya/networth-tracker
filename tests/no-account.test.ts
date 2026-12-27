import test from "node:test";
import assert from "node:assert/strict";
import { batchRows, unlockedBy, type HomeAccount, type PlacedTx } from "../src/lib/no-account.ts";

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

test("rows saved in one upload follow what the rest of it shows", () => {
  const at = (created_at: string, ...names: string[]) => names.map((d) => tx(d, null, { created_at }));
  const statement = at("u1", "To A", "From B", "To C", "Noodles", "Tea");
  const list = batchRows([...known, ...statement], accounts);
  assert.deepEqual(list.map((b) => [b.accountId, b.reason, b.rows.length]), [["bank", "bank-move", 3], ["bank", "same-upload", 2]]);
  // Too few hints: kept together, with the account left open.
  const card = at("u2", "Noodles", "Tea", "Cake", "Bread", "To A");
  const open = batchRows([...known, ...card], accounts).find((b) => b.upload)!;
  assert.deepEqual([open.accountId, open.month, open.rows.length], [null, null, 4]);
  // Hints that disagree, or an upload of a few rows, settle nothing.
  const mixed = at("u3", "To A", "Cafe 1", "Noodles", "Tea", "Cake");
  assert.equal(batchRows([...known, ...mixed], accounts).find((b) => b.rows.length === 4)!.accountId, null);
  assert.equal(batchRows([...known, ...at("u4", "To A", "From B", "Tea")], accounts).at(-1)!.month, "2026-07");
  // Another workspace saved at the same moment is another upload.
  const away = tx("Tea", null, { created_at: "u1", workspace_id: "m" });
  assert.equal(batchRows([...known, ...statement, away], accounts).at(-1)!.accountId, null);
});

test("an upload whose days add up to a card's bill belongs to that card", () => {
  const rows = ["01", "03", "05", "07", "09", "25"].map((d, i) =>
    tx(`Shop number ${"abcdef"[i].repeat(5)}`, null, { created_at: "u9", occurred_at: `2026-07-${d}`, amount: 100.1 + i, direction: "debit" })
  );
  const bill = (amount: number, account: string, on = "2026-07-20") => tx("Thank you", account, { tx_type: "cc_payment_received", direction: "credit", amount, occurred_at: on });
  const first = (...bills: PlacedTx[]) => batchRows([...known, ...bills, ...rows], accounts)[0];
  const sum = 510.5; // the first five rows
  const b = first(bill(sum, "red"));
  assert.deepEqual([b.accountId, b.reason, b.rows.length, b.bill?.rows, b.bill?.amount], ["red", "bill-total", 6, 5, sum]);
  assert.equal(first(bill(sum + 0.01, "red")).accountId, null);
  assert.equal(first(bill(sum, "red", "2026-07-08")).accountId, null);
  assert.equal(first(bill(sum, "red", "2026-09-20")).accountId, null);
  assert.equal(first(bill(sum, "red"), bill(sum, "blue")).accountId, null);
});

test("a shop name alone doesn't split an upload, and placing rows can unlock more", () => {
  const at = (created_at: string, ...names: string[]) => names.map((d) => tx(d, null, { created_at }));
  const mixed = at("v1", "Cafe 1", "Noodles", "Tea", "Cake", "Bread");
  assert.deepEqual(batchRows([...known, ...mixed], accounts).map((b) => [b.accountId, b.rows.length]), [[null, 5]]);
  assert.equal(unlockedBy(batchRows([...known, ...mixed], accounts), mixed, accounts), 0);
  // The first upload is named by its hints, and its shops then name the second.
  const rows = [...known, ...at("v2", "Cafe 1", "Cafe 2", "Noodles", "Tea", "Cake"), ...at("v3", "Noodles", "Tea", "Cake", "Bread", "Rice")];
  const now = batchRows(rows, accounts);
  assert.deepEqual(now.map((b) => [b.accountId, b.rows.length]), [["red", 3], ["red", 2], [null, 5]]);
  assert.equal(unlockedBy(now, rows, accounts), 5);
});
