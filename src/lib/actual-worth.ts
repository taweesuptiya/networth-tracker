// What was really owned at the end of each month, best source first. Shared by
// the dashboard and Projection so they can't disagree. No runtime imports, so
// tests can load this file directly.

// The current month is today's total. A past month is its saved month-end
// values, else its last daily total, else today's total walked back through the
// cash flow of the months since. Months ahead, and months with nothing, are left out.
export function actualWorth(o: {
  months: string[];
  current: string;
  today: number;
  saved: Map<string, number>;
  daily: Map<string, number>;
  net: Map<string, number>; // cash kept, by month with records
}): { month: string; total: number }[] {
  return o.months.flatMap((month) => {
    if (month === o.current && o.today > 0) return [{ month, total: o.today }];
    const real = [o.saved.get(month), o.daily.get(month)].find((v) => v != null && v > 0);
    if (real != null) return [{ month, total: real }];
    if (month > o.current || !o.net.has(month)) return [];
    let total = o.today;
    for (const [m, net] of o.net) if (m > month) total -= net;
    return [{ month, total }];
  });
}
