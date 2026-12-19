import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateMonthly, classify, type Rule } from "../src/lib/tx-rules.ts";

const rule = (r: Partial<Rule>): Rule => ({
  id: r.id ?? "r",
  priority: r.priority ?? 100,
  pattern: r.pattern ?? "",
  match_type: r.match_type ?? "contains",
  applies_to_account_type: r.applies_to_account_type ?? "all",
  applies_to_direction: r.applies_to_direction ?? "all",
  set_tx_type: r.set_tx_type ?? "expense",
  set_category: r.set_category ?? null,
  enabled: r.enabled ?? true,
});
const tx = (description: string, direction: "credit" | "debit" = "debit", amount = 100) => ({
  date: "2026-12-01",
  description,
  amount,
  currency: "THB",
  direction,
});

test("first matching rule by priority wins", () => {
  const rules = [
    rule({ id: "late", priority: 50, pattern: "netflix", set_category: "Fun" }),
    rule({ id: "early", priority: 10, pattern: "NETFLIX", set_category: "Subscriptions" }),
  ];
  const [r] = classify([tx("NETFLIX.COM")], rules, "credit_card");
  assert.equal(r.matched_rule_id, "early");
  assert.equal(r.category, "Subscriptions");
});

test("rules respect account type, direction and enabled", () => {
  const rules = [
    rule({ id: "off", pattern: "PAY", enabled: false }),
    rule({ id: "sav", pattern: "PAY", applies_to_account_type: "savings" }),
    rule({ id: "in", pattern: "PAY", applies_to_direction: "credit", set_tx_type: "income" }),
  ];
  assert.equal(classify([tx("PAYROLL")], rules, "credit_card")[0].matched_rule_id, null);
  assert.equal(classify([tx("PAYROLL", "credit")], rules, "credit_card")[0].matched_rule_id, "in");
});

test("regex rules match, bad regex never matches", () => {
  const rules = [rule({ id: "bad", pattern: "(", match_type: "regex" }), rule({ id: "ok", pattern: "^From [A-Z]+", match_type: "regex" })];
  assert.equal(classify([tx("From KBANK MR. A", "credit")], rules, "savings")[0].matched_rule_id, "ok");
});

test("no rule: card credit is a card payment received, otherwise by direction", () => {
  assert.equal(classify([tx("X", "credit")], [], "credit_card")[0].tx_type, "cc_payment_received");
  assert.equal(classify([tx("X", "credit")], [], "savings")[0].tx_type, "income");
  assert.equal(classify([tx("X")], [], "savings")[0].tx_type, "expense");
});

test("monthly sums: reimbursements net off, transfers and card payments skipped", () => {
  const rows = [
    { occurred_at: "2026-12-01", amount: 1000, direction: "credit" as const, tx_type: "income", category: "Salary" },
    { occurred_at: "2026-12-02", amount: 300, direction: "debit" as const, tx_type: "expense", category: "Travel" },
    { occurred_at: "2026-12-03", amount: 100, direction: "credit" as const, tx_type: "reimbursement", category: "Travel" },
    { occurred_at: "2026-12-04", amount: 500, direction: "debit" as const, tx_type: "transfer", category: null },
    { occurred_at: "2026-12-05", amount: 200, direction: "debit" as const, tx_type: "cc_payment", category: null },
    { occurred_at: "2026-12-06", amount: 50, direction: "credit" as const, tx_type: "transfer_in", category: null },
  ];
  const [m] = aggregateMonthly(rows);
  assert.equal(m.month, "2026-12");
  assert.equal(m.income, 1050);
  assert.equal(m.expense, 200);
  assert.equal(m.expense_by_category.get("Travel"), 200);
});
