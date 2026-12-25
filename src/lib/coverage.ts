// Which months each account has records for, so missing statements stand out.
// Pure functions with no imports, so tests can load this file directly.

export type CoverageAccount = { id: string; name: string; type: string; workspace_id: string };
export type CoverageTx = { account_id: string | null; workspace_id: string; occurred_at: string; tx_type: string };

export type CoverageCell = {
  month: string; // YYYY-MM
  count: number;
  // empty: nothing saved, though the account has records before and after.
  // bill-only: a card's bill was paid, but no purchase is saved.
  // outside: before the first record or after the last one.
  state: "ok" | "empty" | "bill-only" | "outside";
};
export type CoverageRow = { key: string; name: string; type: string | null; cells: CoverageCell[]; last: string | null };
export type CoverageSummary = {
  months: string[]; // oldest first, ending with the current month
  accounts: CoverageRow[];
  noAccount: CoverageRow[]; // one per workspace that has such rows
  empty: number;
  billOnly: number;
  noAccountCount: number; // within the months shown
};

export const MONTHS_SHOWN = 12;

export function lastMonths(today: string, count = MONTHS_SHOWN): string[] {
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7)
  );
}

export function summarizeCoverage(input: {
  accounts: CoverageAccount[];
  workspaces: { id: string; name: string }[];
  transactions: CoverageTx[];
  today: string; // YYYY-MM-DD
}): CoverageSummary {
  const { accounts, workspaces, transactions, today } = input;
  const months = lastMonths(today);
  type Tally = { count: number; purchases: number; bills: number };
  const tallies = new Map<string, Map<string, Tally>>();
  for (const t of transactions) {
    const key = t.account_id ?? `none:${t.workspace_id}`;
    const month = t.occurred_at.slice(0, 7);
    const byMonth = tallies.get(key) ?? new Map<string, Tally>();
    tallies.set(key, byMonth);
    const c = byMonth.get(month) ?? { count: 0, purchases: 0, bills: 0 };
    byMonth.set(month, c);
    c.count += 1;
    if (t.tx_type === "expense" || t.tx_type === "auto") c.purchases += 1;
    if (t.tx_type === "cc_payment_received") c.bills += 1;
  }

  const rowFor = (key: string, name: string, type: string | null): CoverageRow => {
    const byMonth = tallies.get(key);
    const seen = byMonth ? [...byMonth.keys()].sort() : [];
    const first = seen[0];
    const last = seen[seen.length - 1];
    const cells = months.map((month): CoverageCell => {
      const c = byMonth?.get(month);
      if (c) {
        const billOnly = type === "credit_card" && c.bills > 0 && c.purchases === 0;
        return { month, count: c.count, state: billOnly ? "bill-only" : "ok" };
      }
      // Rows with no account aren't a statement, so a quiet month isn't a gap.
      const between = type !== null && first !== undefined && month > first && month < last;
      return { month, count: 0, state: between ? "empty" : "outside" };
    });
    return { key, name, type, cells, last: last ?? null };
  };

  const rows = accounts.map((a) => rowFor(a.id, a.name, a.type)).sort((a, b) => a.name.localeCompare(b.name));
  const noAccount = workspaces
    .map((w) => rowFor(`none:${w.id}`, `No account (${w.name})`, null))
    .filter((r) => r.last !== null);
  const countOf = (state: CoverageCell["state"]) =>
    rows.reduce((s, r) => s + r.cells.filter((c) => c.state === state).length, 0);
  return {
    months,
    accounts: rows,
    noAccount,
    empty: countOf("empty"),
    billOnly: countOf("bill-only"),
    noAccountCount: noAccount.reduce((s, r) => s + r.cells.reduce((n, c) => n + c.count, 0), 0),
  };
}
