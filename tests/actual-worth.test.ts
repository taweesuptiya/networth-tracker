import test from "node:test";
import assert from "node:assert/strict";
import { actualWorth } from "../src/lib/actual-worth.ts";

test("each month uses its best source, and months ahead stay empty", () => {
  const got = actualWorth({
    months: ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"],
    current: "2026-12",
    today: 100,
    saved: new Map([["2026-11", 90], ["2026-12", 55]]),
    daily: new Map([["2026-10", 80], ["2026-11", 1]]),
    net: new Map([["2026-09", 7], ["2026-10", 5], ["2026-11", 10], ["2026-12", 20]]),
  });
  assert.deepEqual(got.map((x) => [x.month, x.total]), [
    ["2026-09", 65], // 100 - 20 - 10 - 5
    ["2026-10", 80], // daily
    ["2026-11", 90], // saved wins over daily
    ["2026-12", 100], // today wins
  ]);
});
