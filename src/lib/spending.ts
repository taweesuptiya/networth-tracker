// Spending comparison: the last few full months against the same number of
// months before them, by category, plus the big single payments. Pure
// functions, no "@/" imports, so tests can load this file directly.
// Spending is counted as aggregateMonthly (tx-rules.ts) counts it: net of
// reimbursements, and loan payments count only their interest part.
import type { CategoryAlias } from "./tx-rules";

export type SpendTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  principal_amount: number | null;
  target_workspace_id: string | null;
};

export type Period = { start: string; end: string; months: string[] };

export const LARGE_PAYMENT = 5000;
// Commitments and work costs: a big one is not a choice to trim.
export const NOT_TRIMMABLE = ["Housing", "Mortgage", "Business Spending"];

const pad = (n: number) => String(n).padStart(2, "0");

// `count` full months ending `skip` months before the month of `today`.
export function fullMonths(today: string, count: number, skip = 0): Period {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const months: string[] = [];
  for (let i = count; i >= 1; i--) {
    const d = new Date(Date.UTC(y, m - skip - i, 1));
    months.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  }
  const last = new Date(Date.UTC(y, m - skip, 0));
  return {
    start: `${months[0]}-01`,
    end: `${months[months.length - 1]}-${pad(last.getUTCDate())}`,
    months,
  };
}

// What a row adds to spending; a reimbursement takes away. Null: not spending.
export function spendAmount(t: SpendTx): number | null {
  const amt = Number(t.amount);
  if (t.tx_type === "expense") {
    return amt - Math.min(amt, Math.max(0, Number(t.principal_amount ?? 0)));
  }
  if (t.tx_type === "reimbursement") return -amt;
  if (t.tx_type === "auto" && t.direction === "debit") return amt;
  return null;
}

// Workspaces whose records start partway through (or after) the months being
// compared: their totals there are too low, and nothing in the rows says so.
export function lateStarts(
  firstDates: { name: string; first: string | null }[],
  previousStart: string
): { name: string; first: string }[] {
  // A start in the first few days of the month is a full month.
  const slack = `${previousStart.slice(0, 8)}05`;
  return firstDates.flatMap((w) => (w.first && w.first > slack ? [{ name: w.name, first: w.first }] : []));
}

export type CategoryChange = { category: string; now: number; before: number; change: number };
export type LargePayment = {
  id: string;
  date: string;
  description: string;
  category: string;
  workspaceId: string;
  amount: number;
};
export type SpendingSummary = {
  current: Period;
  previous: Period;
  nowPerMonth: number;
  beforePerMonth: number;
  categories: CategoryChange[]; // monthly averages, biggest change first
  emptyMonths: string[]; // months in either period with no rows at all
  large: LargePayment[]; // biggest first
  largeTotal: number;
  overLimit: number; // the part of each large payment above the limit
  overLimitPerYear: number;
};

export function summarizeSpending(input: {
  transactions: SpendTx[];
  aliases: (CategoryAlias & { workspace_id: string })[];
  today: string;
  months: number;
  // All workspaces together: money sent to the other one is spent there, so
  // counting it here too would count it twice.
  household: boolean;
  // normalizeCategory from tx-rules, passed in so this file needs no imports.
  normalize: (category: string | null | undefined, aliases: CategoryAlias[]) => string | null;
}): SpendingSummary {
  const { transactions, aliases, today, months, household, normalize } = input;
  const current = fullMonths(today, months);
  const previous = fullMonths(today, months, months);
  const aliasesFor = new Map<string, CategoryAlias[]>();
  for (const a of aliases) aliasesFor.set(a.workspace_id, [...(aliasesFor.get(a.workspace_id) ?? []), a]);

  const now = new Map<string, number>();
  const before = new Map<string, number>();
  const seen = new Set<string>();
  const large: LargePayment[] = [];
  for (const t of transactions) {
    const day = String(t.occurred_at).slice(0, 10);
    const inNow = day >= current.start && day <= current.end;
    const inBefore = day >= previous.start && day <= previous.end;
    if (!inNow && !inBefore) continue;
    seen.add(day.slice(0, 7));
    const value = spendAmount(t);
    if (value == null) continue;
    const sentOn = t.tx_type === "expense" && !!t.target_workspace_id;
    if (household && sentOn) continue;
    const category = normalize(t.category, aliasesFor.get(t.workspace_id) ?? []) ?? "Uncategorized";
    const side = inNow ? now : before;
    side.set(category, (side.get(category) ?? 0) + value);
    if (inNow && value > LARGE_PAYMENT && !sentOn && !NOT_TRIMMABLE.includes(category)) {
      large.push({
        id: t.id,
        date: day,
        description: t.description?.trim() || "No description",
        category,
        workspaceId: t.workspace_id,
        amount: value,
      });
    }
  }

  const sum = (m: Map<string, number>) => Array.from(m.values()).reduce((s, v) => s + v, 0);
  const categories = Array.from(new Set([...now.keys(), ...before.keys()]))
    .map((category) => {
      const n = (now.get(category) ?? 0) / months;
      const b = (before.get(category) ?? 0) / months;
      return { category, now: n, before: b, change: n - b };
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.category.localeCompare(b.category));
  large.sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date));
  const overLimit = large.reduce((s, p) => s + p.amount - LARGE_PAYMENT, 0);

  return {
    current,
    previous,
    nowPerMonth: sum(now) / months,
    beforePerMonth: sum(before) / months,
    categories,
    emptyMonths: [...previous.months, ...current.months].filter((m) => !seen.has(m)),
    large,
    largeTotal: large.reduce((s, p) => s + p.amount, 0),
    overLimit,
    overLimitPerYear: (overLimit / months) * 12,
  };
}
