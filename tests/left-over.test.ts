import { test } from "node:test";
import assert from "node:assert/strict";
import { fileState, leftOver, MAX_LOOK_BACK } from "../src/lib/left-over.ts";

const file = (received_at: string | null, detail: string | null = null, status = "saved") => ({ status, detail, received_at });
const now = new Date("2026-06-30T12:00:00Z");

test("says what happened to each file", () => {
  assert.equal(fileState(file("2026-06-01", "import: 3 added")), "added");
  assert.equal(fileState(file("2026-06-01", "import: skipped, not a bank or card statement")), "added");
  assert.equal(fileState(file("2026-06-01")), "waiting");
  assert.equal(fileState(file("2026-06-01", "review: no account fits")), "refused");
  assert.equal(fileState(file("2026-06-01", "wrong password", "locked")), "locked");
  assert.equal(fileState(file("2026-06-01", "x", "error")), "error");
});

test("one run reaches back past the oldest file left over", () => {
  const found = leftOver([file("2026-06-29T00:00:00Z", "import: 1 added"), file("2026-06-20T12:00:00Z"), file("2026-06-10T12:00:00Z", "review: ?")], now);
  assert.deepEqual(found, { waiting: 1, refused: 1, oldest: "2026-06-10", days: 22 });
});

test("nothing left over, and no search past the limit", () => {
  assert.equal(leftOver([file("2026-06-20", "import: 0 added"), file("2026-06-20", null, "locked"), file(null)], now), null);
  assert.equal(leftOver([file("2024-01-01")], now)?.days, MAX_LOOK_BACK);
});
