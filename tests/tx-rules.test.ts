import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateMonthly, classify, isMoveOut, type Rule } from "../src/lib/tx-rules.ts";

const rule = (r: Partial<Rule>): Rule => ({
  ...r,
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

test("no rule: card payment, card refund, unsorted money in, spending", () => {
  assert.equal(classify([tx("PAYMENT THANK YOU", "credit")], [], "credit_card")[0].tx_type, "cc_payment_received");
  const refund = classify([tx("REFUND SHOP X", "credit")], [], "credit_card")[0];
  assert.equal(refund.tx_type, "reimbursement");
  assert.equal(refund.needs_review, true);
  const moneyIn = classify([tx("Transfer in (IORSDT)", "credit")], [], "savings")[0];
  assert.equal(moneyIn.tx_type, "auto");
  assert.equal(moneyIn.needs_review, true);
  const spend = classify([tx("X")], [], "savings")[0];
  assert.equal(spend.tx_type, "expense");
  assert.equal(spend.needs_review, false);
});

test("monthly sums: reimbursements net off, transfers and card payments skipped", () => {
  const rows = [
    { occurred_at: "2026-12-01", amount: 1000, direction: "credit" as const, tx_type: "income", category: "Salary" },
    { occurred_at: "2026-12-02", amount: 300, direction: "debit" as const, tx_type: "expense", category: "Travel" },
    { occurred_at: "2026-12-03", amount: 100, direction: "credit" as const, tx_type: "reimbursement", category: "Travel" },
    { occurred_at: "2026-12-04", amount: 500, direction: "debit" as const, tx_type: "transfer", category: null, target_workspace_id: "ws-marriage" },
    { occurred_at: "2026-12-04", amount: 700, direction: "debit" as const, tx_type: "transfer", category: null },
    { occurred_at: "2026-12-05", amount: 200, direction: "debit" as const, tx_type: "cc_payment", category: null },
    { occurred_at: "2026-12-06", amount: 50, direction: "credit" as const, tx_type: "transfer_in", category: null },
  ];
  const [m] = aggregateMonthly(rows);
  assert.equal(m.month, "2026-12");
  assert.equal(m.income, 1050);
  assert.equal(m.earned_income, 1000);
  assert.equal(m.moved_in, 50);
  assert.equal(m.moved_out, 500);
  assert.equal(m.expense, 200);
  assert.equal(m.expense_by_category.get("Travel"), 200);
  assert.equal(m.net, 1050 - 200 - 500);
});

test("rule amount range: only the 65,000 payment matches", () => {
  const rules = [rule({ id: "loan", pattern: "Transfer out (SW)", min_amount: 60000, max_amount: 70000, split_principal: true, set_category: "Mortgage" })];
  assert.equal(classify([tx("Transfer out (SW)", "debit", 500)], rules, "savings")[0].matched_rule_id, null);
  const r = classify([tx("Transfer out (SW)", "debit", 65000)], rules, "savings")[0];
  assert.equal(r.matched_rule_id, "loan");
  assert.equal(r.category, "Mortgage");
  // No principal in the description yet: kept, but on Needs a look.
  assert.equal(r.principal_amount, null);
  assert.equal(r.needs_review, true);
});

test("loan payment: principal read from the description", () => {
  const rules = [rule({ id: "loan", pattern: "home loan", split_principal: true })];
  const r = classify([tx("Krungthai home loan auto-payment (principal 29,585.16, interest 35,414.84)", "debit", 65000)], rules, "savings")[0];
  assert.equal(r.principal_amount, 29585.16);
  assert.equal(r.needs_review, false);
  const [m] = aggregateMonthly([
    { occurred_at: "2026-12-01", amount: 65000, direction: "debit", tx_type: "expense", category: "Mortgage", principal_amount: 29585.16 },
  ]);
  assert.equal(Math.round(m.expense * 100) / 100, 35414.84);
  assert.equal(m.debt_principal, 29585.16);
});

test("rule with a target workspace makes a transfer out to it", () => {
  const rules = [rule({ id: "mv", pattern: "To KTB TAWEESUP", set_tx_type: "expense", target_workspace_id: "ws-marriage" })];
  const r = classify([tx("To KTB TAWEESUP", "debit", 80000)], rules, "savings")[0];
  assert.equal(r.tx_type, "transfer");
  assert.equal(r.target_workspace_id, "ws-marriage");
});

test("rule with a target, set to expense with a category, stays spending linked to it", () => {
  const rules = [
    rule({ id: "mv", priority: 15, pattern: "KTB.*TAWEESUP", match_type: "regex", set_tx_type: "transfer", set_category: "To Marriage", target_workspace_id: "ws-marriage" }),
    rule({ id: "home", priority: 14, pattern: "KTB.*TAWEESUP", match_type: "regex", applies_to_direction: "debit", set_tx_type: "expense", set_category: "Housing", min_amount: 80000, max_amount: 80000, target_workspace_id: "ws-marriage" }),
  ];
  for (const d of ["To KTB TAWEESUP", "To KTB X5414 TAWEESUP TIYAWONGM++ Transfer Withdrawal", "To KTB TAWEESUP (joint account) (KBank stmt)"]) {
    const r = classify([tx(d, "debit", 80000)], rules, "savings")[0];
    assert.equal(r.tx_type, "expense");
    assert.equal(r.category, "Housing");
    assert.equal(r.target_workspace_id, "ws-marriage");
    assert.equal(isMoveOut(r), true);
    const [m] = aggregateMonthly([{ occurred_at: "2026-12-28", amount: 80000, direction: "debit", tx_type: r.tx_type, category: r.category ?? null, target_workspace_id: r.target_workspace_id }]);
    assert.equal(m.expense, 80000);
    assert.equal(m.moved_out, 0);
    assert.equal(m.net, -80000);
  }
  // Any other amount is still a plain transfer.
  for (const amt of [79999.99, 80000.01, 160000]) {
    const r = classify([tx("To KTB TAWEESUP", "debit", amt)], rules, "savings")[0];
    assert.equal(r.tx_type, "transfer");
    assert.equal(r.category, "To Marriage");
    assert.equal(r.target_workspace_id, "ws-marriage");
  }
  // The card account and ordinary spending are untouched.
  assert.equal(classify([tx("To UOBT TAWEESUP", "debit", 80000)], rules, "savings")[0].matched_rule_id, null);
  assert.equal(isMoveOut({ tx_type: "expense", direction: "debit", target_workspace_id: null }), false);
});

test("category names: aliases and other capitals map to the budget name", () => {
  const aliases = [
    { alias: "Grab Transport", category: "Grab Food + Transport" },
    { alias: "Food", category: "Dining" },
  ];
  const [a, b, c] = classify(
    [
      { ...tx("GRAB"), category: "grab transport" },
      { ...tx("CAFE"), category: "dining" },
      { ...tx("SHOP"), category: "Household items" },
    ],
    [],
    "credit_card",
    { aliases }
  );
  assert.equal(a.category, "Grab Food + Transport");
  assert.equal(b.category, "Dining");
  assert.equal(c.category, "Household items");
});

test("unsorted money in and investments stay out of income and spending", () => {
  const [m] = aggregateMonthly([
    { occurred_at: "2026-12-01", amount: 1000, direction: "credit", tx_type: "auto", category: null },
    { occurred_at: "2026-12-02", amount: 240000, direction: "debit", tx_type: "asset_buy", category: null },
    { occurred_at: "2026-12-03", amount: 50000, direction: "credit", tx_type: "asset_sell", category: null },
    { occurred_at: "2026-12-04", amount: 300, direction: "debit", tx_type: "auto", category: "Dining" },
  ]);
  assert.equal(m.income, 0);
  assert.equal(m.unsorted_in, 1000);
  assert.equal(m.invested, 190000);
  assert.equal(m.expense, 300);
});
