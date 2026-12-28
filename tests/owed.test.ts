import test from "node:test";
import assert from "node:assert/strict";
import { dueAfter, planRepayment, undatedDebt, isOwedToYou, leftAfter, maybeLoans, withValue, type OwedTx } from "../src/lib/owed.ts";

const tx = (id: string, o: Partial<OwedTx>): OwedTx => ({
  id,
  workspace_id: "p",
  occurred_at: "2026-12-01",
  description: "From SAM",
  amount: 60_000,
  direction: "credit",
  tx_type: "reimbursement",
  category: null,
  linked_tx_id: null,
  target_workspace_id: null,
  ...o,
});

test("finds money in that may be a loan", () => {
  const rows = [
    tx("named", { category: "Loan", amount: 10, occurred_at: "2026-12-05" }),
    tx("large", {}),
    tx("small", { amount: 49_999 }),
    tx("sorted", { category: "Travel" }),
    tx("settled", { category: "Loan", tx_type: "transfer" }),
    tx("moved", { linked_tx_id: "x" }),
    tx("out", { category: "Loan", direction: "debit" }),
    tx("shop", { description: "From SHOP CO" }),
  ];
  assert.deepEqual(maybeLoans(rows, (d) => d === "From SAM").map((t) => t.id), ["named", "large"]);
});

test("knows money owed to you by its name", () => {
  assert.equal(isOwedToYou({ type: "Other", name: "Sam's Debt" }), true);
  assert.equal(isOwedToYou({ type: "Other", name: "Watch" }), false);
  assert.equal(isOwedToYou({ type: "Fund", name: "Debt fund" }), false);
});

test("payments reduce what is left and never go below zero", () => {
  assert.deepEqual(leftAfter(100, 40.1), { left: 59.9 });
  assert.deepEqual(leftAfter(100, 100), { left: 0 });
  assert.ok("problem" in leftAfter(100, 101));
  assert.ok("problem" in leftAfter(100, 0));
  assert.ok("problem" in leftAfter(100, NaN));
});

test("keeps an asset the way it was entered", () => {
  assert.deepEqual(withValue({ units: 2, price_per_unit: 50, manual_value: null }, 60), { manual_value: null, price_per_unit: 30 });
  assert.deepEqual(withValue({ units: null, price_per_unit: null, manual_value: 100 }, 60), { manual_value: 60, price_per_unit: null });
});

test("only debts to people with no due date are undated", () => {
  const d = (debt_type: string, next_due_date: string | null = null) => ({ debt_type, balance: 10, next_due_date });
  assert.equal(undatedDebt([d("personal_loan"), d("other"), { ...d("personal_loan", "2027-01-01"), next_due_amount: 10 }, d("credit_card"), d("home_loan")]), 20);
});

test("a dated part leaves only the rest undated", () => {
  assert.equal(undatedDebt([{ debt_type: "personal_loan", balance: 100, next_due_date: "2027-01-31", next_due_amount: 40 }]), 60);
});

test("a repayment plan needs a real date from today on, and no more than is owed", () => {
  const plan = (date: string, amount: number) => planRepayment(100, date, amount, "2026-12-28");
  assert.deepEqual(plan("2026-12-28", 40), { due: { next_due_date: "2026-12-28", next_due_amount: 40 } });
  for (const [date, amount] of [["2026-12-27", 40], ["2027-02-30", 40], ["", 40], ["2027-01-31", 101], ["2027-01-31", 0], ["2027-01-31", NaN]] as const)
    assert.ok("problem" in plan(date, amount), `${date} ${amount}`);
});

test("a payment comes off the dated part, and clears the date once covered", () => {
  const due = { next_due_date: "2027-01-31", next_due_amount: 40 };
  assert.deepEqual(dueAfter(due, 15), { next_due_date: "2027-01-31", next_due_amount: 25 });
  // The whole debt can be passed in. Its old balance must not come back out.
  assert.deepEqual(dueAfter({ ...due, balance: 100 } as typeof due, 15), { next_due_date: "2027-01-31", next_due_amount: 25 });
  assert.deepEqual(dueAfter(due, 40), { next_due_date: null, next_due_amount: null });
  assert.deepEqual(dueAfter({ next_due_date: null, next_due_amount: null }, 5), { next_due_date: null, next_due_amount: null });
});
