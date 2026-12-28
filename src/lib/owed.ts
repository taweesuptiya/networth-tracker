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

// What you owe people with no date to pay it back, including what is left after
// a dated part. No forecast can place it, so the cash pages name it instead.
export const undatedDebt = (
  debts: { debt_type: string; balance: number; next_due_date: string | null; next_due_amount?: number | null }[]
): number =>
  debts
    .filter((d) => ["personal_loan", "other"].includes(d.debt_type))
    .reduce((s, d) => s + Math.max(0, Number(d.balance) - (d.next_due_date ? Number(d.next_due_amount ?? 0) : 0)), 0);

export type Due = { next_due_date: string | null; next_due_amount: number | null };
const NO_DUE: Due = { next_due_date: null, next_due_amount: null };

// The repayment you plan, or why it can't be saved.
export function planRepayment(balance: number, date: string, amount: number, today: string): { due: Due } | { problem: string } {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date) return { problem: "Choose a date." };
  if (date < today) return { problem: "Choose today or a later date." };
  if (!Number.isFinite(amount) || amount <= 0) return { problem: "Enter an amount above zero." };
  if (amount > balance + 0.005) return { problem: "That is more than what is left to pay." };
  return { due: { next_due_date: date, next_due_amount: Math.min(balance, Math.round(amount * 100) / 100) } };
}

// A payment comes off the dated part first. Once that is covered, the date goes.
// Returns only these two fields, so spreading it never puts an old balance back.
export function dueAfter(due: Due, paid: number): Due {
  const left = Math.round((Number(due.next_due_amount ?? 0) - paid) * 100) / 100;
  return due.next_due_date && left > 0 ? { next_due_date: due.next_due_date, next_due_amount: left } : NO_DUE;
}
