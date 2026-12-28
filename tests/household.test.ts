import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_NAME, reviewYear, sharedWorkspace, summarizeHousehold, type HouseholdTx } from "../src/lib/household.ts";

const tx = (o: Partial<HouseholdTx>): HouseholdTx => ({
  workspace_id: "s",
  occurred_at: "2026-02-10",
  amount: 100,
  direction: "debit",
  tx_type: "expense",
  category: "Food",
  linked_tx_id: null,
  target_workspace_id: null,
  ...o,
});
const own = (amount: number, d = "2026-02-01") =>
  tx({ occurred_at: d, amount, direction: "credit", tx_type: "transfer_in", linked_tx_id: "x", category: "From Mine" });
const income = (amount: number, category: string | null, d = "2026-02-01") =>
  tx({ occurred_at: d, amount, direction: "credit", tx_type: "income", category });
const run = (transactions: HouseholdTx[], today = "2026-03-15") =>
  summarizeHousehold({ transactions, otherName: "Mine", today });

test("splits money in by who sent it and takes off money sent back", () => {
  const s = run([
    own(500),
    income(300, "Transfer from Alex"),
    income(200, null),
    income(7, "Interest"),
    tx({ amount: 100, tx_type: "transfer", target_workspace_id: "p" }),
  ]);
  assert.deepEqual(
    s.sources.map((x) => [x.name, x.net, x.sentBack]),
    [["Mine", 400, 100], ["Alex", 300, 0], [NO_NAME, 200, 0]]
  );
  assert.equal(s.paidIn, 900);
  assert.equal(s.other, 7);
  assert.equal(Math.round(s.sources.reduce((a, x) => a + x.share, 0)), 100);
});

test("costs are net of paybacks; card bills are kept apart", () => {
  const s = run([
    own(500),
    tx({ amount: 300 }),
    tx({ amount: 50, category: null }),
    tx({ amount: 20, direction: "credit", tx_type: "reimbursement" }),
    tx({ amount: 999, tx_type: "cc_payment" }),
  ]);
  assert.equal(s.costs, 330);
  assert.equal(s.noCategoryCosts, 50);
  assert.equal(s.cardBills, 999);
  assert.equal(s.left, 170);
});

test("a nameless payment is likely someone's only when no other person sent that amount", () => {
  const s = run([own(80), income(80, "Transfer from Alex"), income(80, null), income(80, null), income(55, null)]);
  assert.deepEqual(s.likely, [{ name: "Alex", payments: 2, total: 160 }]);
  const two = run([income(80, "Transfer from Alex"), income(80, "Transfer from Sam"), income(80, null)]);
  assert.deepEqual(two.likely, []);
});

test("lists every month so far, marks empty ones, and looks back in January", () => {
  const s = run([own(500)]);
  assert.deepEqual(s.months.map((m) => [m.month, m.empty]), [["2026-03", true], ["2026-02", false], ["2026-01", true]]);
  assert.equal(reviewYear("2027-01-03"), "2026");
  const jan = run([own(500)], "2027-01-03");
  assert.equal(jan.months.length, 12);
  assert.equal(jan.paidIn, 500);
});

test("the shared workspace is the one sent to most", () => {
  assert.equal(sharedWorkspace(["a", "b", "b", null], ["a", "b"]), "b");
  assert.equal(sharedWorkspace([], ["a", "b"]), "a");
});

test("what a month needs is judged on full months that are all saved", () => {
  const rows = [
    own(100, "2026-01-01"), tx({ amount: 130, occurred_at: "2026-01-05" }),
    own(100, "2026-02-01"), tx({ amount: 90, occurred_at: "2026-02-05", category: null }),
    tx({ amount: 500, occurred_at: "2026-03-05", category: null }),
  ];
  const s = run(rows);
  assert.deepEqual([s.left, s.settled], [-520, { months: 2, left: -20, noCategoryCosts: 90 }]);
  const late = summarizeHousehold({ transactions: rows, otherName: "Mine", today: "2026-03-15", leaveOut: ["2026-02"] });
  assert.deepEqual(late.settled, { months: 1, left: -30, noCategoryCosts: 0 });
});
