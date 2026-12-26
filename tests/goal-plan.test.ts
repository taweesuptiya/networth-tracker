import test from "node:test";
import assert from "node:assert/strict";
import { monthsBetween, planGoals, type PlanGoal } from "../src/lib/goal-plan.ts";

let n = 0;
const goal = (o: Partial<PlanGoal>): PlanGoal => ({
  id: `g${++n}`,
  workspace_id: "mine",
  name: "Trip",
  description: null,
  target_amount: 1000,
  target_date: "2027-06-01",
  asset_id: "cash",
  ...o,
});
const plan = (goals: PlanGoal[], cash = 1500, keep = 0) =>
  planGoals({ goals, balances: new Map([["cash", cash]]), netWorth: new Map([["mine", 5000]]), keep, today: "2026-12-26" });

test("one account is shared, soonest goal first", () => {
  const s = plan([goal({ name: "later", target_date: "2027-12-01" }), goal({ name: "sooner" })]);
  assert.deepEqual(s.goals.map((g) => [g.goal.name, g.saved, g.left]), [["sooner", 1000, 0], ["later", 500, 500]]);
  assert.equal(s.goals[0].state, "ready");
  assert.equal(s.goals[1].monthsLeft, 12);
  assert.equal(Math.round(s.perMonth), 42);
});

test("money kept for daily costs is not saved money", () => {
  assert.equal(plan([goal({})], 1500, 1200).goals[0].saved, 300);
  assert.equal(plan([goal({})], 1500, 9999).goals[0].saved, 0);
});

test("this month or earlier is late, and has no monthly amount", () => {
  const s = plan([goal({ target_date: "2026-12-01", target_amount: 9000 })]);
  assert.equal(s.goals[0].state, "late");
  assert.equal(s.goals[0].perMonth, null);
  assert.equal(s.perMonth, 0);
});

test("goals with no account are measured against net worth, outside the monthly sum", () => {
  const s = plan([goal({ asset_id: null, target_amount: 17000 }), goal({ asset_id: "gone" })]);
  assert.equal(s.goals.length, 0);
  assert.deepEqual(s.worth.map((g) => g.left).sort((a, b) => a - b), [0, 12000]);
  assert.equal(s.perMonth, 0);
});

test("a goal with no date goes last and is left out of the monthly sum", () => {
  const s = plan([goal({ target_date: null, name: "some day" }), goal({})], 1000);
  assert.deepEqual(s.goals.map((g) => g.state), ["ready", "no-date"]);
});

test("a negative balance saves nothing", () => {
  assert.equal(plan([goal({})], -50).goals[0].saved, 0);
});

test("months between dates", () => {
  assert.equal(monthsBetween("2026-12-26", "2027-10-01"), 10);
});
