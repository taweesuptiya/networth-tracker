import type { ExpenseLine, ProjectionConfig } from "./projection";

// Starts the projection again from what is owned and earned now. Pure
// functions; the import is for types only, so tests can load this file directly.

export type PayTx = { occurred_at: string; amount: number; tx_type: string; category: string | null };
export type HeldValue = { type: string; name: string; value: number };

const PAY_MONTHS = 3;
const shift = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const startMonth = (today: string) => shift(today.slice(0, 7), 1);

// Salary as it arrives, after tax: the lowest of the last three full months.
// The newest may not be saved yet, so it can be skipped. Null when any other
// month has none.
export function takeHomePay(transactions: PayTx[], today: string): number | null {
  const totals = salaries(transactions, today);
  const three = totals[0] > 0 ? totals.slice(0, PAY_MONTHS) : totals.slice(1);
  return three.some((t) => t <= 0) ? null : Math.floor(Math.min(...three));
}

// The lowest of the last three salaries saved in the past year, when some months
// since are missing. Better than the old plan's figure, but only a guess.
export function lastKnownPay(transactions: PayTx[], today: string): number | null {
  const three = salaries(transactions, today, 12)
    .filter((t) => t > 0)
    .slice(0, PAY_MONTHS);
  return three.length < PAY_MONTHS ? null : Math.floor(Math.min(...three));
}

// Salary in each of the last full months, newest first.
function salaries(transactions: PayTx[], today: string, count = PAY_MONTHS + 1): number[] {
  return Array.from({ length: count }, (_, i) => {
    const month = shift(today.slice(0, 7), -1 - i);
    return transactions
      .filter((t) => t.tx_type === "income" && /^salary$/i.test(t.category?.trim() ?? "") && t.occurred_at.slice(0, 7) === month)
      .reduce((s, t) => s + Number(t.amount), 0);
  });
}

// Today's assets in the projection's own groups.
export function groupHoldings(held: HeldValue[]): ProjectionConfig["starting"] {
  const sum = (pick: (h: HeldValue) => boolean) => Math.round(held.filter(pick).reduce((s, h) => s + h.value, 0));
  const pvd = (h: HeldValue) => h.type === "Fund" && /\bpvd\b|provident/i.test(h.name);
  return {
    savings: sum((h) => h.type === "Cash"),
    stock: sum((h) => h.type === "Stock" || h.type === "Crypto"),
    pvd: sum(pvd),
    ssf_rmf: sum((h) => h.type === "Fund" && !pvd(h)),
    marriage: 0,
  };
}

// What went into funds and shares over the last year, as a monthly figure. Null
// when nothing did.
export function investedPerMonth(
  transactions: { occurred_at: string; amount: number; tx_type: string; direction: string }[],
  today: string
): number | null {
  const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const total = transactions
    .filter((t) => t.tx_type === "asset_buy" && t.occurred_at.slice(0, 10) > from && t.occurred_at.slice(0, 10) <= today)
    .reduce((s, t) => s + (t.direction === "debit" ? 1 : -1) * Number(t.amount), 0);
  return total > 0 ? Math.round(total / 12) : null;
}

export type BudgetTotals = {
  id: string;
  month: string; // YYYY-MM-DD
  income_budget: number;
  expense_budget: number;
  net_save_budget: number;
  total_networth_budget: number;
};

// The saved budget's totals on the new plan. Its spending lines stay as they
// are, so a month that budgets more than the plan ends up lower, and stays so.
export function moveBudgets(
  budgets: BudgetTotals[],
  rows: { month: string; total_income: number; expenses: number; net_cash_save: number; total_networth: number }[]
): { before: BudgetTotals; after: BudgetTotals }[] {
  let carried = 0;
  const moved: { before: BudgetTotals; after: BudgetTotals }[] = [];
  for (const before of [...budgets].sort((a, b) => a.month.localeCompare(b.month))) {
    const r = rows.find((x) => x.month === before.month.slice(0, 7));
    if (!r) continue;
    const more = before.expense_budget - r.expenses;
    carried += more;
    moved.push({
      before,
      after: {
        ...before,
        income_budget: r.total_income,
        net_save_budget: r.net_cash_save - more,
        total_networth_budget: r.total_networth - carried,
      },
    });
  }
  return moved;
}

// What a plan pays into a provident fund each month, your part and your employer's.
export const fundPerMonth = (c: ProjectionConfig) =>
  Math.round(c.income.salary_monthly * (Number(c.deductions.provident_pct ?? 0) + Number(c.deductions.employer_match_pct ?? 0)));

export function restartPlan(
  old: ProjectionConfig,
  now: { month: string; starting: ProjectionConfig["starting"]; pay: number | null; invest: number; lines: { label: string; amount: number }[]; fund?: number }
): ProjectionConfig {
  // Payments planned for months already gone don't belong in the new plan.
  const ahead = (list: { month: string; amount: number }[] | undefined) => (list ?? []).filter((s) => s.month >= now.month);
  const expenses: ExpenseLine[] =
    now.lines.length > 0
      ? now.lines.map((l) => ({ label: l.label, monthly: Number(l.amount) }))
      : old.expenses.map((e) => (e.schedule ? { ...e, schedule: ahead(e.schedule) } : e));
  return {
    ...old,
    start_month: now.month,
    starting: now.starting,
    income: {
      ...old.income,
      salary_monthly: now.pay ?? old.income.salary_monthly,
      rsu_schedule: ahead(old.income.rsu_schedule),
      bonus_stock_schedule: ahead(old.income.bonus_stock_schedule),
      bonus_cash_schedule: ahead(old.income.bonus_cash_schedule),
    },
    // Take-home pay already has tax, social security and the fund taken off.
    deductions:
      now.pay == null
        ? { ...old.deductions, rmf_esg_monthly: now.invest }
        : {
            ...old.deductions,
            rmf_esg_monthly: now.invest,
            sso_monthly: 0,
            provident_pct: 0,
            withholding_tax_pct: 0,
            // The fund is paid before pay arrives, so all of it is added on top.
            employer_match_pct: now.pay > 0 ? (now.fund ?? 0) / now.pay : 0,
          },
    expenses,
  };
}
