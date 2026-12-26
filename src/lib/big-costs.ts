// Large costs that don't come every month, turned into an amount to set aside.
// Pure functions with no imports, so tests can load this file directly.

export type CostTx = {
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

export const SIZES = [5_000, 10_000, 20_000];
export const DEFAULT_SIZE = 10_000;
// Paid every month already, or paid back by work.
const LEFT_OUT = /^(housing|mortgage|business spending)$/i;
const DAY = 86_400_000;
const MONTH_DAYS = 365.25 / 12;

export type BigCost = { id: string; date: string; description: string; category: string; amount: number; workspaceId: string };
export type BigCosts = {
  from: string; // first day looked at
  months: number; // how much of the year has records, at most 12
  costs: BigCost[]; // biggest first
  noCategory: { count: number; total: number }; // big, but it isn't known what they were
};

const time = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

export function yearBefore(today: string): string {
  return new Date(time(today) - 364 * DAY).toISOString().slice(0, 10);
}

export function findBigCosts(input: {
  transactions: CostTx[];
  skip: Set<string>; // second copies of a charge saved twice
  size: number;
  today: string;
}): BigCosts {
  const { transactions, skip, size, today } = input;
  const from = yearBefore(today);
  const costs: BigCost[] = [];
  const noCategory = { count: 0, total: 0 };
  let first: string | null = null;
  for (const t of transactions) {
    const date = t.occurred_at.slice(0, 10);
    if (date < from || date > today) continue;
    if (!first || date < first) first = date;
    const spends = t.tx_type === "expense" || (t.tx_type === "auto" && t.direction === "debit");
    if (!spends || t.target_workspace_id || skip.has(t.id)) continue;
    const amount = Number(t.amount) - Math.max(0, Number(t.principal_amount ?? 0));
    if (amount < size) continue;
    const category = t.category?.trim();
    if (!category) {
      noCategory.count += 1;
      noCategory.total += amount;
      continue;
    }
    if (LEFT_OUT.test(category)) continue;
    costs.push({
      id: t.id,
      date,
      description: t.description?.trim() || "No description",
      category,
      amount,
      workspaceId: t.workspace_id,
    });
  }
  const days = first ? (time(today) - time(first)) / DAY + 1 : 0;
  // Under a month of records says too little to scale up from.
  const months = Math.min(12, Math.max(1, Math.round((days / MONTH_DAYS) * 10) / 10));
  costs.sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return { from, months, costs, noCategory };
}

// What to put away for the chosen costs, if the next year is like the last.
export function setAside(costs: { amount: number }[], months: number): { total: number; perMonth: number; perYear: number } {
  const total = costs.reduce((s, c) => s + c.amount, 0);
  const perMonth = months > 0 ? total / months : 0;
  return { total, perMonth, perYear: perMonth * 12 };
}

export function groupByCategory<T extends { category: string; amount: number }>(costs: T[]) {
  const groups = new Map<string, T[]>();
  for (const c of costs) groups.set(c.category, [...(groups.get(c.category) ?? []), c]);
  return [...groups]
    .map(([category, list]) => ({ category, costs: list, total: list.reduce((s, c) => s + c.amount, 0) }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
}
