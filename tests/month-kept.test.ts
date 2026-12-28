import test from "node:test";
import assert from "node:assert/strict";
import { keptRate, monthsKept } from "../src/lib/month-kept.ts";

// spent covers spending and money sent to another workspace
const m = (month: string, earned: number, movedIn: number, spent: number) => ({
  month,
  income: earned + movedIn,
  earned_income: earned,
  moved_in: movedIn,
  net: earned + movedIn - spent,
});

test("borrowed money moved in is not savings where pay is the main income", () => {
  const got = monthsKept([m("2026-10", 100, 0, 80), m("2026-11", 100, 90, 150)], "2026-12");
  assert.deepEqual(got.map((x) => [x.month, x.kept, x.rate]), [["2026-10", 20, 0.2], ["2026-11", -50, -0.5]]);
});

test("a workspace that lives on money moved in counts all of it", () => {
  const got = monthsKept([m("2026-10", 1, 99, 75), m("2026-11", 0, 100, 40)], "2026-12");
  assert.deepEqual(got.map((x) => x.rate), [0.25, 0.6]);
});

test("the running month and months with no pay have no rate", () => {
  const got = monthsKept([m("2026-10", 0, 0, 10), m("2026-11", 100, 0, 50), m("2026-12", 5, 0, 50)], "2026-12");
  assert.deepEqual(got.map((x) => x.month), ["2026-11"]);
});

test("a month with almost no pay saved has no rate, and barely moves the average", () => {
  const got = monthsKept([m("2026-10", 100, 0, 80), m("2026-11", 100, 0, 60), m("2026-12", 1, 0, 11)], "2027-01");
  assert.deepEqual(got.map((x) => x.rate), [0.2, 0.4, null]);
  assert.equal(keptRate(got), 50 / 201);
  assert.equal(keptRate([]), null);
});

test("a finished month that is not all saved waits, like the running one", () => {
  const months = [m("2026-10", 100, 0, 80), m("2026-11", 100, 0, 60), m("2026-12", 1, 0, 50)];
  assert.deepEqual(monthsKept(months, "2027-01", ["2026-12"]), monthsKept(months, "2026-12"));
});
