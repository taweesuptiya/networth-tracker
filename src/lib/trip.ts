// What a trip cost: everything spent between two dates, plus bookings made
// before it. Pure functions with no imports, so tests can load this file.

export type TripTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  target_workspace_id: string | null;
};

export const BOOKING_DAYS = 180; // how far back to look for bookings
export const USUAL_DAYS = 90; // the stretch before the trip that shows a normal day
export const MAX_DAYS = 92;
const TRAVEL = /travel/i;
// Paid at home whether you travel or not, or paid back by work.
const NOT_TRIP = /^(housing|mortgage|business spending)$/i;
// USD is left out: most of it is online subscriptions.
const FOREIGN = /\b(EUR|GBP|JPY|IDR|VND|SGD|HKD|CNY|TWD|KRW|MYR|AUD|CHF)\b|cross border/i;

const DAY = 86_400_000;
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
export const addDays = (iso: string, n: number) => new Date(time(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((time(to) - time(from)) / DAY) + 1;

const isDate = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(time(s)) && addDays(s, 0) === s;

// The dates asked for, or null when they can't be used.
export function parseTrip(from?: string, to?: string): { from: string; to: string } | null {
  if (!isDate(from) || !isDate(to) || to < from || daysBetween(from, to) > MAX_DAYS) return null;
  return { from, to };
}

// Runs of days with foreign payments: at least two such days, at most three
// quiet days between them. Newest first.
export function suggestTrips(
  rows: { occurred_at: string; description: string | null; tx_type: string }[]
): { from: string; to: string }[] {
  const days = [
    ...new Set(
      rows
        .filter((r) => r.tx_type === "expense" && FOREIGN.test(r.description ?? ""))
        .map((r) => String(r.occurred_at).slice(0, 10))
    ),
  ].sort();
  const runs: string[][] = [];
  for (const d of days) {
    const run = runs[runs.length - 1];
    if (run && daysBetween(run[run.length - 1], d) <= 5) run.push(d);
    else runs.push([d]);
  }
  return runs
    .filter((r) => r.length > 1)
    .map((r) => ({ from: r[0], to: r[r.length - 1] }))
    .reverse();
}

export type TripPayment = { id: string; date: string; description: string; category: string; amount: number };
export type TripSummary = {
  days: number;
  spent: number;
  paidBack: number;
  perDay: number; // travel left out, to compare with usualPerDay
  usualPerDay: number | null; // null when nothing was recorded before the trip
  categories: { category: string; amount: number; payments: number }[];
  payments: TripPayment[]; // biggest first
  bookings: (TripPayment & { chosen: boolean })[]; // earlier travel payments, newest first
  booked: number; // the chosen ones
  total: number; // spent plus booked
};

export function summarizeTrip(input: {
  transactions: TripTx[];
  from: string;
  to: string;
  chosen: string[]; // ids of bookings that belong to this trip
}): TripSummary {
  const { transactions, from, to, chosen } = input;
  const usualFrom = addDays(from, -USUAL_DAYS);
  const bookFrom = addDays(from, -BOOKING_DAYS);
  const categories = new Map<string, { amount: number; payments: number }>();
  const payments: TripPayment[] = [];
  const bookings: (TripPayment & { chosen: boolean })[] = [];
  let paidBack = 0;
  let travelNow = 0;
  let usual = 0;
  let usualRows = 0;
  for (const t of transactions) {
    const date = String(t.occurred_at).slice(0, 10);
    const category = t.category?.trim() || "No category";
    if (t.target_workspace_id || NOT_TRIP.test(category)) continue;
    const during = date >= from && date <= to;
    const amount = Number(t.amount);
    if (t.tx_type === "reimbursement") {
      if (during) paidBack += amount;
      continue;
    }
    if (t.tx_type !== "expense" && !(t.tx_type === "auto" && t.direction === "debit")) continue;
    const travel = TRAVEL.test(category);
    const row = { id: t.id, date, description: t.description?.trim() || "No description", category, amount };
    if (during) {
      payments.push(row);
      const c = categories.get(category) ?? { amount: 0, payments: 0 };
      categories.set(category, { amount: c.amount + amount, payments: c.payments + 1 });
      if (travel) travelNow += amount;
    } else if (date < from) {
      if (travel && date >= bookFrom) bookings.push({ ...row, chosen: chosen.includes(t.id) });
      // A big row with no category is often a card bill, not a day's spending.
      if (!travel && t.category?.trim() && date >= usualFrom) {
        usual += amount;
        usualRows += 1;
      }
    }
  }
  const days = daysBetween(from, to);
  const spent = payments.reduce((s, p) => s + p.amount, 0);
  const booked = bookings.filter((b) => b.chosen).reduce((s, b) => s + b.amount, 0);
  return {
    days,
    spent,
    paidBack,
    perDay: (spent - travelNow) / days,
    usualPerDay: usualRows > 0 ? usual / USUAL_DAYS : null,
    categories: [...categories].map(([category, c]) => ({ category, ...c })).sort((a, b) => b.amount - a.amount),
    payments: payments.sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date)),
    bookings: bookings.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount),
    booked,
    total: spent + booked,
  };
}
