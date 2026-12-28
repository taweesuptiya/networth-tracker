import test from "node:test";
import assert from "node:assert/strict";
import { cashDate, daysEarly, expectedEvents, onDay, payDate, project, regularPay, usualSpending, weekdaysFromEnd, type FlowTx } from "../src/lib/cash-ahead.ts";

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
  assert.deepEqual(regularPay(rows, today), [{ category: "Salary", amount: 100, day: 27, fromEnd: 1, missing: null }]);
  assert.deepEqual(regularPay(rows.slice(1), today), []);
  assert.deepEqual(regularPay([pay("2026-09-29", 1, null), pay("2026-10-29", 1, null), pay("2026-11-29", 1, null)], today), []);
});

test("pay still counts when only the newest month is not saved yet", () => {
  const rows = [pay("2026-09-29", 100), pay("2026-10-29", 120), pay("2026-11-27", 110)];
  assert.deepEqual(regularPay(rows, "2027-01-03"), [{ category: "Salary", amount: 100, day: 27, fromEnd: 1, missing: "2026-12" }]);
  // Two months with other records but no pay: it has stopped.
  assert.deepEqual(regularPay([...rows, tx("2026-12-10", 1), tx("2027-01-10", 1)], "2027-02-03"), []);
  // Two months with nothing saved at all: only the statements are missing.
  assert.deepEqual(regularPay(rows, "2027-02-03"), [{ category: "Salary", amount: 100, day: 27, fromEnd: 1, missing: "2026-12" }]);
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

test("an old balance gives the same lowest point whatever day it is", () => {
  const rows = [pay("2026-09-28", 100), pay("2026-10-28", 100), pay("2026-11-28", 100)];
  const low = (day: string) => {
    const at = { today: day, asOf: "2026-12-20", until: "2027-01-31" };
    return project({ cash: 200, ...at, events: expectedEvents({ transactions: rows, bills: [], ...at }), spendPerMonth: 310 });
  };
  assert.equal(Math.round(low("2026-12-26").lowest.balance), Math.round(low("2027-01-05").lowest.balance));
  assert.deepEqual([low("2027-01-05").points[0].date, Math.round(low("2027-01-05").points[0].balance)], ["2027-01-05", 140]);
});

test("pay and bills since the balance count once, at what was saved", () => {
  const rows = [pay("2026-09-28", 100), pay("2026-10-28", 100), pay("2026-11-28", 100), pay("2026-12-23", 130)];
  const bills = [{ names: ["Home"], isCard: false, due: 65, left: 0, dueDate: "2026-12-22", paid: 65, paidOn: "2026-12-22" }];
  const run = (asOf: string) => expectedEvents({ transactions: rows, bills, today, asOf, until: "2026-12-31" }).filter((e) => e.date < "2027");
  assert.deepEqual(run("2026-12-20"), [
    { date: "2026-12-22", label: "Home", amount: -65, saved: true },
    { date: "2026-12-23", label: "Salary", amount: 130, saved: true },
  ]);
  assert.deepEqual(run("2026-12-24"), []);
});

test("the cash date is when most of the money was checked, up to a month back", () => {
  const a = (value: number, savedOn: string | null) => ({ value, savedOn });
  assert.equal(cashDate([a(100, "2026-12-19"), a(60, "2026-12-20")], today), "2026-12-19");
  assert.equal(cashDate([a(100, "2026-12-24"), a(5, "2026-01-01")], today), "2026-12-24");
  assert.equal(cashDate([a(100, "2026-01-01")], today), "2026-11-25");
  assert.equal(cashDate([], today), today);
});

test("the same sum with no name counts as pay after four times, until it stops", () => {
  const rows = [
    ...["2026-08-03", "2026-08-28", "2026-09-29", "2026-10-29"].map((d) => pay(d, 8000, null)),
    ...["2026-08-10", "2026-09-10", "2026-10-10", "2026-11-10"].map((d, i) => pay(d, 1500 + i, null)),
  ];
  const found = [{ category: "8,000 a month, no name saved", amount: 8000, day: 29, fromEnd: 1, missing: null }];
  assert.deepEqual(regularPay(rows, today), found);
  assert.deepEqual(regularPay(rows, "2027-01-05"), found);
  assert.deepEqual(regularPay(rows, "2027-02-05"), []);
  assert.deepEqual(regularPay(rows.slice(1), today), []);
});

test("a full month with a lot paid back still counts as full", () => {
  const rows = [tx("2026-08-10", 300), tx("2026-09-10", 1000), tx("2026-10-10", 400), tx("2026-11-10", 500)];
  const back = tx("2026-11-11", 400, { tx_type: "reimbursement", direction: "credit" });
  assert.equal(usualSpending([...rows, back], today), 350);
});

test("a month left out makes room for an older one, so the usual stays put", () => {
  const rows = [900, 100, 300, 800, 700, 200].map((n, i) => tx(`2026-${String(i + 6).padStart(2, "0")}-10`, n + 1000));
  const usual = usualSpending(rows, today);
  assert.equal(usual, 1500);
  assert.equal(usualSpending([...rows, tx("2026-12-10", 100)], "2027-01-05"), usual);
});

test("two newest months waiting for statements are both left out", () => {
  const rows = [tx("2026-08-10", 300), tx("2026-09-10", 1000), tx("2026-10-10", 400), tx("2026-11-10", 100), tx("2026-12-10", 50)];
  assert.equal(usualSpending(rows, "2027-01-03"), 400);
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

test("a loan counts on the day it usually leaves the bank, not the due date", () => {
  const paid = (d: string, amount = 65) => tx(d, amount, { category: "Mortgage" });
  const rows = [paid("2026-09-30"), paid("2026-11-02"), paid("2026-11-30"), paid("2026-10-20", 9)];
  const loan = { names: ["Home"], isCard: false, due: 65, left: 65, dueDate: "2027-01-04" };
  const dates = (on: string, transactions = rows) =>
    expectedEvents({ transactions, bills: [loan], today: on, until: "2027-01-31" }).map((e) => e.date);
  assert.equal(daysEarly(rows, loan, today), 4);
  // January's payment leaves before February's due date, so it counts too.
  assert.deepEqual(dates(today), ["2026-12-31", "2027-01-31"]);
  assert.deepEqual(dates("2027-01-02"), ["2027-01-04", "2027-01-31"]);
  assert.deepEqual(dates(today, []), ["2027-01-04"]);
  assert.equal(daysEarly([paid("2026-10-20"), paid("2026-11-20")], loan, today), 0);
});

test("pay that follows the end of the month moves with the weekends", () => {
  const fromEnd = weekdaysFromEnd(["2026-09-29", "2026-10-29", "2026-11-27"]);
  assert.equal(fromEnd, 1);
  const on = (month: string) => payDate(month, { day: 27, fromEnd });
  assert.deepEqual(["2026-12", "2027-01", "2027-02"].map(on), ["2026-12-30", "2027-01-28", "2027-02-25"]);
  assert.equal(weekdaysFromEnd(["2026-09-29", "2026-10-29", "2026-11-26"]), null); // no pattern
  assert.equal(weekdaysFromEnd(["2026-10-29", "2026-11-27"]), null); // too few
  assert.equal(weekdaysFromEnd(["2026-09-25", "2026-10-25", "2026-11-25"]), null); // a fixed date
  assert.equal(payDate("2027-02", { day: 30, fromEnd: null }), "2027-02-28");
});

test("a debt to a person leaves once, while a bank loan repeats", () => {
  const events = (once: boolean) =>
    expectedEvents({
      transactions: [],
      bills: [{ names: ["Loan"], isCard: false, once, due: 50, left: 50, dueDate: "2027-01-05" }],
      today: "2026-12-28",
      until: "2027-02-28",
    }).map((e) => [e.date, e.amount]);
  assert.deepEqual(events(true), [["2027-01-05", -50]]);
  assert.deepEqual(events(false), [["2027-01-05", -50], ["2027-02-05", -50]]);
});
