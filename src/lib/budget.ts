// Budget against spending, by category: this year's full months together, and
// the current month so far. Pure functions with no imports, so tests can load
// this file directly.

export type BudgetMonth = { month: string; lines: { label: string; amount: number }[] };
// From aggregateMonthly, with category names already normalized.
export type SpendMonth = { month: string; expense_by_category: Map<string, number> };

export type BudgetRow = {
  category: string;
  budget: number; // the counted months together
  spent: number;
  left: number; // below zero: over budget
  spentPerMonth: number;
  monthBudget: number;
  monthSpent: number;
};

export type BudgetSummary = {
  months: string[]; // full months counted: a saved budget and some records
  skipped: string[]; // full months with a budget but no records
  currentMonth: string;
  budgeted: BudgetRow[]; // most over budget first
  unbudgeted: BudgetRow[]; // no budget, or a budget of zero; most spent first
  budget: number;
  spent: number;
  left: number;
  monthBudget: number;
  monthSpent: number;
  overCount: number;
  unplanned: number; // spent in the counted months on categories with no budget
};

const key = (label: string) => label.trim().toLowerCase();
const cents = (n: number) => Math.round(n * 100) / 100;

// The year of the last full month: in January there is none yet this year, so
// the page looks back at the year just finished.
export function reviewYear(today: string): string {
  const year = Number(today.slice(0, 4));
  return String(today.slice(5, 7) === "01" ? year - 1 : year);
}

export function summarizeBudget(input: {
  budgets: BudgetMonth[];
  spending: SpendMonth[];
  recordedMonths: Set<string>; // months with any transaction at all
  today: string; // YYYY-MM-DD
  leaveOut?: string[]; // months not all saved yet
}): BudgetSummary {
  const { budgets, spending, recordedMonths, today, leaveOut = [] } = input;
  const currentMonth = today.slice(0, 7);
  const past = budgets
    .map((b) => b.month)
    .filter((m) => m.slice(0, 4) === reviewYear(today) && m < currentMonth && !leaveOut.includes(m))
    .sort();
  const months = past.filter((m) => recordedMonths.has(m));

  const rows = new Map<string, BudgetRow>();
  const row = (label: string) => {
    let r = rows.get(key(label));
    if (!r) {
      r = { category: label.trim(), budget: 0, spent: 0, left: 0, spentPerMonth: 0, monthBudget: 0, monthSpent: 0 };
      rows.set(key(label), r);
    }
    return r;
  };
  for (const b of budgets) {
    const counted = months.includes(b.month);
    if (!counted && b.month !== currentMonth) continue;
    for (const l of b.lines) {
      if (counted) row(l.label).budget += Number(l.amount);
      else row(l.label).monthBudget += Number(l.amount);
    }
  }
  for (const s of spending) {
    const counted = months.includes(s.month);
    if (!counted && s.month !== currentMonth) continue;
    for (const [category, amount] of s.expense_by_category) {
      if (counted) row(category).spent += amount;
      else row(category).monthSpent += amount;
    }
  }

  const all = Array.from(rows.values()).map((r) => {
    const budget = cents(r.budget);
    const spent = cents(r.spent);
    return {
      ...r,
      budget,
      spent,
      left: cents(budget - spent),
      spentPerMonth: months.length > 0 ? spent / months.length : 0,
      monthBudget: cents(r.monthBudget),
      monthSpent: cents(r.monthSpent),
    };
  });
  const budgeted = all
    .filter((r) => r.budget > 0 || r.monthBudget > 0)
    .sort((a, b) => a.left - b.left || a.category.localeCompare(b.category));
  const unbudgeted = all
    .filter((r) => !(r.budget > 0 || r.monthBudget > 0) && (r.spent !== 0 || r.monthSpent !== 0))
    .sort((a, b) => b.spent - a.spent || b.monthSpent - a.monthSpent);
  const sum = (pick: (r: BudgetRow) => number) => cents(all.reduce((s, r) => s + pick(r), 0));

  return {
    months,
    skipped: past.filter((m) => !recordedMonths.has(m)),
    currentMonth,
    budgeted,
    unbudgeted,
    budget: sum((r) => r.budget),
    spent: sum((r) => r.spent),
    left: sum((r) => r.left),
    monthBudget: sum((r) => r.monthBudget),
    monthSpent: sum((r) => r.monthSpent),
    overCount: budgeted.filter((r) => r.left < 0).length,
    unplanned: cents(unbudgeted.reduce((s, r) => s + r.spent, 0)),
  };
}
