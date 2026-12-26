import test from "node:test";
import assert from "node:assert/strict";
import { findRuleIdeas, type FiledTx, type Outcome } from "../src/lib/rule-ideas.ts";

let n = 0;
const tx = (description: string, category: string | null = "Dining", o: Partial<FiledTx> = {}): FiledTx => ({
  id: `t${++n}`,
  workspace_id: "p",
  occurred_at: "2026-11-01",
  description,
  amount: 10,
  direction: "debit",
  tx_type: "expense",
  category,
  linked_tx_id: null,
  target_workspace_id: null,
  principal_amount: null,
  ...o,
});
const three = (d: string, c: string | null = "Dining", o: Partial<FiledTx> = {}) => [1, 2, 3].map(() => tx(d, c, o));
const find = (rows: FiledTx[], outcome: (t: FiledTx) => Outcome = () => null) => findRuleIdeas(rows, "2026-12-26", outcome);

test("a payee filed the same way three times makes a rule", () => {
  const [idea] = find([tx("CAFE ONE 123 (June)"), tx("Cafe One 456"), tx("Cafe One 789")]);
  assert.deepEqual(
    [idea.pattern, idea.txType, idea.category, idea.times, idea.priority, idea.now],
    ["CAFE ONE", "expense", "Dining", 3, 200, null]
  );
  assert.deepEqual(find([tx("Cafe One"), tx("Cafe One")]), []);
});

test("mixed, unsorted, linked, old or nameless rows make none", () => {
  assert.deepEqual(find([...three("Shop"), tx("Shop", "Gifts")]), []);
  assert.deepEqual(find(three("Shop", null)), []);
  assert.deepEqual(find(three("Shop", "Dining", { linked_tx_id: "x" })), []);
  assert.deepEqual(find(three("Shop", "Mortgage", { principal_amount: 5 })), []);
  assert.deepEqual(find(three("Shop", "Dining", { occurred_at: "2026-01-01" })), []);
  assert.deepEqual(find(three("2C2 99")), []);
});

test("text that also catches another kind of payment is dropped", () => {
  assert.deepEqual(find([...three("Grand"), tx("Grand Hotel", "Travel")]), []);
});

test("nothing to do when the rules already agree, and a rule that differs is overtaken", () => {
  assert.deepEqual(find(three("Shop"), () => ({ tx_type: "expense", category: "dining ", priority: 40 })), []);
  const [idea] = find(three("Shop"), () => ({ tx_type: "expense", category: "Bills", priority: 40 }));
  assert.deepEqual([idea.priority, idea.now?.category], [39, "Bills"]);
});
