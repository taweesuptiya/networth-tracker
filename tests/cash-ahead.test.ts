import test from "node:test";
import assert from "node:assert/strict";
import { expectedEvents, onDay, project, regularPay, usualSpending, type FlowTx } from "../src/lib/cash-ahead.ts";

const today = "2026-12-26";
const tx = (occurred_at: string, amount: number, o: Partial<FlowTx> = {}): FlowTx => ({
  occurred_at,
  amount,
  direction: "debit",
  tx_type: "expense",
  category: "Dining",
  target_workspace_id: null,
  ...o,
});
const pay = (d: string, amount: number, category: string | null = "Salary") => tx(d, amount, { tx_type: "income", direction: "credit", category });

test("pay must arrive in each of the last three full months, and counts at the lowest", () => {
  const rows = [pay("2026-09-29", 100), pay("2026-10-29", 120), pay("2026-11-02", 5), pay("2026-11-27", 110), pay("2026-12-20", 999)];
  assert.deepEqual(regularPay(rows, today), [{ category: "Salary", amount: 100, day: 27, missing: null }]);
  assert.deepEqual(regularPay(rows.slice(1), today), []);
  assert.deepEqual(regularPay([pay("2026-09-29", 1, null), pay("2026-10-29", 1, null), pay("2026-11-29", 1, null)], today), []);
});

test("pay still counts when only the newest month is not saved yet", () => {
  const rows = [pay("2026-09-29", 100), pay("2026-10-29", 120), pay("2026-11-27", 110)];
  assert.deepEqual(regularPay(rows, "2027-01-03"), [{ category: "Salary", amount: 100, day: 27, missing: "2026-12" }]);
  // Two months with other records but no pay: it has stopped.
  assert.deepEqual(regularPay([...rows, tx("2026-12-10", 1), tx("2027-01-10", 1)], "2027-02-03"), []);
  // Two months with nothing saved at all: only the statements are missing.
  assert.deepEqual(regularPay(rows, "2027-02-03"), [{ category: "Salary", amount: 100, day: 27, missing: "2026-12" }]);
  assert.deepEqual(regularPay(rows, "2027-04-03"), []);
  assert.deepEqual(regularPay([rows[0], rows[2], pay("2026-08-29", 9)], "2027-01-03"), []);
  assert.equal(regularPay([...rows, pay("2026-12-29", 90)], "2027-01-03")[0].amount, 90);
});

test("a newest month with few records does not pull usual spending down", () => {
  const rows = [tx("2026-08-10", 300), tx("2026-09-10", 1000), tx("2026-10-10", 400), tx("2026-11-10", 500)];
  assert.equal(usualSpending([...rows, tx("2026-12-10", 50)], "2027-01-03"), 450);
  assert.equal(usualSpending([...rows, tx("2026-12-10", 350)], "2027-01-03"), 400);
});

test("months with nothing saved yet do not pull usual spending down", () => {
  const rows = [tx("2026-08-10", 300), tx("2026-09-10", 1000), tx("2026-10-10", 400), tx("2026-11-10", 500), tx("2026-12-10", 450)];
  assert.equal(usualSpending(rows, "2027-01-03"), 450);
  assert.equal(usualSpending(rows, "2027-02-14"), 450);
});

test("usual spending is the middle month, without loans, moves, unsorted rows or this month", () => {
  const rows = [
    tx("2026-09-10", 1000),
    tx("2026-10-10", 300),
    tx("2026-10-11", 100, { tx_type: "reimbursement", direction: "credit" }),
    tx("2026-11-10", 400),
    tx("2026-11-11", 5000, { category: "Mortgage" }),
    tx("2026-11-12", 5000, { category: null }),
    tx("2026-11-13", 5000, { target_workspace_id: "m" }),
    tx("2026-12-10", 5000),
    tx("2026-05-31", 5000),
  ];
  assert.equal(usualSpending(rows, today), 400);
  assert.equal(usualSpending([], today), 0);
});

test("the balance falls by spending and bills, and finds its lowest day", () => {
  const events = [
    { date: "2026-12-18", label: "late bill", amount: -50 },
    { date: "2026-12-30", label: "pay", amount: 500 },
  ];
  const p = project({ cash: 100, today, until: "2026-12-31", events, spendPerMonth: 310 });
  assert.deepEqual(p.points.map((x) => Math.round(x.balance)), [100, 40, 30, 20, 510, 500]);
  assert.deepEqual([p.lowest.date, p.belowZero], ["2026-12-29", null]);
  assert.equal(project({ cash: 10, today, until: "2026-12-31", events, spendPerMonth: 0 }).belowZero, "2026-12-27");
});

test("a day the month doesn't have moves to its last day", () => {
  assert.equal(onDay("2027-02", 30), "2027-02-28");
  assert.equal(onDay("2027-01", 5), "2027-01-05");
});

test("lists pay still to come, what is left of bills, and the loan again next month", () => {
  const transactions = [pay("2026-09-29", 100), pay("2026-10-29", 100), pay("2026-11-28", 100)];
  const bills = [
    { names: ["Card"], isCard: true, due: 90, left: 10, dueDate: "2026-12-18" },
    { names: ["Home"], isCard: false, due: 65, left: 65, dueDate: "2027-01-04" },
    { names: ["Car"], isCard: false, due: 20, left: 0, dueDate: "2026-12-05" },
  ];
  const run = (rows: FlowTx[]) =>
    expectedEvents({ transactions: rows, bills, today, until: "2027-01-31" }).map((e) => `${e.date} ${e.label} ${e.amount}`);
  assert.deepEqual(run(transactions), [
    "2026-12-18 Card -10",
    "2026-12-28 Salary 100",
    "2027-01-04 Home -65",
    "2027-01-05 Car -20",
    "2027-01-28 Salary 100",
  ]);
  // Paid already this month: only next month's pay is still to come.
  assert.equal(run([...transactions, pay("2026-12-25", 100)]).filter((e) => e.includes("Salary")).length, 1);
});
