import { test } from "node:test";
import assert from "node:assert/strict";
import { listBills, settle, type BillDebt, type BillPayment } from "../src/lib/bills.ts";

const debt = (id: string, o: Partial<BillDebt> = {}): BillDebt => ({
  id,
  workspace_id: "w",
  name: `Card ${id}`,
  lender: "BankA",
  debt_type: "credit_card",
  account_ref: id,
  balance: 100,
  balance_as_of: "2026-05-01",
  next_due_date: "2026-05-20",
  next_due_amount: 100,
  ...o,
});
const pay = (o: Partial<BillPayment> = {}): BillPayment => ({
  workspace_id: "w",
  occurred_at: "2026-05-05",
  description: "To BankA",
  amount: 100,
  direction: "debit",
  tx_type: "cc_payment",
  category: null,
  ...o,
});
const run = (debts: BillDebt[], payments: BillPayment[] = [], today = "2026-05-10", loanPayments: { debt_id: string; paid_on: string; total_paid: number }[] = []) =>
  listBills({ debts, payments, loanPayments, today });

test("one payment to the bank covers its cards together", () => {
  const [b, ...rest] = run([debt("1111"), debt("2222", { next_due_amount: 50, balance: 50 })], [pay({ amount: 149, tx_type: "transfer", category: "Credit Card Payment" })]);
  assert.equal(rest.length, 0);
  assert.deepEqual([b.due, b.paid, b.left, b.status, b.overstated], [150, 149, 1, "part", 149]);
});

test("a payment that names a card belongs to that card only", () => {
  const bills = run([debt("1111"), debt("2222")], [pay({ description: "BankA 1111 bill" })]);
  assert.deepEqual(bills.map((b) => [b.names[0], b.status]), [["Card 2222", "due"], ["Card 1111", "paid"]]);
});

test("older payments, other workspaces and plain transfers don't count", () => {
  const bills = run([debt("1111")], [
    pay({ occurred_at: "2026-04-30" }),
    pay({ workspace_id: "other" }),
    pay({ tx_type: "transfer", category: "Transfer" }),
    pay({ direction: "credit" }),
  ]);
  assert.deepEqual([bills[0].status, bills[0].days], ["due", 10]);
  assert.equal(run([debt("1111")], [], "2026-05-21")[0].status, "late");
});

test("a card with nothing owed is paid; a bill with no amount is left out", () => {
  const bills = run([debt("1111", { balance: 0 }), debt("2222", { next_due_amount: null })]);
  assert.deepEqual(bills.map((b) => [b.key, b.status, b.overstated]), [["1111", "paid", 0]]);
});

test("a loan counts only payments after its balance was saved", () => {
  const loan = debt("9", { debt_type: "home_loan", balance: 9000 });
  const p = (paid_on: string) => ({ debt_id: "9", paid_on, total_paid: 100 });
  assert.equal(run([loan], [], "2026-05-10", [p("2026-05-01")])[0].status, "due");
  assert.equal(run([loan], [], "2026-05-10", [p("2026-05-08")])[0].status, "paid");
});

test("once settled, the same payment isn't counted again", () => {
  const cards = [debt("1111"), debt("2222", { balance: 50, next_due_amount: 50 })];
  const changes = settle(cards, 1, "2026-05-05", "2026-05-10")!;
  assert.deepEqual(changes.map((c) => [c.id, c.balance, c.next_due_amount]), [["1111", 1, 1], ["2222", 0, null]]);
  const after = cards.map((c, i) => ({ ...c, ...changes[i] }));
  const bills = run(after, [pay({ amount: 149 })]);
  assert.deepEqual(bills.map((b) => [b.ids, b.due, b.paid, b.status]), [[["1111"], 1, 0, "due"]]);
});

test("a settlement that doesn't add up is refused", () => {
  const cards = [debt("1111")];
  const ok = (left: number, on: string) => settle(cards, left, on, "2026-05-10") !== null;
  assert.equal(ok(0, "2026-05-10"), true);
  for (const [left, on] of [[-1, "2026-05-05"], [100, "2026-05-05"], [NaN, "2026-05-05"], [0, "2026-05-11"], [0, "2026-04-30"], [0, "soon"]] as const)
    assert.equal(ok(left, on), false);
  assert.equal(settle([], 0, "2026-05-05", "2026-05-10"), null);
});

test("only money owed to a person is a one-off", () => {
  const once = (debt_type: string) => run([debt("1", { debt_type })])[0].once;
  assert.deepEqual(["personal_loan", "other", "home_loan", "credit_card"].map(once), [true, true, false, false]);
});
