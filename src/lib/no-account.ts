// Rows saved without an account, and which account each most likely belongs
// to. Pure functions with no imports, so tests can load this file directly.

export type HomeAccount = { id: string; name: string; type: string; workspace_id: string };
export type PlacedTx = {
  id: string;
  workspace_id: string;
  account_id: string | null;
  occurred_at: string;
  description: string | null;
  amount: number;
  tx_type: string;
};
export type Batch = {
  key: string;
  workspaceId: string;
  month: string | null; // set when there is no clue, so rows are shown month by month
  accountId: string | null; // the likely account
  reason: "same-name" | "named" | "bank-move" | null;
  rows: PlacedTx[]; // oldest first
  total: number;
};

// The same payee, whatever reference number the bank added.
const payee = (d: string | null) => (d ?? "").toLowerCase().replace(/[\d*]+/g, "").replace(/\s+/g, " ").trim();

export function batchRows(transactions: PlacedTx[], accounts: HomeAccount[]): Batch[] {
  const uses = new Map<string, number>();
  const seen = new Map<string, Set<string>>();
  for (const t of transactions) {
    if (!t.account_id) continue;
    uses.set(t.account_id, (uses.get(t.account_id) ?? 0) + 1);
    const key = `${t.workspace_id}|${payee(t.description)}`;
    seen.set(key, (seen.get(key) ?? new Set()).add(t.account_id));
  }
  // The savings account a workspace really uses.
  const bank = new Map<string, string>();
  for (const a of accounts) {
    if (a.type === "credit_card" || !uses.get(a.id)) continue;
    const now = bank.get(a.workspace_id);
    if (!now || uses.get(a.id)! > uses.get(now)!) bank.set(a.workspace_id, a.id);
  }
  // First words that name one account only, such as a card brand.
  const words = new Map<string, string | null>();
  for (const a of accounts) {
    const word = a.name.toLowerCase().split(/\s+/)[0];
    if (word.length >= 3) words.set(word, words.has(word) ? null : a.id);
  }

  const guess = (t: PlacedTx): Pick<Batch, "accountId" | "reason"> => {
    const name = payee(t.description);
    const before = name.length >= 4 ? seen.get(`${t.workspace_id}|${name}`) : undefined;
    if (before?.size === 1) return { accountId: [...before][0], reason: "same-name" };
    // "To" and "From" are how banks write moves; a card bill is paid from one too.
    if (/^(to|from) /.test(name) || t.tx_type === "cc_payment") {
      const id = bank.get(t.workspace_id);
      return id ? { accountId: id, reason: "bank-move" } : { accountId: null, reason: null };
    }
    const named = [...new Set(name.split(/[^\p{L}\p{N}]+/u).map((w) => words.get(w)).filter((id) => !!id))];
    return named.length === 1 ? { accountId: named[0]!, reason: "named" } : { accountId: null, reason: null };
  };

  const batches = new Map<string, Batch>();
  for (const t of transactions) {
    if (t.account_id) continue;
    const g = guess(t);
    const month = g.accountId ? null : t.occurred_at.slice(0, 7);
    const key = [t.workspace_id, g.accountId ?? "", g.reason ?? "", month ?? ""].join("|");
    const b = batches.get(key) ?? { key, workspaceId: t.workspace_id, month, ...g, rows: [], total: 0 };
    b.rows.push(t);
    b.total += Number(t.amount);
    batches.set(key, b);
  }
  for (const b of batches.values())
    b.rows.sort((x, y) => x.occurred_at.localeCompare(y.occurred_at) || x.id.localeCompare(y.id));
  return [...batches.values()].sort(
    (a, b) =>
      Number(!a.accountId) - Number(!b.accountId) ||
      (b.month ?? "").localeCompare(a.month ?? "") ||
      b.rows.length - a.rows.length ||
      a.key.localeCompare(b.key)
  );
}
