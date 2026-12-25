// Transactions with no category that still count in the totals, with a clue to
// what each one is. Clues come only from the household's own records. Pure
// functions with no imports, so tests can load this file directly.

export type UnsortedTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
};

export type Clue =
  // The card's own statement shows this bill being paid.
  | { kind: "card-bill"; paidOn: string }
  // Worded like bills paid before, but no card statement confirms it.
  | { kind: "maybe-card-bill" }
  // Same wording and amount as rows that do have a category.
  | { kind: "same-as-before"; category: string; times: number }
  | null;

export type UnsortedRow = { tx: UnsortedTx; clue: Clue };
export type UnsortedSummary = {
  rows: UnsortedRow[]; // largest first
  spending: number; // no category, counted as spending
  moneyIn: number; // no category, counted as income or a payback
  cardBills: { count: number; total: number }; // confirmed
  maybeCardBills: { count: number; total: number };
};

const COUNTED = new Set(["expense", "auto", "income", "reimbursement"]);
export const CARD_BILL_WITHIN_DAYS = 5;
// The bank can also use a bill's wording for small transfers to people.
export const CARD_BILL_FROM = 10_000;

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);
const wording = (t: UnsortedTx) => (t.description ?? "").trim().toLowerCase();
const nearly = (a: number, b: number) => Math.abs(Number(a) - Number(b)) <= 1;
const spends = (t: UnsortedTx) => t.tx_type === "expense" || (t.tx_type === "auto" && t.direction === "debit");

export function summarizeUnsorted(transactions: UnsortedTx[]): UnsortedSummary {
  const open = transactions.filter((t) => !t.category?.trim() && COUNTED.has(t.tx_type));
  const sorted = transactions.filter((t) => t.category?.trim());
  const billsPaid = transactions.filter((t) => t.tx_type === "cc_payment");
  const cardSide = transactions.filter((t) => t.tx_type === "cc_payment_received");
  const usedCardSide = new Set<string>();

  const clueFor = (t: UnsortedTx): Clue => {
    if (spends(t)) {
      const paid = cardSide.find(
        (c) =>
          !usedCardSide.has(c.id) &&
          nearly(c.amount, t.amount) &&
          Math.abs(dayNumber(c.occurred_at) - dayNumber(t.occurred_at)) <= CARD_BILL_WITHIN_DAYS
      );
      if (paid) {
        usedCardSide.add(paid.id);
        return { kind: "card-bill", paidOn: paid.occurred_at };
      }
    }
    const text = wording(t);
    if (!text) return null;
    // Older rows carry the same wording with an account number after it.
    const before = sorted.filter(
      (s) => s.tx_type === t.tx_type && s.direction === t.direction && nearly(s.amount, t.amount) && wording(s).startsWith(text)
    );
    const categories = new Set(before.map((s) => s.category!.trim()));
    if (categories.size === 1) return { kind: "same-as-before", category: [...categories][0], times: before.length };
    if (spends(t) && Number(t.amount) >= CARD_BILL_FROM && billsPaid.some((b) => wording(b).startsWith(text)))
      return { kind: "maybe-card-bill" };
    return null;
  };

  const rows = [...open]
    .sort((a, b) => Number(b.amount) - Number(a.amount) || b.occurred_at.localeCompare(a.occurred_at) || a.id.localeCompare(b.id))
    .map((tx) => ({ tx, clue: clueFor(tx) }));
  const total = (list: UnsortedRow[]) => list.reduce((s, r) => s + Number(r.tx.amount), 0);
  const of = (kind: "card-bill" | "maybe-card-bill") => {
    const list = rows.filter((r) => r.clue?.kind === kind);
    return { count: list.length, total: total(list) };
  };
  return {
    rows,
    spending: total(rows.filter((r) => spends(r.tx))),
    moneyIn: total(rows.filter((r) => r.tx.tx_type === "income" || r.tx.tx_type === "reimbursement")),
    cardBills: of("card-bill"),
    maybeCardBills: of("maybe-card-bill"),
  };
}
