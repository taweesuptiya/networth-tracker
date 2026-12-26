// Where income comes from, whether pay changed, and which rows counted as
// income may be something else. Pure functions with no imports, so tests can
// load this file directly.

export type IncomeTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
};
export type Source = { name: string; total: number; payments: number; last: string; share: number };
export type IncomeMonth = { month: string; pay: number; other: number; unsorted: number; total: number };
export type PayChange = { now: number; before: number; since: string };
export type Doubt = {
  tx: IncomeTx;
  // refund: tax coming back. claim: an insurer paid. payback: filed under a
  // category that is otherwise only spent on. vague: "Other" says nothing.
  why: "refund" | "claim" | "payback" | "vague";
};

export const PAY_CATEGORY = "Salary";
export const NO_CATEGORY = "No category";
export const ASK_FROM = 500; // smaller rows change nothing worth asking about
const PAY_MONTHS = 3;
const PAY_CHANGE = 0.03;
const TAX = /กรมสรรพากร|revenue department|tax refund/i;
const INSURER = /insurance|ประกัน/i;
const VAGUE = /^(other|other income|misc)$/i;

const isIncome = (t: IncomeTx) => t.direction === "credit" && (t.tx_type === "income" || t.tx_type === "auto");
const label = (t: IncomeTx) => t.category?.trim() || NO_CATEGORY;
const monthOf = (iso: string) => iso.slice(0, 7);
const back = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
};
const median = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// Compares the last three months that had pay with the three before. The middle
// value is used, so one month with a bonus doesn't look like a raise.
export function payChange(pay: { month: string; total: number }[]): PayChange | null {
  const paid = pay.filter((p) => p.total > 0).sort((a, b) => a.month.localeCompare(b.month));
  if (paid.length < PAY_MONTHS * 2) return null;
  const recent = paid.slice(-PAY_MONTHS);
  const now = median(recent.map((p) => p.total));
  const before = median(paid.slice(-PAY_MONTHS * 2, -PAY_MONTHS).map((p) => p.total));
  if (Math.abs(now - before) <= before * PAY_CHANGE) return null;
  // The first month of the present run that is nearer the new level than the old.
  let since = recent[recent.length - 1].month;
  for (const p of [...paid].reverse()) {
    if (Math.abs(p.total - now) >= Math.abs(p.total - before)) break;
    since = p.month;
  }
  return { now, before, since };
}

export function summarizeIncome(transactions: IncomeTx[], today: string) {
  const thisMonth = monthOf(today);
  const first = back(thisMonth, 11);
  const inWindow = (t: IncomeTx) => monthOf(t.occurred_at) >= first && monthOf(t.occurred_at) <= thisMonth;
  const rows = transactions.filter((t) => isIncome(t) && inWindow(t));
  const total = rows.reduce((s, t) => s + Number(t.amount), 0);

  const sources = new Map<string, Source>();
  const months = new Map<string, IncomeMonth>();
  for (let i = 0; i < 12; i++) {
    const month = back(thisMonth, i);
    months.set(month, { month, pay: 0, other: 0, unsorted: 0, total: 0 });
  }
  for (const t of rows) {
    const name = label(t);
    const amount = Number(t.amount);
    const s = sources.get(name) ?? { name, total: 0, payments: 0, last: "", share: 0 };
    s.total += amount;
    s.payments += 1;
    if (t.occurred_at > s.last) s.last = t.occurred_at;
    sources.set(name, s);
    const m = months.get(monthOf(t.occurred_at))!;
    m[name === PAY_CATEGORY ? "pay" : name === NO_CATEGORY ? "unsorted" : "other"] += amount;
    m.total += amount;
  }

  // How often each category is spent on, per workspace, to spot a payback.
  const spent = new Map<string, number>();
  const earned = new Map<string, number>();
  for (const t of transactions) {
    if (!t.category?.trim()) continue;
    const key = `${t.workspace_id}|${label(t)}`;
    if (t.tx_type === "expense") spent.set(key, (spent.get(key) ?? 0) + 1);
    else if (isIncome(t)) earned.set(key, (earned.get(key) ?? 0) + 1);
  }
  const doubts = rows
    .flatMap((t): Doubt[] => {
      if (Number(t.amount) < ASK_FROM || !t.category?.trim()) return [];
      const key = `${t.workspace_id}|${label(t)}`;
      if (VAGUE.test(label(t))) {
        const d = t.description ?? "";
        return [{ tx: t, why: TAX.test(d) ? "refund" : INSURER.test(d) ? "claim" : "vague" }];
      }
      return (spent.get(key) ?? 0) > (earned.get(key) ?? 0) ? [{ tx: t, why: "payback" }] : [];
    })
    .sort((a, b) => Number(b.tx.amount) - Number(a.tx.amount));

  const byMonth = [...months.values()];
  return {
    first,
    total,
    unsorted: sources.get(NO_CATEGORY) ?? null,
    sources: [...sources.values()]
      .map((s) => ({ ...s, share: total > 0 ? (s.total / total) * 100 : 0 }))
      .sort((a, b) => b.total - a.total),
    months: byMonth,
    change: payChange(byMonth.map((m) => ({ month: m.month, total: m.pay }))),
    doubts,
  };
}
