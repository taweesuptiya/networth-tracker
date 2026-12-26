import { test } from "node:test";
import assert from "node:assert/strict";
import { limitFor, summarizeTaxFunds, taxGroup } from "../src/lib/tax-funds.ts";

const buy = (id: string, amount: number, description: string, occurred_at = "2026-06-10") => ({
  id,
  amount,
  description,
  occurred_at,
});

test("sorts funds by the deduction they earn", () => {
  assert.equal(taxGroup("Buy ABC THAI ESG via broker", 2026), "esg");
  assert.equal(taxGroup("A-THAIESG", 2026), "esg");
  assert.equal(taxGroup("A-THAIESGX", 2026), null);
  assert.equal(taxGroup("ABCRMF", 2026), "retirement");
  assert.equal(taxGroup("ABC(SSF)", 2026), null);
  assert.equal(taxGroup("ABC(SSF)", 2024), "retirement");
  assert.equal(taxGroup(null, 2026), null);
});

test("adds named orders in the year only", () => {
  const s = summarizeTaxFunds({
    purchases: [
      buy("1", 100, "Buy A-THAIESG"),
      buy("2", 40, "Buy B RMF"),
      buy("3", 999, "Buy A-THAIESG", "2025-12-30"),
    ],
    holdings: [],
    year: 2026,
    firstSavedMonth: "2026-01",
  });
  assert.deepEqual(s.groups.map((g) => [g.named, g.maybe, g.left]), [
    [100, 0, 299_900],
    [40, 0, 499_960],
  ]);
});

test("an unnamed order is matched to a fund first seen this year, never past its cost", () => {
  const s = summarizeTaxFunds({
    purchases: [buy("1", 100, "Buy A-THAIESG"), buy("2", 60, "Transfer to broker")],
    holdings: [
      { id: "a", name: "A-THAIESG", cost_basis: 130, firstMonth: "2026-05" },
      { id: "b", name: "OLDRMF", cost_basis: 500, firstMonth: "2026-01" },
    ],
    year: 2026,
    firstSavedMonth: "2026-01",
  });
  assert.deepEqual(s.likely, [{ name: "A-THAIESG", group: "esg", amount: 30 }]);
  assert.equal(s.unnamedTotal, 60);
  assert.equal(s.unexplained, 30);
});

test("never guesses more than the unnamed orders add up to", () => {
  const s = summarizeTaxFunds({
    purchases: [buy("1", 20, "Transfer to broker")],
    holdings: [{ id: "a", name: "A-THAIESG", cost_basis: 500, firstMonth: "2026-05" }],
    year: 2026,
    firstSavedMonth: "2026-01",
  });
  assert.equal(s.groups[0].maybe, 20);
});

test("no limit is shown for a year whose rules aren't set, and room never goes below zero", () => {
  assert.equal(limitFor(2028, "esg"), null);
  const s = summarizeTaxFunds({
    purchases: [buy("1", 400_000, "Buy A-THAIESG")],
    holdings: [],
    year: 2026,
    firstSavedMonth: null,
  });
  assert.equal(s.groups[0].left, 0);
});

test("the higher Thai ESG limit ends with 2026", () => {
  assert.deepEqual([2026, 2027].map((y) => [limitFor(y, "esg"), limitFor(y, "retirement")]), [[300_000, 500_000], [100_000, 500_000]]);
});
