import test from "node:test";
import assert from "node:assert/strict";
import { missingPension, movedSince, needsUnits, pensionSign, toCheck, unitsProblem, withWorth, worth, type HandAsset } from "../src/lib/balances.ts";

const a = (id: string, o: Partial<HandAsset> = {}): HandAsset => ({
  id,
  workspace_id: "p",
  name: id,
  type: "Cash",
  price_source: "manual",
  units: null,
  price_per_unit: null,
  manual_value: 100,
  currency: "THB",
  updated_at: "2026-12-20",
  ...o,
});

test("lists hand-typed values, the ones due first", () => {
  const rows = [
    a("fresh"),
    a("old", { updated_at: "2026-12-12" }),
    a("home", { type: "House", updated_at: "2026-03-01" }),
    a("loan", { type: "Other", units: 1, price_per_unit: 5, manual_value: null, updated_at: "2026-11-15" }),
    a("auto", { type: "Fund", price_source: "finnomena", manual_value: null }),
    a("never", { updated_at: null }),
  ];
  assert.deepEqual(
    toCheck(rows, "2026-12-26").map((x) => [x.id, x.due]),
    [["never", true], ["loan", true], ["old", true], ["home", false], ["fresh", false]]
  );
});

test("adds up what moved after the balance was saved", () => {
  const rows = [
    { workspace_id: "p", occurred_at: "2026-12-20", amount: 999, direction: "credit" },
    { workspace_id: "p", occurred_at: "2026-12-21", amount: 50, direction: "credit" },
    { workspace_id: "p", occurred_at: "2026-12-22", amount: 80, direction: "debit" },
    { workspace_id: "m", occurred_at: "2026-12-22", amount: 7, direction: "debit" },
  ];
  assert.equal(movedSince(a("x"), [a("x")], rows), -30);
  assert.equal(movedSince(a("x"), [a("x"), a("y")], rows), null);
  assert.equal(movedSince(a("x"), [a("x")], []), null);
});

test("keeps a value the way it was entered", () => {
  const byUnit = { units: 4, price_per_unit: 25, manual_value: null };
  assert.equal(worth(byUnit), 100);
  assert.deepEqual(withWorth(byUnit, 60), { manual_value: null, price_per_unit: 15 });
  assert.deepEqual(withWorth({ units: null, price_per_unit: null, manual_value: 1 }, 60), { manual_value: 60, price_per_unit: null });
});

test("only a hand-typed fund with a code can follow its price", () => {
  const fund = { type: "Fund", symbol: "ABC" };
  assert.equal(needsUnits(a("x", fund)), true);
  for (const o of [{ symbol: null }, { type: "Cash" }, { price_source: "finnomena" }, { manual_value: null }, { currency: "USD" }])
    assert.equal(needsUnits(a("x", { ...fund, ...o })), false);
});

test("units far from the saved value are refused", () => {
  assert.equal(unitsProblem(1000, 98, 10.5), null);
  assert.match(unitsProblem(1000, 980, 10.5)!, /10,290, but 1,000 is saved/);
  assert.match(unitsProblem(1000, 0, 10.5)!, /more than zero/);
  assert.equal(unitsProblem(0, 5, 10), null);
});

test("a plan that pays into a provident fund asks for it until one is saved", () => {
  const config = { income: { salary_monthly: 1000 }, deductions: { provident_pct: 0.1, employer_match_pct: 0.05 } };
  const plan = (o: object = {}) => [{ workspace_id: "p", config: { ...config, ...o } }];
  assert.deepEqual(missingPension(plan(), [a("Cash")]), { workspaceId: "p", monthly: 150 });
  for (const name of ["Provident fund", "Work PVD"]) assert.equal(missingPension(plan(), [a(name, { type: "Fund" })]), null);
  assert.equal(missingPension(plan({ kind: "marriage" }), []), null);
  assert.equal(missingPension(plan({ deductions: { provident_pct: 0 } }), []), null);
  assert.equal(missingPension([{ workspace_id: "p", config: null }], []), null);
});

test("pay that fell by the plan's fund share points to a provident fund", () => {
  const plans = [{ workspace_id: "p", config: { income: { salary_monthly: 1000 }, deductions: { provident_pct: 0.15, employer_match_pct: 0.15 } } }];
  const pay = (now: number) => ({ change: { before: 900, now, since: "2026-09" }, months: [{ month: "2026-08", pay: 900 }, { month: "2026-09", pay: now }, { month: "2026-10", pay: now }, { month: "2026-11", pay: 0 }] });
  assert.deepEqual(pensionSign(plans, [], pay(750)), { own: 150, since: "2026-09", payments: 2 });
  assert.equal(pensionSign(plans, [], pay(700)), null); // another amount
  assert.equal(pensionSign(plans, [], pay(1050)), null); // a rise
  assert.equal(pensionSign(plans, [], { ...pay(750), change: null }), null);
  assert.equal(pensionSign(plans, [a("Provident fund", { type: "Fund" })], pay(750)), null);
});
