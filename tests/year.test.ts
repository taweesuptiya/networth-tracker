import test from "node:test";
import assert from "node:assert/strict";
import { summarizeYear, yearToShow, type YearMonth } from "../src/lib/year.ts";

const m = (month: string, spend: Record<string, number>, rest: Partial<YearMonth> = {}): YearMonth => ({
  month,
  earned_income: 0,
  moved_in: 0,
  moved_out: 0,
  unsorted_in: 0,
  debt_principal: 0,
  expense: Object.values(spend).reduce((a, b) => a + b, 0),
  expense_by_category: new Map(Object.entries(spend)),
  ...rest,
});

const t = (occurred_at: string, amount: number, tx_type: string, direction = "debit", category = "Investment") => ({
  occurred_at,
  amount,
  tx_type,
  direction,
  category,
  target_workspace_id: null,
});

test("adds up the year, and everything that came in is accounted for", () => {
  const s = summarizeYear(
    [
      m("2025-12", { Dining: 999 }, { earned_income: 999 }),
      m("2026-01", { Dining: 30, Travel: 10 }, { earned_income: 100, moved_in: 5 }),
      m("2026-02", { Dining: 60, Travel: -10 }, { earned_income: 100, debt_principal: 15, moved_out: 5, unsorted_in: 7 }),
      m("2026-04", { Dining: 20 }),
    ],
    [
      t("2026-02-01", 20, "asset_buy"),
      t("2026-02-02", 90, "asset_sell", "credit"),
      t("2026-02-03", 80, "transfer"),
      t("2026-02-04", 500, "transfer", "debit", "Credit Card Payment"),
      t("2025-12-31", 700, "asset_buy"),
    ],
    2026,
    "2026-04-10"
  );
  assert.deepEqual([s.earned, s.movedIn, s.spent, s.loanPaid, s.movedOut, s.bought, s.sold, s.sentToInvest, s.left], [200, 5, 110, 15, 5, 20, 90, 80, 65]);
  assert.deepEqual(s.missing, ["2026-03"]);
  assert.equal(s.unsortedIn, 7);
  assert.deepEqual(s.categories.map((c) => [c.category, c.spent, c.topMonth, c.topAmount]), [["Dining", 110, "2026-02", 60]]);
  assert.deepEqual(s.dearest, { month: "2026-02", spent: 50 });
  assert.deepEqual(s.cheapest, { month: "2026-01", spent: 40 });
});

test("an empty year doesn't break", () => {
  const s = summarizeYear([], [], 2026, "2026-02-01");
  assert.deepEqual([s.left, s.dearest, s.categories.length, s.missing.length], [0, null, 0, 2]);
});

test("January opens on the year just finished", () => {
  assert.equal(yearToShow(undefined, "2027-01-03"), 2026);
  assert.equal(yearToShow("2027", "2027-01-03"), 2027);
  assert.equal(yearToShow("1999", "2026-12-26"), 2026);
});

test("a month's average uses full months that are all saved; totals keep every month", () => {
  const months = [m("2026-01", { Dining: 30 }), m("2026-02", { Dining: 50, Gift: 8 }), m("2026-03", { Dining: 10 }), m("2026-04", { Dining: 2, Fee: 4 })];
  const s = summarizeYear(months, [], 2026, "2026-04-09", ["2026-03"]);
  assert.deepEqual([s.fullMonths, s.spent, s.dearest?.month, s.cheapest?.month], [2, 104, "2026-02", "2026-01"]);
  assert.deepEqual(s.categories.map((c) => [c.category, c.spent, c.perMonth]), [["Dining", 92, 40], ["Gift", 8, 4], ["Fee", 4, 0]]);
  // With no full month yet, what there is still gets an average.
  assert.equal(summarizeYear(months.slice(3), [], 2026, "2026-04-09").categories[1].perMonth, 2);
});
