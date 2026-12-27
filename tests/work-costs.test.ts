import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeWorkCosts, type WorkTx , looksLikePay, splitPay, toClaim } from "../src/lib/work-costs.ts";

let n = 0;
const tx = (tx_type: string, occurred_at: string, amount: number): WorkTx => ({ id: `t${String(++n).padStart(3, "0")}`, workspace_id: "p", occurred_at, amount, tx_type, description: null });
const cost = (d: string, a: number) => tx("expense", d, a);
const back = (d: string, a: number) => tx("reimbursement", d, a);

test("a payback rounded up, before or after the charge posts, settles it", () => {
  const s = summarizeWorkCosts([cost("2026-07-18", 137.12), back("2026-07-14", 138), cost("2026-08-13", 975.28), back("2026-08-20", 980)]);
  assert.deepEqual(s.matched.map((m) => [m.cost.amount, m.payback.amount]), [[975.28, 980], [137.12, 138]]);
  assert.deepEqual([s.cost, s.paidBack, s.openCostTotal, s.otherPaybackTotal], [1112.4, 1118, 0, 0]);
});

test("less than the cost, too much more, or too long after: not settled", () => {
  for (const [d, a] of [["2026-07-02", 99], ["2026-07-02", 105.01], ["2026-08-16", 100]] as const) {
    const s = summarizeWorkCosts([cost("2026-07-01", 100), back(d, a)]);
    assert.deepEqual([s.matched.length, s.openCosts.length, s.otherPaybacks.length], [0, 1, 1]);
  }
});

test("the closest amount wins and each row is used once", () => {
  const s = summarizeWorkCosts([cost("2026-07-01", 100), cost("2026-07-01", 103), back("2026-07-02", 103)]);
  assert.deepEqual(s.matched.map((m) => m.cost.amount), [103]);
  assert.deepEqual(s.openCosts.map((t) => t.amount), [100]);
});

test("a larger payback with the same odd satang may include an earlier cost", () => {
  const rows = [cost("2026-09-15", 277.46), cost("2026-09-16", 767.4), cost("2026-09-17", 200), cost("2026-10-08", 50.46)];
  const s = summarizeWorkCosts([...rows, back("2026-10-07", 961.46), back("2026-10-07", 900)]);
  assert.deepEqual(s.otherPaybacks.map((p) => p.mayInclude.map((c) => c.amount)), [[277.46], []]);
  assert.deepEqual(summarizeWorkCosts([rows[0], back("2027-01-01", 961.46)]).otherPaybacks[0].mayInclude, []);
  assert.equal(summarizeWorkCosts([]).cost, 0);
});

test("only names with bonus, salary or payroll look like pay", () => {
  assert.equal(looksLikePay("ACME CO bonus"), true);
  assert.equal(looksLikePay("Payroll 12/26"), true);
  assert.equal(looksLikePay("Bonusland cafe"), false);
  assert.equal(looksLikePay(null), false);
});

test("costs to claim are the recent ones, oldest first", () => {
  const cost = (id: string, occurred_at: string) => ({ id, workspace_id: "w", occurred_at, description: id, amount: 1, tx_type: "expense" });
  const list = toClaim([cost("new", "2026-12-20"), cost("edge", "2026-09-27"), cost("old", "2026-09-26")], "2026-12-26");
  assert.deepEqual(list.map((t) => t.id), ["edge", "new"]);
});

test("money named bonus is pay unless it matches a work cost", () => {
  const work = (t: WorkTx, description: string | null = null) => ({ ...t, description, category: "Business Spending" });
  const plain = work(back("2026-08-06", 731.81), "ACME bonus");
  const partOf = work(back("2026-10-07", 961.46), "ACME bonus");
  const whole = work(back("2026-10-20", 50.25), "ACME bonus");
  const old = work(back("2025-01-01", 10), "ACME bonus");
  const other = work(back("2026-08-07", 40), "Friend");
  const rows = [work(cost("2026-09-15", 277.46)), work(cost("2026-10-19", 50.25)), plain, partOf, whole, old, other];
  const s = splitPay(rows, "2026-01");
  assert.deepEqual(s.pay.map((t) => t.id), [plain.id]);
  assert.deepEqual(s.claims.map((t) => t.id), [partOf.id, whole.id]);
});
