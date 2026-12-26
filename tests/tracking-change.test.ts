import test from "node:test";
import assert from "node:assert/strict";
import { monthMoves } from "../src/lib/tracking-change.ts";

const s = (recorded_at: string, total_value: number) => ({ recorded_at, total_value });

test("a change in what is tracked isn't a loss", () => {
  const m = monthMoves([s("2026-12-19T02:00:00", 2000), s("2026-12-20T02:00:00", 1000), s("2026-12-21T02:00:00", 1050)]).get("2026-12")!;
  assert.deepEqual(m, { moved: 50, steps: [{ date: "2026-12-20", amount: -1000 }] });
});

test("an ordinary month counts in full, and months don't mix", () => {
  const months = monthMoves([s("2027-01-02", 1100), s("2026-12-31", 900), s("2026-12-30", 1000), s("2027-01-01", 1000)]);
  assert.deepEqual(months.get("2026-12"), { moved: -100, steps: [] });
  assert.deepEqual(months.get("2027-01"), { moved: 100, steps: [] });
});
