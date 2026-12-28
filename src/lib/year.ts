// One year of money, added up from the monthly totals. Pure functions with no
// imports, so tests can load this file directly.

export type YearMonth = {
  month: string; // YYYY-MM
  earned_income: number;
  moved_in: number;
  moved_out: number;
  unsorted_in: number;
  debt_principal: number;
  expense: number;
  expense_by_category: Map<string, number>;
};

export type YearCategory = { category: string; spent: number; share: number; perMonth: number; topMonth: string; topAmount: number };
export type YearSummary = {
  months: string[]; // with records
  fullMonths: number; // finished and all saved: what the monthly averages use
  missing: string[]; // months of the year so far without any
  earned: number;
  movedIn: number;
  spent: number;
  loanPaid: number;
  movedOut: number;
  bought: number; // funds and shares
  sold: number;
  sentToInvest: number; // moved to an account this app doesn't follow, to be invested
  left: number; // what came in less all of the above
  unsortedIn: number; // money in nobody has said the meaning of; in none of the totals
  categories: YearCategory[]; // most spent first
  dearest: { month: string; spent: number } | null;
  cheapest: { month: string; spent: number } | null;
};

const cents = (n: number) => Math.round(n * 100) / 100;

// In January the year worth looking at is the one just finished.
export function yearToShow(asked: string | undefined, today: string): number {
  const now = Number(today.slice(0, 4));
  const n = Number(asked);
  if (n === now || n === now - 1) return n;
  return today.slice(5, 7) === "01" ? now - 1 : now;
}

export type InvestTx = {
  occurred_at: string;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  target_workspace_id: string | null;
};

export function summarizeYear(monthly: YearMonth[], transactions: InvestTx[], year: number, today: string, leaveOut: string[] = []): YearSummary {
  const rows = monthly.filter((m) => m.month.startsWith(`${year}-`)).sort((a, b) => a.month.localeCompare(b.month));
  const months = rows.map((r) => r.month);
  const thisMonth = today.slice(0, 7);
  const missing = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).filter(
    (m) => m <= thisMonth && !months.includes(m)
  );
  const sum = (pick: (m: YearMonth) => number) => cents(rows.reduce((s, r) => s + pick(r), 0));

  const byCategory = new Map<string, { spent: number; topMonth: string; topAmount: number }>();
  for (const r of rows)
    for (const [category, amount] of r.expense_by_category) {
      const c = byCategory.get(category) ?? { spent: 0, topMonth: r.month, topAmount: -Infinity };
      c.spent += amount;
      if (amount > c.topAmount) Object.assign(c, { topMonth: r.month, topAmount: amount });
      byCategory.set(category, c);
    }
  // The month still running, or not all saved, isn't comparable with whole ones.
  const settled = rows.filter((r) => r.month < thisMonth && !leaveOut.includes(r.month));
  const averaged = settled.length > 0 ? settled : rows;
  const spent = sum((r) => r.expense);
  const categories = [...byCategory]
    .map(([category, c]) => ({
      category,
      spent: cents(c.spent),
      share: spent > 0 ? (c.spent / spent) * 100 : 0,
      perMonth: averaged.reduce((s, r) => s + (r.expense_by_category.get(category) ?? 0), 0) / Math.max(1, averaged.length),
      topMonth: c.topMonth,
      topAmount: cents(c.topAmount),
    }))
    .filter((c) => c.spent !== 0)
    .sort((a, b) => b.spent - a.spent);

  const whole = [...settled].sort((a, b) => a.expense - b.expense);
  const pick = (r: YearMonth | undefined) => (r ? { month: r.month, spent: cents(r.expense) } : null);
  const earned = sum((r) => r.earned_income);
  const movedIn = sum((r) => r.moved_in);
  const loanPaid = sum((r) => r.debt_principal);
  const movedOut = sum((r) => r.moved_out);
  const inYear = transactions.filter((t) => t.occurred_at.startsWith(`${year}-`));
  const add = (list: InvestTx[], sign: (t: InvestTx) => number = () => 1) =>
    cents(list.reduce((s, t) => s + sign(t) * Number(t.amount), 0));
  const bought = add(inYear.filter((t) => t.tx_type === "asset_buy"));
  const sold = add(inYear.filter((t) => t.tx_type === "asset_sell"));
  // Other transfers only move money between your own accounts, or pay a card.
  const sentToInvest = add(
    inYear.filter((t) => t.tx_type === "transfer" && !t.target_workspace_id && /^investments?$/i.test(t.category?.trim() ?? "")),
    (t) => (t.direction === "debit" ? 1 : -1)
  );
  return {
    months,
    fullMonths: settled.length,
    missing,
    earned,
    movedIn,
    spent,
    loanPaid,
    movedOut,
    bought,
    sold,
    sentToInvest,
    left: cents(earned + movedIn + sold - spent - loanPaid - movedOut - bought - sentToInvest),
    unsortedIn: sum((r) => r.unsorted_in),
    categories,
    dearest: whole.length > 1 ? pick(whole[whole.length - 1]) : null,
    cheapest: whole.length > 1 ? pick(whole[0]) : null,
  };
}
