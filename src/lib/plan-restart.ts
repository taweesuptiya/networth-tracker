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
// Null when a month has none.
export function takeHomePay(transactions: PayTx[], today: string): number | null {
  const totals = Array.from({ length: PAY_MONTHS }, (_, i) => {
    const month = shift(today.slice(0, 7), -1 - i);
    return transactions
      .filter((t) => t.tx_type === "income" && /^salary$/i.test(t.category?.trim() ?? "") && t.occurred_at.slice(0, 7) === month)
      .reduce((s, t) => s + Number(t.amount), 0);
  });
  return totals.some((t) => t <= 0) ? null : Math.floor(Math.min(...totals));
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

export function restartPlan(
  old: ProjectionConfig,
  now: { month: string; starting: ProjectionConfig["starting"]; pay: number | null; lines: { label: string; amount: number }[] }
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
        ? old.deductions
        : { ...old.deductions, sso_monthly: 0, provident_pct: 0, employer_match_pct: 0, withholding_tax_pct: 0 },
    expenses,
  };
}
