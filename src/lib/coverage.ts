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
  // A gap, but many rows of that month have no account, so they may be this statement.
  maybeSaved: boolean;
};
export type CoverageRow = { key: string; name: string; type: string | null; cells: CoverageCell[]; last: string | null };
export type CoverageSummary = {
  months: string[]; // oldest first, ending with the current month
  accounts: CoverageRow[];
  noAccount: CoverageRow[]; // one per workspace that has such rows
  empty: number;
  billOnly: number;
  noAccountCount: number; // within the months shown
  maybeSaved: { empty: number; billOnly: number }; // the part of `empty` and `billOnly` to check first
};

export const MONTHS_SHOWN = 12;
// Fewer rows than this in a month are strays, not a statement saved without its account.
export const MAYBE_SAVED_FROM = 10;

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

  const rowFor = (key: string, name: string, type: string | null, workspaceId: string): CoverageRow => {
    const byMonth = tallies.get(key);
    const seen = byMonth ? [...byMonth.keys()].sort() : [];
    const first = seen[0];
    const last = seen[seen.length - 1];
    const loose = (month: string) => (tallies.get(`none:${workspaceId}`)?.get(month)?.count ?? 0) >= MAYBE_SAVED_FROM;
    const cells = months.map((month): CoverageCell => {
      const c = byMonth?.get(month);
      if (c) {
        const billOnly = type === "credit_card" && c.bills > 0 && c.purchases === 0;
        return { month, count: c.count, state: billOnly ? "bill-only" : "ok", maybeSaved: billOnly && loose(month) };
      }
      // Rows with no account aren't a statement, so a quiet month isn't a gap.
      const between = type !== null && first !== undefined && month > first && month < last;
      return { month, count: 0, state: between ? "empty" : "outside", maybeSaved: between && loose(month) };
    });
    return { key, name, type, cells, last: last ?? null };
  };

  const rows = accounts.map((a) => rowFor(a.id, a.name, a.type, a.workspace_id)).sort((a, b) => a.name.localeCompare(b.name));
  const noAccount = workspaces
    .map((w) => rowFor(`none:${w.id}`, `No account (${w.name})`, null, w.id))
    .filter((r) => r.last !== null);
  const countOf = (state: CoverageCell["state"], maybeOnly = false) =>
    rows.reduce((s, r) => s + r.cells.filter((c) => c.state === state && (c.maybeSaved || !maybeOnly)).length, 0);
  return {
    months,
    accounts: rows,
    noAccount,
    empty: countOf("empty"),
    billOnly: countOf("bill-only"),
    noAccountCount: noAccount.reduce((s, r) => s + r.cells.reduce((n, c) => n + c.count, 0), 0),
    maybeSaved: { empty: countOf("empty", true), billOnly: countOf("bill-only", true) },
  };
}
