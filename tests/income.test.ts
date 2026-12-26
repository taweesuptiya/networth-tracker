import test from "node:test";
import assert from "node:assert/strict";
import { payChange, summarizeIncome, type IncomeTx } from "../src/lib/income.ts";

let n = 0;
const tx = (o: Partial<IncomeTx>): IncomeTx => ({
  id: `t${++n}`, workspace_id: "a", occurred_at: "2026-06-10", description: null,
  amount: 1000, direction: "credit", tx_type: "income", category: "Salary", ...o,
});
const pay = (totals: number[]) => totals.map((total, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, total }));

test("a lasting pay change is found, with the month it began", () => {
  assert.deepEqual(payChange(pay([100, 100, 100, 80, 80, 80])), { now: 80, before: 100, since: "2026-04" });
});
test("one bonus month is not a raise", () => {
  assert.equal(payChange(pay([100, 100, 100, 100, 180, 100])), null);
});
test("a bonus before a cut does not hide the cut", () => {
  assert.deepEqual(payChange(pay([100, 150, 100, 80, 80, 80])), { now: 80, before: 100, since: "2026-04" });
});
test("months without pay are skipped, and too few months say nothing", () => {
  assert.equal(payChange(pay([100, 0, 100, 0, 80, 80])), null);
  assert.equal(payChange(pay([100, 100, 100, 0, 80, 80, 80]))?.since, "2026-05");
});
test("only income in the last 12 months counts", () => {
  const s = summarizeIncome([
    tx({ amount: 500 }),
    tx({ amount: 9, tx_type: "transfer_in" }),
    tx({ amount: 9, tx_type: "reimbursement" }),
    tx({ amount: 9, direction: "debit", tx_type: "auto" }),
    tx({ amount: 9, occurred_at: "2025-06-30" }),
    tx({ amount: 9, occurred_at: "2026-07-01" }),
    tx({ amount: 300, occurred_at: "2025-07-01", category: " " }),
    tx({ amount: 200, tx_type: "auto", category: "Interest" }),
  ], "2026-06-15");
  assert.equal(s.total, 1000);
  assert.equal(s.unsorted?.total, 300);
  assert.equal(s.months.length, 12);
  assert.deepEqual(s.months[0], { month: "2026-06", pay: 500, other: 200, unsorted: 0, total: 700 });
  assert.deepEqual(s.sources.map((x) => [x.name, x.share]), [["Salary", 50], ["No category", 30], ["Interest", 20]]);
});
test("doubts: refunds, claims, vague names and spending categories", () => {
  const s = summarizeIncome([
    tx({ category: "Other", description: "Revenue Department", amount: 900 }),
    tx({ category: "Other", description: "Some Insurance PCL", amount: 800 }),
    tx({ category: "Misc", amount: 700 }),
    tx({ category: "Travel", amount: 600 }),
    tx({ category: "Travel", direction: "debit", tx_type: "expense" }),
    tx({ category: "Travel", direction: "debit", tx_type: "expense" }),
    tx({ category: "Other", amount: 499 }),
    tx({ category: null, amount: 5000 }),
    tx({ category: "Salary", amount: 5000 }),
  ], "2026-06-15");
  assert.deepEqual(s.doubts.map((d) => d.why), ["refund", "claim", "vague", "payback"]);
});
test("a category spent on in another workspace is not a payback", () => {
  const s = summarizeIncome([
    tx({ category: "Rent" }),
    tx({ category: "Rent", workspace_id: "b", direction: "debit", tx_type: "expense" }),
    tx({ category: "Rent", workspace_id: "b", direction: "debit", tx_type: "expense" }),
  ], "2026-06-15");
  assert.equal(s.doubts.length, 0);
});
