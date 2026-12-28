import test from "node:test";
import assert from "node:assert/strict";
import { buildTodos, timeLeft, type Findings } from "../src/lib/todo.ts";

const none: Findings = {
  bills: [],
  review: { questions: 0, rows: 0, total: 0 },
  twice: { charges: 0, total: 0 },
  unsorted: { rows: 0, total: 0 },
  noAccount: { rows: 0, months: 0 },
  statements: { cardMonths: 0, quietMonths: 0 },
  leftOver: 0,
  pension: null,
  oldValues: [],
  loans: { payments: 0, total: 0 },
  income: { payments: 0, total: 0 },
  rules: 0,
  cashOut: null,
  taxFunds: null,
};
const bill = { name: "Card A", days: 3, left: 50, overstated: 0 };

test("nothing found, nothing to do", () => assert.deepEqual(buildTodos(none), []));

test("an unpaid bill comes first however small, then the biggest amounts", () => {
  const t = buildTodos({
    ...none,
    bills: [bill],
    review: { questions: 2, rows: 3, total: 100 },
    twice: { charges: 1, total: 900 },
    statements: { cardMonths: 1, quietMonths: 0 },
  });
  assert.deepEqual(t.map((x) => x.id), ["bills", "twice", "review", "statements"]);
});

test("statements left unadded point to Upload", () => {
  const [t] = buildTodos({ ...none, leftOver: 2 });
  assert.deepEqual([t.title, t.href], ["Check 2 unlocked statements", "/statements"]);
});

test("a bill not due for a while isn't listed", () => {
  assert.deepEqual(buildTodos({ ...none, bills: [{ ...bill, days: 20 }] }), []);
});

test("a paid bill still counted as debt is a fix, not an emergency", () => {
  const [t] = buildTodos({ ...none, bills: [{ ...bill, left: 0, overstated: 700 }] });
  assert.equal(t.urgent, false);
  assert.equal(t.amount, 700);
});

test("late and part paid says both, led by the larger part", () => {
  const [mostly] = buildTodos({ ...none, bills: [{ ...bill, days: -8, left: 4, overstated: 96 }] });
  assert.equal(mostly.title, "Mark a paid bill as paid");
  assert.match(mostly.why, /96 looks paid, but still counts as debt\. Check the last 4 too, which may be late\./);
  assert.deepEqual([mostly.amount, mostly.urgent], [96, true]);
  const [hardly] = buildTodos({ ...none, bills: [{ ...bill, days: -8, left: 96, overstated: 4 }] });
  assert.match(hardly.title, /late/);
  assert.match(hardly.why, /still counts as debt/);
  assert.equal(hardly.amount, 96);
});

test("wording follows the count", () => {
  const t = buildTodos({ ...none, review: { questions: 1, rows: 1, total: 5 }, oldValues: ["Home", "Car", "Boat", "Gold"] });
  assert.equal(t[0].title, "Answer 1 question");
  assert.equal(t[1].why, "Home, Car and 2 more haven't changed in a while.");
});

test("a cash shortfall is urgent; loans go by size and rules come last", () => {
  const t = buildTodos({
    ...none,
    twice: { charges: 1, total: 900 },
    loans: { payments: 1, total: 5000 },
    rules: 2,
    cashOut: { date: "3 Jan 2027", days: 6, short: 10, from: "19 Dec" },
  });
  assert.deepEqual(t.map((x) => x.id), ["cash", "loans", "twice", "rules"]);
  assert.equal(t[1].title, "Say what 1 large payment from someone was");
});

test("income that may be a refund is on the list with its total", () => {
  const todo = buildTodos({ ...none, income: { payments: 1, total: 900 } });
  assert.deepEqual(todo.map((t) => [t.id, t.title, t.amount, t.href]), [["income", "Check 1 payment counted as income", 900, "/income"]]);
});

test("tax funds are listed near the deadline, only with room left and something bought", () => {
  const tax = (daysLeft: number, bought: number, limit = 1000, guessed = 0, unnamed = 0) => ({
    ...none,
    taxFunds: { year: 2030, daysLeft, deadline: "Soon.", groups: [{ name: "Fund A", bought, guessed, limit }], unnamed },
  });
  const [t] = buildTodos(tax(4, 400));
  assert.deepEqual([t.id, t.urgent, t.amount], ["tax-funds", true, null]);
  assert.match(t.why, /^Soon\. Bought so far: Fund A 400 of 1,000\./);
  const [unsure] = buildTodos(tax(4, 400, 1000, 50, 70));
  assert.match(unsure.why, /400 of 1,000 \(50 of it a guess\)\. Another 70 of orders names no fund\./);
  assert.deepEqual(buildTodos(tax(20, 400)), []);
  assert.deepEqual(buildTodos(tax(4, 0)), []);
  assert.deepEqual(buildTodos(tax(4, 1000)), []);
  assert.deepEqual(buildTodos({ ...tax(4, 400), bills: [bill] }).map((x) => x.id), ["bills", "tax-funds"]);
});

test("rows with no account are placed before statements are uploaded", () => {
  const t = buildTodos({ ...none, noAccount: { rows: 40, months: 3 }, statements: { cardMonths: 0, quietMonths: 2 } });
  assert.deepEqual(t.map((x) => x.id), ["no-account", "statements"]);
  assert.match(t[0].why, /^Do this before uploading old statements\. 3 months that look missing/);
  assert.match(buildTodos({ ...none, noAccount: { rows: 1, months: 0 } })[0].title, /^Put 1 row in its account$/);
});

test("what is left of a paid bill never mixes with another bill due soon", () => {
  const card = { ...bill, name: "Card", days: -8, left: 4, overstated: 96 };
  const loan = { ...bill, name: "Loan", days: 7, left: 50, overstated: 0 };
  const [paid, due] = buildTodos({ ...none, bills: [card, loan] });
  assert.match(paid.why, /^Card: 96 looks paid.*the last 4 too, which may be late\.$/);
  assert.deepEqual([due.title, due.why, due.amount], ["Pay a bill due soon", "Loan: no full payment is saved yet.", 50]);
});

test("urgent fixes go by the days left, not the amount", () => {
  const t = buildTodos({
    ...none,
    bills: [{ ...bill, days: -8, left: 4, overstated: 96 }, { ...bill, name: "Loan", days: 7, left: 5000 }],
    cashOut: { date: "3 Jan 2030", days: 20, short: 9000, from: null },
    twice: { charges: 1, total: 99999 },
    taxFunds: { year: 2029, daysLeft: 3, deadline: "Soon.", groups: [{ name: "Fund A", bought: 1, guessed: 0, limit: 10 }], unnamed: 0 },
  });
  assert.deepEqual(t.map((x) => [x.id, x.days]), [["paid-bills", -8], ["tax-funds", 3], ["bills", 7], ["cash", 20], ["twice", undefined]]);
  assert.deepEqual([-1, 0, 1, 3].map(timeLeft), ["may be late", "today", "1 day left", "3 days left"]);
});

test("a provident fund is asked about, with an amount once pay points to one", () => {
  const ask = (sign: { own: number; since: string; payments: number } | null) => buildTodos({ ...none, pension: { monthly: 300, sign } })[0];
  assert.equal(ask(null).amount, null);
  const t = ask({ own: 150, since: "2026-09", payments: 3 });
  assert.equal(t.amount, 450);
  assert.match(t.why, /fell by 150 a month in September 2026, .* so far is about 450,/);
});
