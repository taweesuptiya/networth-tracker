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
export type CashEvent = { date: string; label: string; amount: number; saved?: boolean }; // money in is positive; saved: already in your records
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
// Pay often lands a set number of weekdays before the month ends, so its date
// moves: 29 Sept, 29 Oct, 27 Nov. When the newest three payments agree on that
// number, this is it. Null when they don't, or came on the same date.
// Public holidays aren't known here, so pay can come a day or so earlier.
const MONTH_END_WEEKDAYS = 4;
const isWeekday = (date: string) => new Date(time(date)).getUTCDay() % 6 !== 0;
export function weekdaysFromEnd(dates: string[]): number | null {
  const newest = dates.map((d) => d.slice(0, 10)).sort().slice(-PAY_MONTHS);
  if (newest.length < PAY_MONTHS || !newest.every(isWeekday) || new Set(newest.map((d) => d.slice(8))).size === 1) return null;
  const after = newest.map((d) => {
    let n = 0;
    for (let next = addDays(d, 1); next.slice(0, 7) === d.slice(0, 7); next = addDays(next, 1)) n += Number(isWeekday(next));
    return n;
  });
  return new Set(after).size === 1 && after[0] <= MONTH_END_WEEKDAYS ? after[0] : null;
}
export function payDate(month: string, pay: { day: number; fromEnd: number | null }): string {
  if (pay.fromEnd == null) return onDay(month, pay.day);
  let date = monthEnd(month);
  for (let left = pay.fromEnd; ; date = addDays(date, -1)) {
    if (!isWeekday(date)) continue;
    if (left === 0) return date;
    left -= 1;
  }
}
// The day the saved cash is from: when most of the money was last checked. An
// older balance than this says too little, so it counts from this many days ago.
export const OLD_CASH_DAYS = 31;
export function cashDate(accounts: { value: number; savedOn: string | null }[], today: string): string {
  const floor = addDays(today, -OLD_CASH_DAYS);
  const newest = accounts
    .filter((a) => a.value > 0)
    .map((a) => ({ value: a.value, on: a.savedOn?.slice(0, 10) ?? floor }))
    .sort((a, b) => b.on.localeCompare(a.on));
  const half = newest.reduce((s, a) => s + a.value, 0) / 2;
  let sum = 0;
  for (const a of newest) {
    sum += a.value;
    if (sum >= half) return a.on > today ? today : a.on < floor ? floor : a.on;
  }
  return today;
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
export type Pay = { category: string; amount: number; day: number; fromEnd: number | null; missing: string | null };
export function regularPay(transactions: FlowTx[], today: string): Pay[] {
  const lastFull = nextMonth(today.slice(0, 7), -1);
  const newest = lastRecorded(transactions, today);
  const gap = newest === lastFull ? null : nextMonth(newest);
  const onTime = payIn(transactions, newest).map((p) => ({ ...p, missing: gap }));
  const late = payIn(transactions, nextMonth(newest, -1))
    .filter((p) => !transactions.some((t) => isPay(t, p.category) && t.occurred_at.slice(0, 7) === newest))
    .map((p) => ({ ...p, missing: newest }));
  return [...onTime, ...late, ...sameSums(transactions, today)].sort((a, b) => b.amount - a.amount);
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

// What a payment is known by: its category or, when none is saved, its exact
// amount, as the same sum every month is most likely the same person.
const SAME_SUM_FROM = 1000;
function payName(t: FlowTx): string | null {
  if (t.tx_type !== "income") return null;
  const amount = Number(t.amount);
  return t.category?.trim() || (amount >= SAME_SUM_FROM ? `${amount.toLocaleString("en-US")} a month, no name saved` : null);
}
const isPay = (t: FlowTx, name: string) => payName(t) === name;

// The same sum with no name, at least four times in the last six full months
// and still coming in the last three. A month may be missed or paid late.
export const SAME_SUM_TIMES = 4;
function sameSums(transactions: FlowTx[], today: string): Pay[] {
  const thisMonth = today.slice(0, 7);
  const found = new Map<string, FlowTx[]>();
  for (const t of transactions) {
    const name = payName(t);
    const month = t.occurred_at.slice(0, 7);
    if (!name || t.category?.trim() || month >= thisMonth || month < nextMonth(thisMonth, -SPEND_MONTHS)) continue;
    found.set(name, [...(found.get(name) ?? []), t]);
  }
  return [...found].flatMap(([category, rows]) => {
    const dates = rows.map((t) => t.occurred_at.slice(0, 10)).sort();
    const last = dates[rows.length - 1];
    if (rows.length < SAME_SUM_TIMES || last.slice(0, 7) < nextMonth(thisMonth, -LATE_MONTHS)) return [];
    return [{ category, amount: Number(rows[0].amount), day: Number(last.slice(8)), fromEnd: weekdaysFromEnd(dates), missing: null }];
  });
}

// Income in each of the three months up to `last`.
function payIn(transactions: FlowTx[], last: string): Omit<Pay, "missing">[] {
  const months = Array.from({ length: PAY_MONTHS }, (_, i) => nextMonth(last, -i));
  const byCategory = new Map<string, { totals: Map<string, number>; main: Map<string, FlowTx> }>();
  for (const t of transactions) {
    const category = t.category?.trim();
    const month = t.occurred_at.slice(0, 7);
    if (t.tx_type !== "income" || !category || !months.includes(month)) continue;
    const c = byCategory.get(category) ?? { totals: new Map(), main: new Map() };
    byCategory.set(category, c);
    c.totals.set(month, (c.totals.get(month) ?? 0) + Number(t.amount));
    // The main payment of each month says which day pay comes.
    if (Number(t.amount) > Number(c.main.get(month)?.amount ?? 0)) c.main.set(month, t);
  }
  return [...byCategory]
    .filter(([, c]) => c.totals.size === PAY_MONTHS)
    .map(([category, c]) => ({
      category,
      amount: Math.min(...c.totals.values()),
      day: Number(c.main.get(last)?.occurred_at.slice(8, 10) ?? 1),
      fromEnd: weekdaysFromEnd([...c.main.values()].map((t) => t.occurred_at)),
    }));
}

// The middle month's spending, after money paid back. Rows with no category
// may be card bills, and loan payments are listed as bills, so both are out.
// The newest months are left out while under half the usual was spent, before
// money paid back: their card statements have most likely not arrived.
export function usualSpending(transactions: FlowTx[], today: string): number {
  const totals = new Map<string, { net: number; spent: number }>();
  const newest = lastRecorded(transactions, today);
  const from = nextMonth(newest, 1 - SPEND_MONTHS - LATE_MONTHS);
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
    const m = totals.get(month) ?? { net: 0, spent: 0 };
    totals.set(month, { net: m.net + out, spent: m.spent + Math.max(0, out) });
  }
  const list = [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([month, total]) => ({ month, ...total }));
  const upTo = (n: number) => list.slice(0, n).filter((m) => m.month > nextMonth(list[n - 1].month, -SPEND_MONTHS));
  let n = list.length;
  for (; n > PAY_MONTHS; n -= 1) {
    const before = upTo(n).slice(0, -1);
    if (before.length < PAY_MONTHS || list[n - 1].spent >= median(before.map((m) => m.spent)) / 2) break;
  }
  return n === 0 ? 0 : Math.max(0, median(upTo(n).map((m) => m.net)));
}

// How many days before its due date a loan's payment usually leaves the bank,
// from payments of the same amount in the last six months. Zero when unknown.
const EARLY_DAYS = 10;
export function daysEarly(transactions: FlowTx[], loan: { due: number; dueDate: string }, today: string): number {
  const dueDay = Number(loan.dueDate.slice(8, 10));
  const from = nextMonth(today.slice(0, 7), -SPEND_MONTHS);
  const early = transactions
    .filter(
      (t) =>
        t.direction === "debit" &&
        LOAN_CATEGORY.test(t.category ?? "") &&
        Math.abs(Number(t.amount) - loan.due) < 1 &&
        t.occurred_at.slice(0, 7) >= from &&
        t.occurred_at.slice(0, 10) <= today
    )
    .map((t) => {
      const paid = t.occurred_at.slice(0, 10);
      const same = onDay(paid.slice(0, 7), dueDay);
      const due = paid <= same ? same : onDay(nextMonth(paid.slice(0, 7)), dueDay);
      return Math.round((time(due) - time(paid)) / 86_400_000);
    });
  // One odd month shouldn't move it, and a longer gap is a late payment.
  const usual = early.length < 2 ? 0 : Math.floor(median(early));
  return usual <= EARLY_DAYS ? usual : 0;
}

// Pay and bills up to `until` that the cash saved on `asOf` can't include: pay
// after that day, bills paid since or still to pay, and later loan payments.
export type FlowBill = {
  names: string[];
  isCard: boolean;
  once?: boolean;
  due: number;
  left: number;
  dueDate: string;
  paid?: number;
  paidOn?: string | null;
};
export function expectedEvents(input: {
  transactions: FlowTx[];
  bills: FlowBill[];
  today: string;
  asOf?: string;
  until: string;
}): CashEvent[] {
  const { transactions, bills, today, asOf = today, until } = input;
  const thisMonth = today.slice(0, 7);
  const events: CashEvent[] = [];
  for (const p of regularPay(transactions, today)) {
    for (let month = asOf.slice(0, 7); month <= nextMonth(thisMonth); month = nextMonth(month)) {
      const got = transactions.find(
        (t) => isPay(t, p.category) && t.occurred_at.slice(0, 7) === month && Number(t.amount) >= p.amount * 0.5
      );
      const date = got ? got.occurred_at.slice(0, 10) : payDate(month, p);
      if (date > asOf) events.push({ date, label: p.category, amount: got ? Number(got.amount) : p.amount, ...(got && { saved: true }) });
    }
  }
  for (const b of bills) {
    const label = b.names.join(" and ");
    if (b.paid && b.paidOn && b.paidOn > asOf) events.push({ date: b.paidOn, label, amount: -b.paid, saved: true });
    // A loan leaves the bank on its usual day. If that has passed, it counts on the due date.
    const early = b.isCard || b.once ? 0 : daysEarly(transactions, b, today);
    const leaves = (due: string) => (addDays(due, -early) >= today ? addDays(due, -early) : due);
    if (b.left >= 1 && leaves(b.dueDate) <= until) events.push({ date: leaves(b.dueDate), label, amount: -b.left });
    // A card's next bill isn't known yet, but a loan asks for the same again,
    // unless it is owed to a person.
    if (b.isCard || b.once) continue;
    for (let n = 1; ; n += 1) {
      const due = onDay(nextMonth(b.dueDate.slice(0, 7), n), Number(b.dueDate.slice(8, 10)));
      if (leaves(due) > until) break;
      if (due > today) events.push({ date: leaves(due), label, amount: -b.due });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

// The balance at the end of each day from today. Spending runs from the day the
// cash was saved, so an old balance doesn't look better with every day that
// passes. That day keeps the saved balance, and anything due by then counts on
// the next one.
export function project(input: {
  cash: number;
  today: string;
  asOf?: string;
  until: string;
  events: CashEvent[];
  spendPerMonth: number;
}): { points: CashPoint[]; lowest: CashPoint; belowZero: string | null } {
  const { cash, today, asOf = today, until, events, spendPerMonth } = input;
  const first = addDays(asOf, 1);
  const byDate = new Map<string, number>();
  for (const e of events) {
    const date = e.date < first ? first : e.date;
    byDate.set(date, (byDate.get(date) ?? 0) + e.amount);
  }
  const points: CashPoint[] = asOf === today ? [{ date: today, balance: cash }] : [];
  let balance = cash;
  for (let date = first; date <= until; date = addDays(date, 1)) {
    balance += (byDate.get(date) ?? 0) - spendPerMonth / Number(monthEnd(date.slice(0, 7)).slice(8));
    if (date >= today) points.push({ date, balance });
  }
  return {
    points,
    lowest: points.reduce((low, p) => (p.balance < low.balance ? p : low)),
    belowZero: points.find((p) => p.balance < 0)?.date ?? null,
  };
}
