// Charges saved in two workspaces: the same card statement imported into both
// counts every charge twice in household totals. Pure functions with no
// imports, so tests can load this file directly.

export type SavedTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  category: string | null;
  linked_tx_id: string | null;
  tx_type?: string;
};

// One import may use the purchase day and the other the posting day, which
// skips weekends.
export const MATCH_WITHIN_DAYS = 3;

// What a copy is filed under once it no longer counts.
export const ASIDE_CATEGORY = "Saved twice";

export type SavedTwice = { amount: number; first: SavedTx; second: SavedTx };
export type SavedTwiceSummary = {
  pairs: SavedTwice[]; // newest first; `first` is the earlier-dated row
  total: number; // counted once too often
  months: { month: string; count: number; total: number }[]; // by the later row's month, newest first
};

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);

// The start of the shop's name, letters only: statements add branch numbers,
// punctuation and cities after it.
export function shopKey(description: string | null): string {
  return (description ?? "").toLowerCase().replace(/[^\p{L}\p{M}]+/gu, "").slice(0, 5);
}

const isAside = (t: SavedTx) => t.tx_type === "transfer" && t.category === ASIDE_CATEGORY;

// Two rows that can be one purchase saved in two workspaces.
export function isSameCharge(a: SavedTx, b: SavedTx): boolean {
  const shop = shopKey(a.description);
  return (
    !!shop &&
    shop === shopKey(b.description) &&
    a.workspace_id !== b.workspace_id &&
    !a.linked_tx_id &&
    !b.linked_tx_id &&
    Number(a.amount).toFixed(2) === Number(b.amount).toFixed(2) &&
    Math.abs(dayNumber(a.occurred_at) - dayNumber(b.occurred_at)) <= MATCH_WITHIN_DAYS
  );
}

export function findSavedTwice(transactions: SavedTx[]): SavedTwiceSummary {
  const groups = new Map<string, SavedTx[]>();
  for (const t of transactions) {
    const shop = shopKey(t.description);
    // Linked rows are two sides of one move, already handled.
    if (!shop || t.linked_tx_id) continue;
    const key = `${Number(t.amount).toFixed(2)}|${shop}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  const pairs: SavedTwice[] = [];
  for (const rows of groups.values()) {
    // Oldest first, each row takes the oldest unused partner in reach. For
    // fixed reach this pairs as many rows as possible.
    const sorted = [...rows].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id));
    const used = new Set<string>();
    for (const [i, a] of sorted.entries()) {
      if (used.has(a.id)) continue;
      const b = sorted
        .slice(i + 1)
        .find(
          (x) =>
            !used.has(x.id) &&
            x.workspace_id !== a.workspace_id &&
            dayNumber(x.occurred_at) - dayNumber(a.occurred_at) <= MATCH_WITHIN_DAYS
        );
      if (!b) continue;
      used.add(a.id).add(b.id);
      // Copies set aside still take their partner, so a later purchase of the
      // same amount isn't matched to the charge that was kept.
      if (isAside(a) || isAside(b)) continue;
      pairs.push({ amount: Number(a.amount), first: a, second: b });
    }
  }
  pairs.sort((a, b) => b.second.occurred_at.localeCompare(a.second.occurred_at) || b.amount - a.amount);

  const byMonth = new Map<string, { month: string; count: number; total: number }>();
  for (const p of pairs) {
    const month = p.second.occurred_at.slice(0, 7);
    const row = byMonth.get(month) ?? { month, count: 0, total: 0 };
    row.count += 1;
    row.total += p.amount;
    byMonth.set(month, row);
  }
  return {
    pairs,
    total: pairs.reduce((s, p) => s + p.amount, 0),
    months: Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month)),
  };
}
