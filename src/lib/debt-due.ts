// Where a debt's saved bill stands. A card with nothing owed was settled, even
// though the old bill is still saved with it. No imports, so tests can load it.
export function dueState(
  debt: { debt_type: string; balance: number; next_due_date: string | null },
  today: string
): "none" | "paid" | "late" | "due" {
  if (!debt.next_due_date) return "none";
  if (debt.debt_type === "credit_card" && Number(debt.balance) <= 0) return "paid";
  return debt.next_due_date.slice(0, 10) < today ? "late" : "due";
}
