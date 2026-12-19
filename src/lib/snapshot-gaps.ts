// Monthly asset snapshots can miss some holdings (e.g. Nov 2026 only has two),
// which makes a month's total look like a crash. No imports, so it has tests.

export type SnapshotRow = {
  month: string;
  asset_id: string;
  value: number;
  currency: string;
};

/**
 * Where a holding has snapshots before and after a month but not in it, reuse
 * its previous value. Months before its first or after its last snapshot are
 * left alone. filledMonths lists the YYYY-MM months that needed this.
 */
export function fillSnapshotGaps(rows: SnapshotRow[]): {
  rows: SnapshotRow[];
  filledMonths: string[];
} {
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const byAsset = new Map<string, Map<string, SnapshotRow>>();
  for (const r of rows) {
    if (!byAsset.has(r.asset_id)) byAsset.set(r.asset_id, new Map());
    byAsset.get(r.asset_id)!.set(r.month, r);
  }
  const out = [...rows];
  const filled = new Set<string>();
  for (const own of byAsset.values()) {
    const last = [...own.keys()].sort().pop()!;
    let prev: SnapshotRow | null = null;
    for (const month of months) {
      if (month > last) break;
      const row = own.get(month);
      if (row) prev = row;
      else if (prev) {
        out.push({ ...prev, month });
        filled.add(month.slice(0, 7));
      }
    }
  }
  return { rows: out, filledMonths: [...filled].sort() };
}
