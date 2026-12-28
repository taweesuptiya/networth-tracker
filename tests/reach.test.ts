import test from "node:test";
import assert from "node:assert/strict";
import { coverFrom, groupBySpeed, guessedLine, readAmount, speedOf, type Holding } from "../src/lib/reach.ts";

const h = (o: Partial<Holding>): Holding => ({ id: o.name ?? "x", name: "x", type: "Fund", value: 100, loan: 0, typed: false, ...o });

test("tax and provident funds are locked, whatever their code looks like", () => {
  for (const name of ["K-FIRMF", "ES-GINNORMF", "TAIRMF-A", "KFUSSSF", "SCBNDQ(SSF)", "TDSThaiESG-A", "KKP GB THAI ESG", "Company PVD"])
    assert.equal(speedOf({ type: "Fund", name }), "locked", name);
  for (const name of ["ES-CASH", "KFCASH-A", "SCBSFF", "TISCOSTF"]) assert.equal(speedOf({ type: "Fund", name }), "days", name);
});
test("other kinds", () => {
  assert.equal(speedOf({ type: "Cash", name: "Savings" }), "now");
  assert.equal(speedOf({ type: "Stock", name: "ESG shares" }), "days");
  assert.equal(speedOf({ type: "House", name: "Condo" }), "slow");
  assert.equal(speedOf({ type: "Other", name: "Sam's debt" }), "owed");
  assert.equal(speedOf({ type: "Other", name: "Watch" }), "slow");
});
test("a home counts after its loan, and every holding is in one group", () => {
  const tiers = groupBySpeed([h({ name: "Home", type: "House", value: 900, loan: 600 }), h({ type: "Cash", name: "A", value: 50 }), h({ name: "B" }), h({ name: "Zero", value: 0 })]);
  assert.equal(tiers.find((t) => t.speed === "slow")?.total, 300);
  assert.equal(tiers.reduce((s, t) => s + t.holdings.length, 0), 3);
});
test("cash is used first, then holdings that sell in days, never locked ones", () => {
  const tiers = groupBySpeed([h({ type: "Cash", value: 50 }), h({ name: "B", value: 100 }), h({ name: "RMF", value: 999 })]);
  assert.deepEqual(coverFrom(tiers, 30), { cash: 30, sell: 0, guess: 0, short: 0 });
  assert.deepEqual(coverFrom(tiers, 120), { cash: 50, sell: 70, guess: 0, short: 0 });
  assert.deepEqual(coverFrom(tiers, 200), { cash: 50, sell: 100, guess: 0, short: 50 });
  const big = groupBySpeed([h({ type: "Cash", value: 50 }), h({ name: "B", value: 100 }), h({ name: "Big", value: 300, typed: true })]);
  assert.deepEqual(coverFrom(big, 200), { cash: 50, sell: 100, guess: 50, short: 0 });
  assert.deepEqual(coverFrom(big, 500), { cash: 50, sell: 100, guess: 300, short: 50 });
});
test("overdrawn cash covers nothing", () => {
  assert.deepEqual(coverFrom(groupBySpeed([h({ type: "Cash", value: -20 })]), 10), { cash: 0, sell: 0, guess: 0, short: 10 });
});
test("only a typed line that is most of the group is called a guess", () => {
  assert.equal(guessedLine(groupBySpeed([h({ name: "Big", value: 300, typed: true }), h({ name: "B" })]))?.name, "Big");
  assert.equal(guessedLine(groupBySpeed([h({ name: "Big", value: 300 }), h({ name: "B" })])), null);
  assert.equal(guessedLine(groupBySpeed([h({ name: "Small", value: 90, typed: true }), h({ name: "B" })])), null);
});
test("amounts typed with commas are read, others are not", () => {
  assert.equal(readAmount("500,000"), 500000);
  for (const t of [undefined, "", "abc", "-5", "0", "Infinity"]) assert.equal(readAmount(t), null);
});
