// What was really owned at the end of each month, best source first. Shared by
// the dashboard and Projection so they can't disagree. No runtime imports, so
// tests can load this file directly.

// The current month is today's total. A past month is its saved month-end
// values, else its last daily total, else the next known month's total (or today's)
// walked back through the cash flow since. Months ahead, and months with nothing, are left out.
export function actualWorth(o: {
  months: string[];
  current: string;
  today: number;
  saved: Map<string, number>;
  daily: Map<string, number>;
  cash: Map<string, number>; // see cashByMonth
}): { month: string; total: number }[] {
  const known = (m: string) => [o.saved.get(m), o.daily.get(m)].find((v) => v != null && v > 0);
  const knownMonths = [...new Set([...o.saved.keys(), ...o.daily.keys()])]
    .filter((m) => m < o.current && known(m) != null)
    .sort();
  return o.months.flatMap((month) => {
    if (month === o.current && o.today > 0) return [{ month, total: o.today }];
    const real = known(month);
    if (real != null) return [{ month, total: real }];
    if (month > o.current || !o.cash.has(month)) return [];
    const from = knownMonths.find((m) => m > month) ?? o.current;
    let total = from === o.current ? o.today : known(from)!;
    for (const [m, change] of o.cash) if (m > month && m <= from) total -= change;
    return [{ month, total }];
  });
}

// How much each month changed the cash held. Paying a loan down isn't spending,
// so `net` leaves it out, but the money still left the account.
export function cashByMonth(
  months: { month: string; net: number; debt_principal: number }[]
): Map<string, number> {
  return new Map(months.map((m) => [m.month, m.net - m.debt_principal]));
}

// What was owed at the end of a month: today's debts plus what has been paid
// off since.
export function owedAt(
  month: string,
  owedNow: number,
  months: { month: string; debt_principal: number }[]
): number {
  return months.reduce((sum, m) => (m.month > month ? sum + m.debt_principal : sum), owedNow);
}
