// What a workspace kept in each full month, and out of what. No runtime
// imports, so tests can load this file directly.
type Month = { month: string; income: number; earned_income: number; moved_in: number; net: number };
export type MonthKept = { month: string; kept: number; rate: number };

// Money moved in can be a loan, so where pay is the main income it is left out:
// borrowing isn't saving. A workspace that lives on money moved in, like a
// shared household, is measured against everything that came in instead. The
// running month waits until it is over, since pay often lands at its end.
export function monthsKept(months: Month[], currentMonth: string): MonthKept[] {
  const total = (pick: (m: Month) => number) => months.reduce((s, m) => s + pick(m), 0);
  const paid = total((m) => m.earned_income) > total((m) => m.moved_in);
  return months.flatMap((m) => {
    if (m.month >= currentMonth) return [];
    const base = paid ? m.earned_income : m.income;
    const kept = paid ? m.net - m.moved_in : m.net;
    return base > 0 ? [{ month: m.month, kept, rate: kept / base }] : [];
  });
}
