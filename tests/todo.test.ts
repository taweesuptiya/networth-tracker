import test from "node:test";
import assert from "node:assert/strict";
import { buildTodos, type Findings } from "../src/lib/todo.ts";

const none: Findings = {
  bills: [],
  review: { questions: 0, rows: 0, total: 0 },
  twice: { charges: 0, total: 0 },
  unsorted: { rows: 0, total: 0 },
  statements: { cardMonths: 0, quietMonths: 0 },
  leftOver: 0,
  oldValues: [],
  loans: { payments: 0, total: 0 },
  income: { payments: 0, total: 0 },
  rules: 0,
  cashOut: null,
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

test("late and part paid says both", () => {
  const [t] = buildTodos({ ...none, bills: [{ ...bill, days: -8, left: 4, overstated: 96 }] });
  assert.match(t.title, /late/);
  assert.match(t.why, /still counts as debt/);
  assert.equal(t.amount, 4);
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
    cashOut: { date: "3 Jan 2027", short: 10 },
  });
  assert.deepEqual(t.map((x) => x.id), ["cash", "loans", "twice", "rules"]);
  assert.equal(t[1].title, "Say what 1 large payment from someone was");
});

test("income that may be a refund is on the list with its total", () => {
  const todo = buildTodos({ ...none, income: { payments: 1, total: 900 } });
  assert.deepEqual(todo.map((t) => [t.id, t.title, t.amount, t.href]), [["income", "Check 1 payment counted as income", 900, "/income"]]);
});
