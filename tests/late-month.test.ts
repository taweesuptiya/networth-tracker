import test from "node:test";
import assert from "node:assert/strict";
import { lateChoice, lateMonths, settledDay, yearCounted } from "../src/lib/late-month.ts";

const rows = (month: string, n: number, workspace_id = "a") =>
  Array.from({ length: n }, () => ({ workspace_id, occurred_at: `${month}-10` }));
const usual = [...rows("2026-09", 10), ...rows("2026-10", 20), ...rows("2026-11", 12)];

test("a newest full month with far fewer payments is late", () => {
  assert.deepEqual(lateMonths([...usual, ...rows("2026-12", 7)], "2027-01-03"), [{ workspaceId: "a", month: "2026-12", saved: 7, usual: 12 }]);
  assert.equal(lateMonths([...usual, ...rows("2026-12", 8)], "2027-01-03").length, 0);
});
test("a month with nothing saved is late", () => {
  assert.equal(lateMonths(usual, "2027-01-03")[0].saved, 0);
});
test("the month still running is never judged", () => {
  assert.equal(lateMonths([...usual, ...rows("2026-12", 1)], "2026-12-27").length, 0);
});
test("each workspace is judged on its own, and quiet ones are left out", () => {
  const all = [...usual, ...rows("2026-12", 12), ...rows("2026-10", 9, "b"), ...rows("2026-11", 9, "b"), ...rows("2026-11", 4, "c")];
  assert.deepEqual(lateMonths(all, "2027-01-03").map((l) => l.workspaceId), ["b"]);
});

test("full months are compared from before the late ones, two at most", () => {
  assert.deepEqual(settledDay([...usual, ...rows("2026-12", 12)], "2027-01-03"), { day: "2027-01-03", leftOut: [] });
  assert.deepEqual(settledDay([...usual, ...rows("2026-12", 2)], "2027-01-03"), { day: "2026-12-01", leftOut: ["2026-12"] });
  // In February, with December and January both late.
  assert.deepEqual(settledDay([...usual, ...rows("2026-12", 2)], "2027-02-03"), { day: "2026-12-01", leftOut: ["2027-01", "2026-12"] });
  assert.equal(settledDay([...rows("2026-07", 9), ...rows("2026-08", 9)], "2027-02-03").leftOut.length <= 2, true);
});

test("the note names what is left out and links to the other choice", () => {
  const href = (c: boolean) => (c ? "/x?late=1" : "/x");
  assert.deepEqual(lateChoice(["2026-12"], false, href), { text: "So the totals here leave December out.", href: "/x?late=1", label: "Count it anyway" });
  assert.match(lateChoice(["2027-01", "2026-12"], false, href).text, /December and January/);
  assert.deepEqual([lateChoice(["2026-12"], true, href).href, lateChoice(["2026-12"], true, href).label], ["/x", "Leave it out"]);
});

test("a year says where its count stops", () => {
  assert.equal(yearCounted("2026", []), "2026");
  assert.equal(yearCounted("2026", ["2026-12", "2026-11"]), "2026 before November");
  assert.equal(yearCounted("2026", ["2027-01"]), "2026");
});
