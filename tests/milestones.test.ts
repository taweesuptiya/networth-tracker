import { test } from "node:test";
import assert from "node:assert/strict";
import { firstSooner, milestones, movedToToday } from "../src/lib/milestones.ts";

const rows = [["2026-11", 90], ["2026-12", 100], ["2027-01", 130], ["2027-02", 160]].map(([month, n]) => ({ month: String(month), total_networth: Number(n) }));

test("each target above what is owned gets the first month that passes it", () => {
  assert.deepEqual(milestones(rows, [50, 100, 150], 60), [{ amount: 100, month: "2026-12" }, { amount: 150, month: "2027-02" }]);
});

test("only the first target the plan never reaches is kept, and at most four in all", () => {
  assert.deepEqual(milestones(rows, [120, 200, 300], 60), [{ amount: 120, month: "2027-01" }, { amount: 200, month: null }]);
  assert.equal(milestones(rows, [91, 92, 93, 94, 95], 60).length, 4);
  assert.deepEqual(milestones(rows, [50], 60), []);
});

test("a drifted plan is moved to what is owned now, and past months go", () => {
  const moved = movedToToday(rows, "2026-12", 40);
  assert.deepEqual(moved.map((r) => r.total_networth), [40, 70, 100]);
  assert.deepEqual(milestones(moved, [100], 40), [{ amount: 100, month: "2027-02" }]);
  assert.deepEqual(movedToToday(rows, "2028-01", 40), []);
});

test("the first target other rows reach earlier is named", () => {
  const shown = milestones(rows, [100, 150, 200], 60);
  const up = (by: number) => rows.map((r) => ({ ...r, total_networth: r.total_networth + by }));
  assert.equal(firstSooner(shown, rows), null);
  assert.deepEqual(firstSooner(shown, up(10)), { amount: 100, month: "2026-11" });
  assert.deepEqual(firstSooner(shown.slice(2), up(40)), { amount: 200, month: "2027-02" }); // not reached at all before
});
