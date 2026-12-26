import test from "node:test";
import assert from "node:assert/strict";
import { dueState } from "../src/lib/debt-due.ts";

const card = { debt_type: "credit_card", balance: 500, next_due_date: "2030-05-10" };

test("a card with nothing owed has no bill left to pay", () => {
  assert.equal(dueState({ ...card, balance: 0 }, "2030-05-01"), "paid");
  assert.equal(dueState({ ...card, balance: 0 }, "2030-06-01"), "paid");
});

test("a bill is late only after its due day", () => {
  assert.equal(dueState(card, "2030-05-10"), "due");
  assert.equal(dueState(card, "2030-05-11"), "late");
  assert.equal(dueState({ ...card, next_due_date: null }, "2030-05-11"), "none");
});
