import type { MonthRow } from "./projection";

// A projection that starts next month still needs the past year on the
// dashboard's charts. Adds those months with nothing projected in them (NaN, so
// the line has a gap). The import is for types only, so tests can load this file.
export function withPastYear(rows: MonthRow[], thisMonth: string): MonthRow[] {
  if (rows.length === 0) return rows;
  const [y, m] = thisMonth.split("-").map(Number);
  const past: MonthRow[] = [];
  for (let i = 11; i >= 0; i--) {
    const month = new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7);
    if (month >= rows[0].month) break;
    const empty = Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, typeof v === "number" ? 0 : v]));
    past.push({ ...(empty as MonthRow), month, expense_breakdown: [], total_networth: NaN });
  }
  return [...past, ...rows];
}
