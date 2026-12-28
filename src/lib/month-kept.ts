// What a workspace kept in each full month, and out of what. No runtime
// imports, so tests can load this file directly.
type Month = { month: string; income: number; earned_income: number; moved_in: number; net: number };
// base: the money it is measured against. rate: null when that is too little to compare.
export type MonthKept = { month: string; kept: number; base: number; rate: number | null };

// Money moved in can be a loan, so where pay is the main income it is left out:
// borrowing isn't saving. A workspace that lives on money moved in, like a
// shared household, is measured against everything that came in instead. The
// running month waits until it is over, since pay often lands at its end, and
// `leaveOut` holds finished months whose statements are not all saved yet.
export function monthsKept(months: Month[], currentMonth: string, leaveOut: string[] = []): MonthKept[] {
  const total = (pick: (m: Month) => number) => months.reduce((s, m) => s + pick(m), 0);
  const paid = total((m) => m.earned_income) > total((m) => m.moved_in);
  const full = months.flatMap((m) => {
    if (m.month >= currentMonth || leaveOut.includes(m.month)) return [];
    const base = paid ? m.earned_income : m.income;
    const kept = paid ? m.net - m.moved_in : m.net;
    return base > 0 ? [{ month: m.month, kept, base }] : [];
  });
  // A month with a little interest and no pay saved yet would show thousands of
  // percent, so under a quarter of a usual month gets no rate of its own.
  const sorted = full.map((m) => m.base).sort((a, b) => a - b);
  const usual = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return full.map((m) => ({ ...m, rate: m.base < usual / 4 ? null : m.kept / m.base }));
}

// Everything kept, out of everything that came in. Averaging each month's rate
// would let one thin month outweigh the rest.
export function keptRate(months: MonthKept[]): number | null {
  const base = months.reduce((s, m) => s + m.base, 0);
  return base > 0 ? months.reduce((s, m) => s + m.kept, 0) / base : null;
}
