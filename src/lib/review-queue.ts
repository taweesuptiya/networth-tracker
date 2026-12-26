// Turns rows flagged for review into questions, with rows that need the same
// answer asked about once. Pure functions with no imports, so tests can load
// this file directly.

export type FlaggedTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  needs_review: boolean | null;
  review_reason: string | null;
  linked_tx_id: string | null;
};

// What another part of the app already makes of a row with no category.
export type Hint = { do: "file"; txType: string; category: string } | { do: "wait" } | null;

export type Answer = { txType: string; category: string };
export type Question = {
  key: string;
  rows: FlaggedTx[]; // oldest first
  total: number;
  ask: string;
  // sameAmount: how many earlier payments of this amount back the suggestion.
  suggestion: (Answer & { sameAmount: number }) | null;
  wait: boolean; // changing it now would make the totals wrong
  canKeep: boolean; // it already has a category, so it may be right as it is
  linked: boolean; // one side of a move between workspaces: only its flag can go
};

const SAME_AMOUNT_FROM = 2;
const cents = (n: number) => Math.round(Number(n) * 100);
const has = (c: string | null) => !!c?.trim();

export function buildQuestions(transactions: FlaggedTx[], hintFor: (id: string) => Hint = () => null): Question[] {
  const groups = new Map<string, FlaggedTx[]>();
  for (const t of transactions) {
    if (!t.needs_review) continue;
    const key = [
      t.workspace_id,
      t.direction,
      t.tx_type,
      t.category?.trim() ?? "",
      t.linked_tx_id ? "linked" : "",
      cents(t.amount),
      t.review_reason?.trim() ?? "",
    ].join("|");
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  return [...groups]
    .map(([key, group]): Question => {
      const rows = [...group].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id));
      const first = rows[0];
      const linked = !!first.linked_tx_id;
      const hints = rows.map((r) => hintFor(r.id));
      const wait = !linked && hints.some((h) => h?.do === "wait");
      let suggestion: Question["suggestion"] = null;
      if (!linked && !wait && !has(first.category)) {
        // The same amount, filed one way every time before, is a strong sign.
        const before = transactions.filter(
          (t) =>
            !t.needs_review &&
            !t.linked_tx_id &&
            has(t.category) &&
            t.workspace_id === first.workspace_id &&
            t.direction === first.direction &&
            t.tx_type === first.tx_type &&
            cents(t.amount) === cents(first.amount)
        );
        const names = new Set(before.map((t) => t.category!.trim()));
        const hint = hints[0];
        if (before.length >= SAME_AMOUNT_FROM && names.size === 1)
          suggestion = { txType: first.tx_type, category: [...names][0], sameAmount: before.length };
        else if (
          hint?.do === "file" &&
          hints.every((h) => h?.do === "file" && h.txType === hint.txType && h.category === hint.category)
        )
          suggestion = { txType: hint.txType, category: hint.category, sameAmount: 0 };
      }
      return {
        key,
        rows,
        total: rows.reduce((s, r) => s + Number(r.amount), 0),
        ask: first.review_reason?.trim() || "What was this?",
        suggestion,
        wait,
        canKeep: has(first.category),
        linked,
      };
    })
    .sort((a, b) => Number(a.wait) - Number(b.wait) || b.total - a.total || a.key.localeCompare(b.key));
}
