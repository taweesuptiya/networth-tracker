import test from "node:test";
import assert from "node:assert/strict";
import { withPastYear } from "../src/lib/history-rows.ts";
import type { MonthRow } from "../src/lib/projection.ts";

const row = (month: string) => ({ month, expenses: 5, total_networth: 9, expense_breakdown: [{ label: "A", amount: 5 }] }) as MonthRow;

test("adds the past year when the plan starts later", () => {
  const rows = withPastYear([row("2027-01")], "2026-12");
  assert.equal(rows.length, 13);
  assert.deepEqual([rows[0].month, rows[11].month, rows[12].month], ["2026-01", "2026-12", "2027-01"]);
  assert.deepEqual([rows[0].expenses, rows[0].expense_breakdown], [0, []]);
  assert.ok(Number.isNaN(rows[0].total_networth));
  assert.equal(rows[12].total_networth, 9);
});

test("changes nothing when the plan already covers the past year", () => {
  assert.equal(withPastYear([row("2026-01"), row("2026-02")], "2026-12").length, 2);
  assert.deepEqual(withPastYear([], "2026-12"), []);
});
