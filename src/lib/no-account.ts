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
  direction?: string;
  created_at?: string; // rows from one upload share it exactly
};
export type Batch = {
  key: string;
  workspaceId: string;
  month: string | null; // set when there is no clue at all, so rows are shown month by month
  upload: string | null; // set when the only clue is that the rows were saved together
  accountId: string | null; // the likely account
  reason: "same-name" | "named" | "bank-move" | "same-upload" | "bill-total" | null;
  bill: { amount: number; paidOn: string; rows: number } | null; // the card bill that some of the upload adds up to
  rows: PlacedTx[]; // oldest first
  total: number;
};

const UPLOAD_FROM = 5; // fewer rows saved at once say little
const HINTED = 0.3; // share of an upload's rows that must point to an account
const AGREE = 0.9; // and how many of those must point to the same one

const BILL_DAYS = 45; // a bill covers a month of purchases, and is paid within weeks

// The card whose bill one stretch of days in an upload adds up to, to the last
// satang. Two different cards settle nothing.
type BillMatch = { accountId: string; amount: number; paidOn: string; rows: number };
function billFor(rows: PlacedTx[], bills: PlacedTx[]): BillMatch | null {
  const satang = (t: PlacedTx) => Math.round(Number(t.amount) * 100) * (t.direction === "credit" ? -1 : 1);
  const time = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000;
  const days = new Map<string, { sum: number; count: number }>();
  for (const t of rows) {
    if (t.tx_type === "cc_payment_received") continue;
    const d = days.get(t.occurred_at) ?? { sum: 0, count: 0 };
    days.set(t.occurred_at, { sum: d.sum + satang(t), count: d.count + 1 });
  }
  const list = [...days].sort(([a], [b]) => a.localeCompare(b));
  const found: BillMatch[] = [];
  list.forEach(([from], i) => {
    let sum = 0;
    let count = 0;
    for (const [to, d] of list.slice(i)) {
      sum += d.sum;
      count += d.count;
      if (count < UPLOAD_FROM) continue;
      for (const b of bills)
        if (Math.round(Number(b.amount) * 100) === sum && b.occurred_at >= to && time(b.occurred_at) - time(from) <= BILL_DAYS)
          found.push({ accountId: b.account_id!, amount: Number(b.amount), paidOn: b.occurred_at, rows: count });
    }
  });
  return new Set(found.map((f) => f.accountId)).size === 1 ? found[0] : null;
}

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

  // One upload is usually one statement, so what most of its rows show holds for the rest.
  const uploadOf = (t: PlacedTx) => `${t.workspace_id}|${t.created_at}`;
  const guesses = new Map<string, ReturnType<typeof guess>>();
  const uploads = new Map<string, { rows: number; hints: Map<string, number>; all: PlacedTx[] }>();
  for (const t of transactions) {
    if (!t.account_id) guesses.set(t.id, guess(t));
    if (!t.created_at) continue;
    const u = uploads.get(uploadOf(t)) ?? { rows: 0, hints: new Map<string, number>(), all: [] };
    uploads.set(uploadOf(t), u);
    u.rows += 1;
    u.all.push(t);
    const id = t.account_id ?? guesses.get(t.id)!.accountId;
    if (id) u.hints.set(id, (u.hints.get(id) ?? 0) + 1);
  }
  const bills = transactions.filter((t) => t.account_id && t.tx_type === "cc_payment_received");
  const matched = new Map<string, BillMatch | null>();
  const fromUpload = (t: PlacedTx): Pick<Batch, "accountId" | "reason" | "upload" | "bill"> => {
    const none = { accountId: null, reason: null, upload: null, bill: null };
    const u = t.created_at ? uploads.get(uploadOf(t)) : undefined;
    if (!u || u.rows < UPLOAD_FROM) return none;
    const hinted = [...u.hints.values()].reduce((s, c) => s + c, 0);
    const [top] = [...u.hints].sort((a, b) => b[1] - a[1]);
    if (top && hinted >= u.rows * HINTED && top[1] >= hinted * AGREE) return { accountId: top[0], reason: "same-upload", upload: null, bill: null };
    if (!matched.has(uploadOf(t))) matched.set(uploadOf(t), billFor(u.all, bills));
    const bill = matched.get(uploadOf(t));
    if (bill) return { accountId: bill.accountId, reason: "bill-total", upload: null, bill };
    return { ...none, upload: t.created_at! };
  };

  const batches = new Map<string, Batch>();
  for (const t of transactions) {
    if (t.account_id) continue;
    const own = guesses.get(t.id)!;
    const all = fromUpload(t);
    // Two cards can share a shop, so a name alone doesn't split an upload.
    const together = own.reason === "same-name" && (all.upload || all.bill);
    const g = own.accountId && !together ? { ...own, upload: null, bill: null } : all;
    const month = g.accountId || g.upload ? null : t.occurred_at.slice(0, 7);
    const key = [t.workspace_id, g.accountId ?? "", g.reason ?? "", g.upload ?? "", g.bill?.paidOn ?? "", month ?? ""].join("|");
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
      Number(!a.upload) - Number(!b.upload) ||
      (b.month ?? "").localeCompare(a.month ?? "") ||
      b.rows.length - a.rows.length ||
      a.key.localeCompare(b.key)
  );
}

// How many more rows get a likely account once the suggested ones are placed.
export function unlockedBy(batches: Batch[], transactions: PlacedTx[], accounts: HomeAccount[]): number {
  const placed = new Map(batches.flatMap((b) => (b.accountId ? b.rows.map((r) => [r.id, b.accountId] as const) : [])));
  if (placed.size === 0) return 0;
  const after = batchRows(transactions.map((t) => ({ ...t, account_id: t.account_id ?? placed.get(t.id) ?? null })), accounts);
  return after.reduce((s, b) => s + (b.accountId ? b.rows.length : 0), 0);
}
