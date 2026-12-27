// Finds transactions that repeat about once a month and projects them into
// this month and the next, for the dashboard's cash flow card.
// No runtime imports, so tests can load it directly.
import type { ProjectedItem } from "@/components/cashflow-calendar";

export type RecurringTx = {
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
};

// Amounts may drift this much (exchange rates, small fee changes) and still be
// the same bill. A shop visited in two months varies far more.
const MAX_AMOUNT_RATIO = 1.25;

// Money moved between own accounts isn't income or a bill, and money paid back
// answers a cost already made, so last month's says nothing about the next.
const SKIP_TYPES = new Set(["reimbursement", "transfer", "transfer_in", "cc_payment", "cc_payment_received"]);

function nextMonthOf(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

function daysIn(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** today: YYYY-MM-DD. `payOn` gives the date money in is expected, when it follows the end of the month. */
export function projectRecurring(
  txs: RecurringTx[],
  today: string,
  payOn?: (dates: string[], month: string) => string | null
): ProjectedItem[] {
  const groups = new Map<string, RecurringTx[]>();
  for (const t of txs) {
    if (SKIP_TYPES.has(t.tx_type)) continue;
    // Digits, punctuation and bracketed notes change each month (dates,
    // reference numbers, "(KBank stmt)").
    const name = (t.description ?? "")
      .toLowerCase()
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^\p{L}\p{M}]+/gu, " ")
      .trim();
    if (!name) continue;
    const key = `${name}|${t.direction}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  const thisMonth = today.slice(0, 7);
  const nextMonth = nextMonthOf(thisMonth);
  const result: ProjectedItem[] = [];

  for (const [key, rows] of groups) {
    const months = new Set(rows.map((r) => r.occurred_at.slice(0, 7)));
    // About once a month: one extra allows a payment that slips past month end
    // (2 Nov and 30 Nov). More than that is everyday spending.
    if (months.size < 2 || rows.length > months.size + 1) continue;
    const amounts = rows.map((r) => Number(r.amount));
    const low = Math.min(...amounts);
    if (low <= 0 || Math.max(...amounts) > low * MAX_AMOUNT_RATIO) continue;

    const latest = rows.reduce((a, b) => (b.occurred_at > a.occurred_at ? b : a));
    const dayCount = new Map<number, number>();
    for (const r of rows) {
      const d = Number(r.occurred_at.slice(8, 10));
      dayCount.set(d, (dayCount.get(d) ?? 0) + 1);
    }
    const day = [...dayCount].sort((a, b) => b[1] - a[1])[0][0];

    for (const month of months.has(thisMonth) ? [nextMonth] : [thisMonth, nextMonth]) {
      const payday = latest.direction === "credit" ? payOn?.(rows.map((r) => r.occurred_at), month) : null;
      const likelyDay = payday ? Number(payday.slice(8, 10)) : Math.min(day, daysIn(month));
      result.push({
        key,
        description: latest.description ?? "",
        avgAmount: amounts.reduce((s, a) => s + a, 0) / amounts.length,
        direction: latest.direction === "credit" ? "credit" : "debit",
        txType: latest.tx_type,
        category: latest.category,
        likelyDay,
        projectedMonth: month,
        alreadyOccurred: month === thisMonth && likelyDay < Number(today.slice(8, 10)),
      });
    }
  }
  return result;
}
