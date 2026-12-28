// What the household keeps each month, all workspaces together, and how long
// its cash would last. Pure functions with no imports, so tests can load this
// file directly.

export type SavingsTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  principal_amount: number | null;
  target_workspace_id: string | null;
};

export type SavingsMonth = {
  month: string;
  earned: number;
  spent: number; // after money paid back; loan payments count interest only
  loanPaidDown: number;
  kept: number; // earned less spent; paying down the loan is part of it
  rate: number | null; // kept as a percent of earned; null when nothing was earned
  missing: string[]; // workspaces with no records that month
};
export type SavingsSummary = {
  months: SavingsMonth[]; // this year's full months, newest first
  counted: number; // how many of them are in the totals
  gaps: string[]; // months of this year where a workspace has nothing saved, though it does before and after: listed, not in the totals
  earned: number;
  spent: number;
  unsortedSpending: number; // part of spent that has no category
  loanPaidDown: number;
  kept: number;
  rate: number | null;
  recent: SavingsMonth[]; // the last months with records, across years, without an unfinished newest one
  outgoPerMonth: number; // spending plus loan paydown, over `recent`
  outgoUnsorted: number; // part of that spending with no category, all of `recent` together
  outgoLow: number | null; // the same without rows that have no category and may be card bills counted twice; null when they hardly matter
  outgoMonths: number;
  cash: number;
  coverMonths: number | null; // null when there is no outgo to measure against
};

export const COVER_WINDOW = 6;
const LATE_BELOW = 0.6;
const UNSURE = 0.05; // unsorted spending below this share of the outgo is not worth a second figure
const rateOf = (kept: number, earned: number) => (earned > 0 ? (kept / earned) * 100 : null);

// The year of the last full month: in January there is none yet this year, so
// the page looks back at the year just finished.
export function reviewYear(today: string): string {
  const year = Number(today.slice(0, 4));
  return String(today.slice(5, 7) === "01" ? year - 1 : year);
}

// Where to load records from: the year on show, and enough months before today
// to average even when the year is new and its statements are late.
export function savingsFrom(today: string): string {
  const [y, m] = today.split("-").map(Number);
  const back = new Date(Date.UTC(y, m - 1 - COVER_WINDOW - 3, 1)).toISOString().slice(0, 10);
  const start = `${reviewYear(today)}-01-01`;
  return back < start ? back : start;
}
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

export function summarizeSavings(input: {
  transactions: SavingsTx[]; // from savingsFrom(today)
  workspaces: { id: string; name: string }[];
  cash: number;
  today: string; // YYYY-MM-DD
  real?: Set<string>; // rows with no category known to be real spending
  leaveOut?: string[]; // months not all saved yet: listed, but not in the year's totals
}): SavingsSummary {
  const { transactions, workspaces, cash, today, real, leaveOut = [] } = input;
  const thisMonth = today.slice(0, 7);
  const rows = new Map<string, { earned: number; spent: number; loan: number; unsorted: number; doubt: number; count: number; seen: Set<string> }>();
  for (const t of transactions) {
    const month = String(t.occurred_at).slice(0, 7);
    if (month >= thisMonth) continue;
    const r = rows.get(month) ?? { earned: 0, spent: 0, loan: 0, unsorted: 0, doubt: 0, count: 0, seen: new Set<string>() };
    rows.set(month, r);
    r.seen.add(t.workspace_id);
    r.count += 1;
    const amount = Number(t.amount);
    if (t.tx_type === "income") r.earned += amount;
    else if (t.tx_type === "reimbursement") r.spent -= amount;
    else if (t.tx_type === "auto" && t.direction === "debit") {
      r.spent += amount;
      if (!t.category?.trim()) {
        r.unsorted += amount;
        if (!real?.has(t.id)) r.doubt += amount;
      }
    } else if (t.tx_type === "expense" && !t.target_workspace_id) {
      // Money sent to the other workspace is spent there, so it isn't counted here.
      const principal = Math.min(amount, Math.max(0, Number(t.principal_amount ?? 0)));
      r.spent += amount - principal;
      r.loan += principal;
      if (!t.category?.trim()) {
        r.unsorted += amount - principal;
        if (!real?.has(t.id)) r.doubt += amount - principal;
      }
    }
  }

  const all = Array.from(rows, ([month, r]): SavingsMonth => {
    const kept = r.earned - r.spent;
    return {
      month,
      earned: r.earned,
      spent: r.spent,
      loanPaidDown: r.loan,
      kept,
      rate: rateOf(kept, r.earned),
      missing: workspaces.filter((w) => !r.seen.has(w.id)).map((w) => w.name),
    };
  }).sort((a, b) => b.month.localeCompare(a.month));

  const sum = (list: SavingsMonth[], pick: (m: SavingsMonth) => number) => list.reduce((s, m) => s + pick(m), 0);
  const months = all.filter((m) => m.month.slice(0, 4) === reviewYear(today));
  // Half a household says nothing about what it kept. Before a workspace's first
  // record and after its last there is no telling, so those months still count.
  const isGap = (m: SavingsMonth) =>
    workspaces.some((w) => {
      const has = all.filter((x) => rows.get(x.month)!.seen.has(w.id)).map((x) => x.month);
      return !has.includes(m.month) && has.some((x) => x < m.month) && has.some((x) => x > m.month);
    });
  const gaps = months.filter(isGap).map((m) => m.month);
  const counted = months.filter((m) => !leaveOut.includes(m.month) && !gaps.includes(m.month));
  const count = (m: SavingsMonth) => rows.get(m.month)!.count;
  const outgo = (m: SavingsMonth) => m.spent + m.loanPaidDown;
  const unsorted = (list: SavingsMonth[]) => list.reduce((s, m) => s + rows.get(m.month)!.unsorted, 0);
  // A newest month with far fewer records than usual is waiting for its statements.
  // Records are counted, not added up: a quiet month can be complete.
  const older = all.slice(1, COVER_WINDOW + 1);
  const late = older.length >= 3 && count(all[0]) < middle(older.map(count)) * LATE_BELOW;
  const recent = late ? older : all.slice(0, COVER_WINDOW);
  const outgoPerMonth = recent.length > 0 ? sum(recent, outgo) / recent.length : 0;
  const doubtPerMonth = recent.length > 0 ? recent.reduce((s, m) => s + rows.get(m.month)!.doubt, 0) / recent.length : 0;
  const earned = sum(counted, (m) => m.earned);
  const kept = sum(counted, (m) => m.kept);
  return {
    months,
    counted: counted.length,
    gaps,
    earned,
    spent: sum(counted, (m) => m.spent),
    unsortedSpending: unsorted(counted),
    loanPaidDown: sum(counted, (m) => m.loanPaidDown),
    kept,
    rate: rateOf(kept, earned),
    recent,
    outgoPerMonth,
    outgoUnsorted: unsorted(recent),
    outgoLow: outgoPerMonth > 0 && doubtPerMonth >= outgoPerMonth * UNSURE ? Math.max(0, outgoPerMonth - doubtPerMonth) : null,
    outgoMonths: recent.length,
    cash,
    coverMonths: outgoPerMonth > 0 ? cash / outgoPerMonth : null,
  };
}
