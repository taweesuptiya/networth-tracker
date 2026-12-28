// Money lent and borrowed between people. Pure functions with no imports, so
// tests can load this file directly.

export type OwedTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  linked_tx_id: string | null;
  target_workspace_id: string | null;
};
export type OwedAsset = {
  id: string;
  workspace_id: string;
  name: string;
  type: string;
  units: number | null;
  price_per_unit: number | null;
  manual_value: number | null;
  currency: string;
};

export const LARGE_FROM_PERSON = 50_000;
export const LOAN_CATEGORY = "Loan";
const LOAN = /\b(loan|borrow(?:ed)?|lent)\b/i;
const OWED = /\b(debt|loan|owes?|owed|lent|iou)\b/i;

// Money in that may be a loan: called one, or large, from a person and with no
// category. Rows already moved out of income ("transfer") are settled.
export function maybeLoans(transactions: OwedTx[], isPerson: (d: string | null) => boolean): OwedTx[] {
  return transactions
    .filter(
      (t) =>
        t.direction === "credit" &&
        t.tx_type !== "transfer" &&
        !t.linked_tx_id &&
        !t.target_workspace_id &&
        (LOAN.test(t.category ?? "") ||
          (!t.category?.trim() && Number(t.amount) >= LARGE_FROM_PERSON && isPerson(t.description)))
    )
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
}

// Money someone owes you is saved as an asset with a name such as "Sam's debt".
export const isOwedToYou = (a: { type: string; name: string }) => a.type === "Other" && OWED.test(a.name);

// What is left after a payment, or why it can't be recorded.
export function leftAfter(balance: number, paid: number): { left: number } | { problem: string } {
  if (!Number.isFinite(paid) || paid <= 0) return { problem: "Enter an amount above zero." };
  if (paid > balance + 0.005) return { problem: "That is more than what is left to pay." };
  return { left: Math.max(0, Math.round((balance - paid) * 100) / 100) };
}

// The columns that make an asset worth `value`, kept the way it was entered.
export function withValue(a: Pick<OwedAsset, "units" | "price_per_unit" | "manual_value">, value: number) {
  const units = Number(a.units ?? 0);
  return a.manual_value != null || units <= 0
    ? { manual_value: value, price_per_unit: a.price_per_unit }
    : { manual_value: null, price_per_unit: value / units };
}

// What you owe people with no date to pay it back. No forecast can place it, so
// the cash pages name it instead.
export const undatedDebt = (debts: { debt_type: string; balance: number; next_due_date: string | null }[]): number =>
  debts
    .filter((d) => ["personal_loan", "other"].includes(d.debt_type) && !d.next_due_date)
    .reduce((s, d) => s + Number(d.balance), 0);
