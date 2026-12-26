import test from "node:test";
import assert from "node:assert/strict";
import { buildQuestions, type FlaggedTx } from "../src/lib/review-queue.ts";

let n = 0;
const tx = (o: Partial<FlaggedTx>): FlaggedTx => ({
  id: `t${++n}`,
  workspace_id: "home",
  occurred_at: "2026-06-01",
  description: "Transfer in",
  amount: 100,
  direction: "credit",
  tx_type: "income",
  category: null,
  needs_review: true,
  review_reason: "Who sent this?",
  linked_tx_id: null,
  ...o,
});
const filed = (o: Partial<FlaggedTx>) => tx({ needs_review: false, review_reason: null, category: "From Ann", ...o });

test("rows that need the same answer become one question", () => {
  const qs = buildQuestions([
    tx({ occurred_at: "2026-07-01" }),
    tx({}),
    tx({ amount: 50 }),
    tx({ workspace_id: "mine" }),
    filed({}),
  ]);
  assert.deepEqual(qs.map((q) => q.rows.length), [2, 1, 1]);
  assert.equal(qs[0].total, 200);
  assert.deepEqual(qs[0].rows.map((r) => r.occurred_at), ["2026-06-01", "2026-07-01"]);
});

test("the same amount filed one way twice before is suggested", () => {
  const [q] = buildQuestions([tx({}), filed({}), filed({})]);
  assert.deepEqual(q.suggestion, { txType: "income", category: "From Ann", sameAmount: 2 });
});

test("one earlier row, mixed names, or a matched move suggest nothing", () => {
  assert.equal(buildQuestions([tx({}), filed({})])[0].suggestion, null);
  assert.equal(buildQuestions([tx({}), filed({}), filed({ category: "From Bo" })])[0].suggestion, null);
  assert.equal(buildQuestions([tx({}), filed({ linked_tx_id: "x" }), filed({ linked_tx_id: "y" })])[0].suggestion, null);
});

test("a row told to wait has no suggestion and goes last", () => {
  const big = tx({ amount: 900, direction: "debit", tx_type: "expense" });
  const qs = buildQuestions([big, tx({})], (id) => (id === big.id ? { do: "wait" } : null));
  assert.equal(qs[1].wait, true);
  assert.equal(qs[1].suggestion, null);
});

test("a hint is used only when every row in the question agrees", () => {
  const a = tx({});
  const b = tx({});
  const yes = () => ({ do: "file" as const, txType: "reimbursement", category: "Dining" });
  assert.equal(buildQuestions([a, b], yes)[0].suggestion?.category, "Dining");
  assert.equal(buildQuestions([a, b], (id) => (id === a.id ? yes() : null))[0].suggestion, null);
});

test("a row with a category can be kept, and a linked one only that", () => {
  const [q] = buildQuestions([tx({ category: "Loan", tx_type: "transfer_in" })]);
  assert.equal(q.canKeep, true);
  assert.equal(q.suggestion, null);
  assert.equal(buildQuestions([tx({ linked_tx_id: "x" })])[0].linked, true);
});
