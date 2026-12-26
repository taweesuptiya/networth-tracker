// Where cash is heading: today's balance, regular pay, bills due and usual
// spending, day by day. Pure functions with no imports, so tests can load this
// file directly.

export type FlowTx = {
  occurred_at: string;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  target_workspace_id: string | null;
};
export type CashEvent = { date: string; label: string; amount: number }; // money in is positive
export type CashPoint = { date: string; balance: number };

export const PAY_MONTHS = 3;
export const SPEND_MONTHS = 6;
const LOAN_CATEGORY = /mortgage|home loan/i;

const time = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => iso(time(date) + n * 86_400_000);
export const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return iso(Date.UTC(y, m, 0));
};
export const nextMonth = (month: string, n = 1) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export function onDay(month: string, day: number): string {
  const last = monthEnd(month);
  const date = `${month}-${String(day).padStart(2, "0")}`;
  return date > last ? last : date;
}
function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length === 0 ? 0 : s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Income that arrived three months running, at the lowest of them. Statements
// can come weeks after payday, so the newest full month may still be missing:
// `missing` names it. Two missing months means the pay has stopped, unless
// hardly anything else is saved for them either.
export type Pay = { category: string; amount: number; day: number; missing: string | null };
export function regularPay(transactions: FlowTx[], today: string): Pay[] {
  const lastFull = nextMonth(today.slice(0, 7), -1);
  const newest = lastRecorded(transactions, today);
  const gap = newest === lastFull ? null : nextMonth(newest);
  const onTime = payIn(transactions, newest).map((p) => ({ ...p, missing: gap }));
  const late = payIn(transactions, nextMonth(newest, -1))
    .filter((p) => !transactions.some((t) => isPay(t, p.category) && t.occurred_at.slice(0, 7) === newest))
    .map((p) => ({ ...p, missing: newest }));
  return [...onTime, ...late].sort((a, b) => b.amount - a.amount);
}

// The newest full month with records: one with under a quarter of the usual
// number of rows is still waiting for its statements. Looks back three months.
export const LATE_MONTHS = 3;
export function lastRecorded(transactions: { occurred_at: string }[], today: string): string {
  const lastFull = nextMonth(today.slice(0, 7), -1);
  const rows = new Map<string, number>();
  for (const t of transactions) {
    const month = t.occurred_at.slice(0, 7);
    if (month <= lastFull) rows.set(month, (rows.get(month) ?? 0) + 1);
  }
  const usual = median([...rows.values()]);
  for (let n = 0; n < LATE_MONTHS; n += 1) {
    const month = nextMonth(lastFull, -n);
    if ((rows.get(month) ?? 0) > 0 && rows.get(month)! >= usual / 4) return month;
  }
  return lastFull;
}

const isPay = (t: FlowTx, category: string) => t.tx_type === "income" && t.category?.trim() === category;

// Income in each of the three months up to `last`.
function payIn(transactions: FlowTx[], last: string): Omit<Pay, "missing">[] {
  const months = Array.from({ length: PAY_MONTHS }, (_, i) => nextMonth(last, -i));
  const byCategory = new Map<string, { totals: Map<string, number>; last: string; biggest: number }>();
  for (const t of transactions) {
    const category = t.category?.trim();
    const month = t.occurred_at.slice(0, 7);
    if (t.tx_type !== "income" || !category || !months.includes(month)) continue;
    const c = byCategory.get(category) ?? { totals: new Map(), last: "", biggest: 0 };
    byCategory.set(category, c);
    c.totals.set(month, (c.totals.get(month) ?? 0) + Number(t.amount));
    // The day of the main payment in the newest month.
    if (month > c.last.slice(0, 7) || (month === c.last.slice(0, 7) && Number(t.amount) > c.biggest)) {
      c.last = t.occurred_at.slice(0, 10);
      c.biggest = Number(t.amount);
    }
  }
  return [...byCategory]
    .filter(([, c]) => c.totals.size === PAY_MONTHS)
    .map(([category, c]) => ({ category, amount: Math.min(...c.totals.values()), day: Number(c.last.slice(8, 10)) }));
}

// The middle month's spending, after money paid back. Rows with no category
// may be card bills, and loan payments are listed as bills, so both are out.
// A newest month with under half the usual is left out: its card statements
// have most likely not arrived.
export function usualSpending(transactions: FlowTx[], today: string): number {
  const totals = new Map<string, number>();
  const newest = lastRecorded(transactions, today);
  const from = nextMonth(newest, 1 - SPEND_MONTHS);
  for (const t of transactions) {
    const month = t.occurred_at.slice(0, 7);
    if (month < from || month > newest) continue;
    if (!t.category?.trim() || LOAN_CATEGORY.test(t.category)) continue;
    const amount = Number(t.amount);
    const out =
      t.tx_type === "reimbursement"
        ? -amount
        : (t.tx_type === "expense" && !t.target_workspace_id) || (t.tx_type === "auto" && t.direction === "debit")
          ? amount
          : 0;
    totals.set(month, (totals.get(month) ?? 0) + out);
  }
  const before = [...totals].filter(([month]) => month !== newest).map(([, total]) => total);
  if (before.length >= PAY_MONTHS && (totals.get(newest) ?? 0) < median(before) / 2) return Math.max(0, median(before));
  return Math.max(0, median([...totals.values()]));
}

// Pay and bills up to `until`: pay still to come, what is left of each bill,
// and the same loan payment again in later months.
export type FlowBill = { names: string[]; isCard: boolean; due: number; left: number; dueDate: string };
export function expectedEvents(input: {
  transactions: FlowTx[];
  bills: FlowBill[];
  today: string;
  until: string;
}): CashEvent[] {
  const { transactions, bills, today, until } = input;
  const thisMonth = today.slice(0, 7);
  const events: CashEvent[] = [];
  for (const p of regularPay(transactions, today)) {
    const got = transactions.some(
      (t) =>
        t.tx_type === "income" &&
        t.category?.trim() === p.category &&
        t.occurred_at.slice(0, 7) === thisMonth &&
        Number(t.amount) >= p.amount * 0.5
    );
    for (const month of got ? [nextMonth(thisMonth)] : [thisMonth, nextMonth(thisMonth)])
      events.push({ date: onDay(month, p.day), label: p.category, amount: p.amount });
  }
  for (const b of bills) {
    const label = b.names.join(" and ");
    if (b.left >= 1 && b.dueDate <= until) events.push({ date: b.dueDate, label, amount: -b.left });
    // A card's next bill isn't known yet, but a loan asks for the same again.
    if (b.isCard) continue;
    for (let n = 1; ; n += 1) {
      const due = onDay(nextMonth(b.dueDate.slice(0, 7), n), Number(b.dueDate.slice(8, 10)));
      if (due > until) break;
      if (due > today) events.push({ date: due, label, amount: -b.due });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

// The balance at the end of each day. Today keeps the saved balance, and
// anything already due counts tomorrow.
export function project(input: {
  cash: number;
  today: string;
  until: string;
  events: CashEvent[];
  spendPerMonth: number;
}): { points: CashPoint[]; lowest: CashPoint; belowZero: string | null } {
  const { cash, today, until, events, spendPerMonth } = input;
  const first = addDays(today, 1);
  const byDate = new Map<string, number>();
  for (const e of events) {
    const date = e.date < first ? first : e.date;
    byDate.set(date, (byDate.get(date) ?? 0) + e.amount);
  }
  const points: CashPoint[] = [{ date: today, balance: cash }];
  let balance = cash;
  for (let date = first; date <= until; date = addDays(date, 1)) {
    balance += (byDate.get(date) ?? 0) - spendPerMonth / Number(monthEnd(date.slice(0, 7)).slice(8));
    points.push({ date, balance });
  }
  return {
    points,
    lowest: points.reduce((low, p) => (p.balance < low.balance ? p : low)),
    belowZero: points.find((p) => p.balance < 0)?.date ?? null,
  };
}
