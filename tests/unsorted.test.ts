import { test } from "node:test";
import assert from "node:assert/strict";
import { filingError, lookUpReason, summarizeUnsorted, type UnsortedTx } from "../src/lib/unsorted.ts";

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
  assert.deepEqual(s.rows.map((r) => r.clue), [{ kind: "card-bill", paidOn: "2026-10-02", accountId: null, saved: 0 }, null]);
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

test("a card bill is refiled only once most of its purchases are saved", () => {
  const card = tx("cc_payment_received", 1000, { category: "Credit Card Payment", account_id: "c1" });
  const bought = (amount: number, o: Partial<UnsortedTx> = {}) => tx("expense", amount, { category: "Dining", account_id: "c1", occurred_at: "2026-09-01", ...o });
  const advice = (rows: UnsortedTx[]) => summarizeUnsorted([tx("expense", 1000), card, ...rows]).rows[0].advice;
  assert.deepEqual(advice([bought(500), bought(300)]), { do: "file", txType: "cc_payment", category: "Credit Card Payment", sure: true });
  assert.deepEqual(advice([bought(500), bought(299)]), { do: "wait" });
  // Another card, an older month and a purchase after the bill don't count.
  assert.deepEqual(advice([bought(900, { account_id: "c2" }), bought(900, { occurred_at: "2026-07-01" }), bought(900, { occurred_at: "2026-09-30" })]), { do: "wait" });
});

test("money in that matches a purchase days apart is suggested as a payback, once", () => {
  const hotel = tx("expense", 143.3, { category: "Travel", description: "HOTEL", occurred_at: "2026-09-27" });
  const s = summarizeUnsorted([hotel, tx("income", 143), tx("income", 143)]);
  assert.deepEqual(s.rows.map((r) => r.clue?.kind ?? null), ["payback", null]);
  assert.deepEqual(s.rows[0].advice, { do: "file", txType: "reimbursement", category: "Travel", sure: false });
  assert.deepEqual(clues([{ ...hotel, occurred_at: "2026-09-25" }, tx("income", 143)]), [null]);
  assert.deepEqual(clues([{ ...hotel, workspace_id: "other" }, tx("income", 143)]), [null]);
});

test("the bank's own code points to a category when most rows agree", () => {
  const past = (category: string, i: number) => tx("expense", 10 + i * 5, { category, description: "Payment (ABCDE) 1" });
  const open = tx("expense", 500, { description: "Pay for goods (ABCDE)" });
  assert.deepEqual(clues([past("Bills", 1), past("Bills", 2), past("Bills", 3), past("Bills", 4), past("Food", 5), open]), [{ kind: "same-code", category: "Bills", times: 4, of: 5 }]);
  assert.deepEqual(clues([past("Bills", 1), past("Bills", 2), past("Bills", 3), past("Food", 4), past("Food", 5), open]), [null]);
  assert.deepEqual(clues([past("Bills", 1), past("Bills", 2), open]), [null]);
});

test("a suggestion is sure only after the same row was sorted twice", () => {
  const past = () => tx("income", 80, { description: "Transfer in 014", category: "From Alex" });
  const open = tx("income", 80, { description: "Transfer in" });
  const sure = (rows: UnsortedTx[]) => { const a = summarizeUnsorted(rows).rows[0].advice; return a?.do === "file" && a.sure; };
  assert.equal(sure([past(), open]), false);
  assert.equal(sure([past(), past(), open]), true);
});

test("a filing needs a type that fits the money's direction, and a category", () => {
  assert.equal(filingError("debit", "expense", "Dining"), null);
  assert.ok(filingError("debit", "income", "Dining"));
  assert.ok(filingError("credit", "expense", "Dining"));
  assert.ok(filingError("debit", "auto", "Dining"));
  assert.ok(filingError("debit", "expense", "  "));
  assert.ok(filingError("debit", "expense", "x".repeat(61)));
});

test("a maybe stops waiting once most cards show other payments either side", () => {
  const bill = tx("cc_payment", 41812, { description: "Transfer out (X) 024-1", category: "Credit Card Payment" });
  const paid = (account_id: string, occurred_at: string, amount = 500) => tx("cc_payment_received", amount, { account_id, occurred_at, category: "Credit Card Payment" });
  const row = (cards: UnsortedTx[]) => summarizeUnsorted([bill, tx("expense", 79200, { occurred_at: "2026-08-31" }), ...cards]).rows[0];
  const both = (id: string) => [paid(id, "2026-08-28"), paid(id, "2026-09-29")];
  const most = row([...both("a"), ...both("b"), paid("c", "2026-09-20")]);
  assert.deepEqual([most.clue, most.advice], [{ kind: "maybe-card-bill", ruledOut: ["a", "b"], left: ["c"] }, null]);
  assert.match(lookUpReason(most, (id) => `Card ${id}`)!, /isn't on Card a or Card b: .* gone to Card c, or to a person\.$/);
  assert.equal(lookUpReason(row([]), String), null);
  // Half the cards, a side with no payment, or a gap too long to rule out: still wait.
  assert.deepEqual(row([...both("a"), paid("c", "2026-09-20")]).advice, { do: "wait" });
  assert.deepEqual(row([paid("a", "2026-08-28")]).advice, { do: "wait" });
  assert.deepEqual(row([paid("a", "2026-04-02"), paid("a", "2026-09-29")]).advice, { do: "wait" });
  assert.deepEqual(row([]).advice, { do: "wait" });
});
