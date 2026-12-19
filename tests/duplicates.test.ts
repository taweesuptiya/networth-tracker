import { test } from "node:test";
import assert from "node:assert/strict";
import { flagDuplicates } from "../src/lib/duplicates.ts";

const row = (occurred_at: string, amount: number, direction = "debit") => ({ occurred_at, amount, direction });

test("a row already stored is flagged", () => {
  assert.deepEqual(flagDuplicates([row("2026-11-28", 65)], [row("2026-11-28", 65)]), [true]);
});

test("two same-day coffees with one stored: only one is flagged", () => {
  assert.deepEqual(
    flagDuplicates([row("2026-11-28", 65), row("2026-11-28", 65)], [row("2026-11-28", 65)]),
    [true, false]
  );
});

test("different day, amount or direction is not a duplicate", () => {
  assert.deepEqual(
    flagDuplicates(
      [row("2026-11-29", 65), row("2026-11-28", 66), row("2026-11-28", 65, "credit")],
      [row("2026-11-28", 65)]
    ),
    [false, false, false]
  );
});

test("amounts are compared to 2 decimals", () => {
  assert.deepEqual(flagDuplicates([row("2026-11-28", 65.001)], [row("2026-11-28", 65)]), [true]);
});
