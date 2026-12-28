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
  account_id?: string | null;
};

export type Clue =
  // The card's own statement shows this bill being paid. saved: how much of
  // that card's spending from the weeks before is on record.
  | { kind: "card-bill"; paidOn: string; accountId: string | null; saved: number }
  // Worded like bills paid before, but no card statement confirms it. ruledOut:
  // cards whose statements show other payments before and after, but not this
  // one. left: cards it could still be.
  | { kind: "maybe-card-bill"; ruledOut: string[]; left: string[] }
  // Same wording and amount as rows that do have a category.
  | { kind: "same-as-before"; category: string; times: number }
  // Money in that matches something paid for a few days either side.
  | { kind: "payback"; paidFor: string; paidOn: string; category: string }
  // Most rows with the same bank code went to this category.
  | { kind: "same-code"; category: string; times: number; of: number }
  | null;

export type UnsortedRow = { tx: UnsortedTx; clue: Clue; advice: Advice };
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
// A bill paid today covers purchases from about the last two months.
const CARD_PURCHASE_DAYS = 60;
// Bills come monthly, so payments this close on both sides leave no gap to hide in.
const BILL_GAP_DAYS = 35;
// Below this share, the bill is the better record of what was spent.
export const PURCHASES_SAVED = 0.8;
export const PAYBACK_WITHIN_DAYS = 3;
const CODE_MIN_ROWS = 5;
const CODE_MIN_SHARE = 0.7;
export const CARD_BILL_CATEGORY = "Credit Card Payment";

// The types a row can be filed as, by the way the money went.
export const SORT_TYPES: Record<string, { value: string; label: string }[]> = {
  debit: [
    { value: "expense", label: "Spending" },
    { value: "cc_payment", label: "Card bill" },
    { value: "transfer", label: "Moved to my own account" },
    { value: "asset_buy", label: "Investment bought" },
  ],
  credit: [
    { value: "income", label: "Income" },
    { value: "reimbursement", label: "Paid back to me" },
    { value: "transfer_in", label: "Moved from my own account" },
    { value: "asset_sell", label: "Investment sold" },
  ],
};

// Why a filing can't be saved, or null when it can.
export function filingError(direction: string, txType: string, category: string): string | null {
  if (!(SORT_TYPES[direction] ?? []).some((t) => t.value === txType)) return "Choose what kind of payment this is.";
  const name = category.trim();
  if (!name) return "Choose a category.";
  if (name.length > 60) return "Use a shorter category name.";
  return null;
}

// What to do with a row. "wait": changing it now would make the totals wrong.
export type Advice =
  | { do: "file"; txType: string; category: string; sure: boolean }
  | { do: "wait" }
  | null;

export function adviseOn(tx: UnsortedTx, clue: Clue): Advice {
  if (!clue) return null;
  const asIs = tx.tx_type === "auto" ? (tx.direction === "debit" ? "expense" : "income") : tx.tx_type;
  switch (clue.kind) {
    case "card-bill":
      return clue.saved >= Number(tx.amount) * PURCHASES_SAVED
        ? { do: "file", txType: "cc_payment", category: CARD_BILL_CATEGORY, sure: true }
        : { do: "wait" };
    case "maybe-card-bill":
      // Once most cards are ruled out, no upload is likely to settle it.
      return clue.ruledOut.length > clue.left.length ? null : { do: "wait" };
    case "same-as-before":
      return { do: "file", txType: asIs, category: clue.category, sure: clue.times >= 2 };
    case "payback":
      return { do: "file", txType: "reimbursement", category: clue.category, sure: false };
    case "same-code":
      return { do: "file", txType: asIs, category: clue.category, sure: false };
  }
}

// Why a bill-like payment is worth looking up now, or null when a statement may
// still settle it.
export function lookUpReason({ clue, advice }: Pick<UnsortedRow, "clue" | "advice">, name: (accountId: string) => string): string | null {
  if (clue?.kind !== "maybe-card-bill" || advice) return null;
  const either = (ids: string[]) => new Intl.ListFormat("en-GB", { type: "disjunction" }).format(ids.map(name).sort());
  return `Look this one up in your bank app. It's worded like a card bill, but it isn't on ${either(clue.ruledOut)}: their statements show other payments around then. It may have gone to ${clue.left.length > 0 ? `${either(clue.left)}, or to ` : ""}a person.`;
}

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);
const wording = (t: UnsortedTx) => (t.description ?? "").trim().toLowerCase();
const nearly = (a: number, b: number) => Math.abs(Number(a) - Number(b)) <= 1;
// "Transfer out (ABC12) ..." -> "ABC12", the bank's own code for the kind of payment.
const bankCode = (t: UnsortedTx) => /\(([A-Z]{4,}\d*)\)/.exec(t.description ?? "")?.[1] ?? null;
const spends = (t: UnsortedTx) => t.tx_type === "expense" || (t.tx_type === "auto" && t.direction === "debit");

// Bills confirmed by the card whose purchases aren't saved. They are the only
// record of that spending, so they count as real, not as counted twice.
export const onlyRecord = (transactions: UnsortedTx[]): Set<string> =>
  new Set(summarizeUnsorted(transactions).rows.filter((r) => r.clue?.kind === "card-bill" && r.advice?.do === "wait").map((r) => r.tx.id));

export function summarizeUnsorted(transactions: UnsortedTx[]): UnsortedSummary {
  const open = transactions.filter((t) => !t.category?.trim() && COUNTED.has(t.tx_type));
  const sorted = transactions.filter((t) => t.category?.trim());
  const billsPaid = transactions.filter((t) => t.tx_type === "cc_payment");
  const cardSide = transactions.filter((t) => t.tx_type === "cc_payment_received");
  const usedCardSide = new Set<string>();
  const paidDays = new Map<string, number[]>();
  for (const c of cardSide)
    if (c.account_id) paidDays.set(c.account_id, [...(paidDays.get(c.account_id) ?? []), dayNumber(c.occurred_at)]);
  const usedPurchases = new Set<string>();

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
        const paidDay = dayNumber(paid.occurred_at);
        const saved = paid.account_id
          ? transactions
              .filter((p) => {
                const age = paidDay - dayNumber(p.occurred_at);
                return p.account_id === paid.account_id && spends(p) && age >= 0 && age <= CARD_PURCHASE_DAYS;
              })
              .reduce((s, p) => s + Number(p.amount), 0)
          : 0;
        return { kind: "card-bill", paidOn: paid.occurred_at, accountId: paid.account_id ?? null, saved };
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
    if (spends(t) && Number(t.amount) >= CARD_BILL_FROM && billsPaid.some((b) => wording(b).startsWith(text))) {
      const day = dayNumber(t.occurred_at);
      const covered = (days: number[]) =>
        days.some((d) => d <= day && day - d <= BILL_GAP_DAYS) && days.some((d) => d > day && d - day <= BILL_GAP_DAYS);
      const cards = [...paidDays];
      return {
        kind: "maybe-card-bill",
        ruledOut: cards.filter(([, days]) => covered(days)).map(([id]) => id),
        left: cards.filter(([, days]) => !covered(days)).map(([id]) => id),
      };
    }
    if (t.direction === "credit") {
      const bought = sorted.find(
        (p) =>
          p.workspace_id === t.workspace_id &&
          p.tx_type === "expense" &&
          !usedPurchases.has(p.id) &&
          nearly(p.amount, t.amount) &&
          Math.abs(dayNumber(p.occurred_at) - dayNumber(t.occurred_at)) <= PAYBACK_WITHIN_DAYS
      );
      if (bought) {
        usedPurchases.add(bought.id);
        return {
          kind: "payback",
          paidFor: bought.description?.trim() || "a payment",
          paidOn: bought.occurred_at,
          category: bought.category!.trim(),
        };
      }
    }
    const code = bankCode(t);
    if (code) {
      const same = sorted.filter(
        (s) => s.workspace_id === t.workspace_id && s.tx_type === t.tx_type && s.direction === t.direction && bankCode(s) === code
      );
      const counts = new Map<string, number>();
      for (const s of same) counts.set(s.category!.trim(), (counts.get(s.category!.trim()) ?? 0) + 1);
      const [top] = [...counts].sort((a, b) => b[1] - a[1]);
      if (same.length >= CODE_MIN_ROWS && top[1] / same.length >= CODE_MIN_SHARE)
        return { kind: "same-code", category: top[0], times: top[1], of: same.length };
    }
    return null;
  };

  const rows = [...open]
    .sort((a, b) => Number(b.amount) - Number(a.amount) || b.occurred_at.localeCompare(a.occurred_at) || a.id.localeCompare(b.id))
    .map((tx) => {
      const clue = clueFor(tx);
      return { tx, clue, advice: adviseOn(tx, clue) };
    });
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
