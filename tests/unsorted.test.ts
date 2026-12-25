import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeUnsorted, type UnsortedTx } from "../src/lib/unsorted.ts";

let n = 0;
const tx = (tx_type: string, amount: number, o: Partial<UnsortedTx> = {}): UnsortedTx => ({ id: `t${String(++n).padStart(3, "0")}`, workspace_id: "m", occurred_at: "2026-09-29", description: "Transfer out (X)", amount, tx_type, direction: ["income", "reimbursement", "cc_payment_received"].includes(tx_type) ? "credit" : "debit", category: null, ...o });
const clues = (rows: UnsortedTx[]) => summarizeUnsorted(rows).rows.map((r) => r.clue);

test("lists only rows that count and have no category, largest first", () => {
  const s = summarizeUnsorted([tx("expense", 5), tx("expense", 9, { category: " " }), tx("expense", 7, { category: "Dining" }), tx("transfer", 8), tx("cc_payment", 8), tx("income", 6), tx("reimbursement", 1), tx("auto", 2), tx("auto", 3, { direction: "credit" })]);
  assert.deepEqual(s.rows.map((r) => r.tx.amount), [9, 6, 5, 3, 2, 1]);
  assert.deepEqual([s.spending, s.moneyIn], [16, 7]);
});

test("a bill the card statement shows being paid is confirmed, once", () => {
  const card = tx("cc_payment_received", 194.57, { category: "Credit Card Payment", occurred_at: "2026-10-02" });
  const s = summarizeUnsorted([tx("expense", 194), tx("expense", 194), card]);
  assert.deepEqual(s.rows.map((r) => r.clue), [{ kind: "card-bill", paidOn: "2026-10-02" }, null]);
  assert.deepEqual(s.cardBills, { count: 1, total: 194 });
  assert.deepEqual(clues([tx("expense", 194), { ...card, occurred_at: "2026-10-05" }]), [null]);
  assert.deepEqual(clues([tx("income", 194), card]), [null]);
});

test("a large transfer worded like earlier bills is only a maybe", () => {
  const bill = tx("cc_payment", 41812, { description: "Transfer out (X) 024-1", category: "Credit Card Payment" });
  const s = summarizeUnsorted([bill, tx("expense", 79200), tx("expense", 9999), tx("expense", 50000, { description: "Transfer out (X) 004-2" })]);
  assert.deepEqual(s.rows.map((r) => [r.tx.amount, r.clue?.kind ?? null]), [[79200, "maybe-card-bill"], [50000, null], [9999, null]]);
  assert.deepEqual([s.cardBills.count, s.maybeCardBills], [0, { count: 1, total: 79200 }]);
});

test("the same wording and amount as sorted rows names their category", () => {
  const past = (category: string, o: Partial<UnsortedTx> = {}) => tx("income", 80, { description: "Transfer in 014-1", category, ...o });
  const open = tx("income", 80, { description: "Transfer in" });
  assert.deepEqual(clues([past("From Jane"), past("From Jane"), open]), [{ kind: "same-as-before", category: "From Jane", times: 2 }]);
  assert.deepEqual(clues([past("From Jane"), past("Other"), open]), [null]);
  assert.deepEqual(clues([past("From Jane", { amount: 90 }), open]), [null]);
  assert.deepEqual(clues([past("From Jane"), { ...open, description: null }]), [null]);
});
