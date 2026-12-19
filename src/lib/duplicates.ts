// Duplicate check used by the Upload page and Quick add (via
// actions/transactions.ts checkForDuplicates). A new row counts as a duplicate
// when a stored row has the same date, amount (to 2 decimals) and direction.
// Each stored row can only cover one new row, so two real purchases of the
// same amount on the same day aren't both flagged because of one stored row.

export type DupRow = { occurred_at: string; amount: number; direction: string };

export function dupKey(t: DupRow): string {
  return `${String(t.occurred_at).slice(0, 10)}|${Math.round(Number(t.amount) * 100) / 100}|${t.direction}`;
}

export function flagDuplicates(candidates: DupRow[], existing: DupRow[]): boolean[] {
  const remaining = new Map<string, number>();
  for (const e of existing) {
    const k = dupKey(e);
    remaining.set(k, (remaining.get(k) ?? 0) + 1);
  }
  return candidates.map((c) => {
    const k = dupKey(c);
    const n = remaining.get(k) ?? 0;
    if (n <= 0) return false;
    remaining.set(k, n - 1);
    return true;
  });
}
