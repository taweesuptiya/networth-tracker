// The budget for the months ahead against what is really spent, line by line.
// Pure functions with no imports, so tests can load this file directly.

export type Line = { label: string; amount: number };
export type PlanMonth = {
  id: string;
  month: string; // YYYY-MM
  expense_budget: number;
  net_save_budget: number;
  total_networth_budget: number;
  expense_lines: Line[];
};
export type Spent = { month: string; expense_by_category: Map<string, number> };
export type PlanRow = {
  label: string; // the line's name; a category name when there is no line yet
  budget: number | null; // null: no line yet, or not the same every month
  varies: boolean;
  average: number; // spent a month
  usual: number; // the middle month
  suggest: number;
  off: boolean; // far enough from the average to look at
  rename: string | null; // the category this line probably means
};

export const HISTORY_MONTHS = 12;
const STARTED_LATE = 7;

// Full months with records. A first month whose records begin late is only a
// part of one, so it is left out.
export function fullMonths(dates: string[]): string[] {
  const sorted = dates.map((d) => d.slice(0, 10)).sort();
  const months = [...new Set(sorted.map((d) => d.slice(0, 7)))];
  return sorted.length > 0 && Number(sorted[0].slice(8)) > STARTED_LATE ? months.slice(1) : months;
}

const key = (s: string) => s.trim().toLowerCase();
const cents = (n: number) => Math.round(n * 100) / 100;
function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length === 0 ? 0 : s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
// Round numbers are easier to budget with.
export const roundUp = (n: number) => (n <= 0 ? 0 : n < 1000 ? Math.ceil(n / 100) * 100 : Math.ceil(n / 500) * 500);

export function planRows(input: {
  ahead: PlanMonth[]; // months still to come
  spent: Spent[];
  recorded: string[]; // full months with records, any order
}): { rows: PlanRow[]; months: string[]; average: number } {
  const months = [...new Set(input.recorded)].sort().slice(-HISTORY_MONTHS);
  const history = new Map<string, { name: string; amounts: number[] }>();
  for (const s of input.spent) {
    const at = months.indexOf(s.month);
    if (at < 0) continue;
    for (const [name, amount] of s.expense_by_category) {
      const h = history.get(key(name)) ?? { name, amounts: months.map(() => 0) };
      h.amounts[at] += amount;
      history.set(key(name), h);
    }
  }
  const lines = new Map<string, { label: string; amounts: number[] }>();
  for (const m of input.ahead)
    for (const l of m.expense_lines) {
      const at = lines.get(key(l.label)) ?? { label: l.label.trim(), amounts: [] };
      at.amounts.push(Number(l.amount));
      lines.set(key(l.label), at);
    }

  const row = (label: string, budget: number | null, varies: boolean, amounts: number[], rename: string | null): PlanRow => {
    const average = cents(amounts.reduce((s, a) => s + a, 0) / Math.max(1, months.length));
    const usual = cents(median(amounts));
    // A cost that began partway through has a low average but a steady usual month.
    const gap = Math.min(Math.abs(average - (budget ?? 0)), budget == null ? Infinity : Math.abs(usual - budget));
    return {
      label,
      budget,
      varies,
      average,
      usual,
      suggest: roundUp(average),
      off: !varies && months.length > 0 && gap > Math.max(1000, (budget ?? 0) * 0.2),
      rename,
    };
  };
  const rows: PlanRow[] = [];
  const used = new Set<string>();
  for (const [k, l] of lines) {
    let found = history.get(k);
    let rename: string | null = null;
    if (!found && k.length >= 5) {
      // "Health" and "Healthcare": one name starts with the other, and that
      // category has no line of its own. Several: the one used in most months.
      const timesUsed = (h: { amounts: number[] }) => h.amounts.filter((a) => a > 0).length;
      const near = [...history]
        .filter(([h]) => !lines.has(h) && h.length >= 5 && (h.startsWith(k) || k.startsWith(h)))
        .sort((a, b) => timesUsed(b[1]) - timesUsed(a[1]));
      if (near.length > 0) {
        found = near[0][1];
        rename = found.name;
        used.add(near[0][0]);
      }
    }
    used.add(k);
    const varies = l.amounts.length !== input.ahead.length || l.amounts.some((a) => a !== l.amounts[0]);
    rows.push(row(l.label, varies ? null : l.amounts[0], varies, found?.amounts ?? months.map(() => 0), rename));
  }
  for (const [k, h] of history) if (!used.has(k)) rows.push(row(h.name, null, false, h.amounts, null));
  const worth = (r: PlanRow) => (r.rename ? 1e12 : 0) + (r.off ? 1e9 : 0) + Math.abs(r.average - (r.budget ?? 0));
  return {
    months,
    // Every category, also those where more was paid back than spent.
    average: cents(rows.reduce((s, r) => s + r.average, 0)),
    rows: rows
      .filter((r) => r.budget != null || r.varies || r.average > 0)
      .sort((a, b) => worth(b) - worth(a) || a.label.localeCompare(b.label)),
  };
}

// The months with one line changed: its amount, and its name when given. Totals
// follow; the growth on money saved or spent differently isn't worked out again.
export function changeLine(ahead: PlanMonth[], label: string, amount: number, name: string = label): PlanMonth[] {
  let carried = 0;
  return [...ahead]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => {
      const at = m.expense_lines.findIndex((l) => key(l.label) === key(label));
      const before = at < 0 ? 0 : Number(m.expense_lines[at].amount);
      const next = { label: name.trim(), amount };
      const more = amount - before;
      carried += more;
      return {
        ...m,
        expense_lines: at < 0 ? [...m.expense_lines, next] : m.expense_lines.map((l, i) => (i === at ? { ...l, ...next } : l)),
        expense_budget: cents(Number(m.expense_budget) + more),
        net_save_budget: cents(Number(m.net_save_budget) - more),
        total_networth_budget: Number(m.total_networth_budget) - carried,
      };
    });
}
