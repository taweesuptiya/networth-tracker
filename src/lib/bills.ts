// Bills due on cards and loans, and whether a payment has already gone out
// since the balance was saved. Pure functions with no imports, so tests can
// load this file directly.

export type BillDebt = {
  id: string;
  workspace_id: string;
  name: string;
  lender: string | null;
  debt_type: string;
  account_ref: string | null;
  balance: number;
  balance_as_of: string | null;
  next_due_date: string | null;
  next_due_amount: number | null;
};
export type BillPayment = {
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
};
export type LoanPayment = { debt_id: string; paid_on: string; total_paid: number };

export type BillStatus = "paid" | "part" | "late" | "due";
export type Bill = {
  key: string;
  ids: string[];
  names: string[]; // several cards when one payment covers them together
  workspaceId: string;
  isCard: boolean;
  once: boolean; // owed to a person: paid back on that date, not every month
  dueDate: string;
  days: number; // until due; below zero once it has passed
  due: number;
  paid: number; // payments seen since the balance was saved
  paidOn: string | null; // the latest of them
  left: number;
  status: BillStatus;
  // The saved balance is from before the payment, so debts look this much too high.
  overstated: number;
};

const time = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const isCard = (d: BillDebt) => d.debt_type === "credit_card";

// Money sent to a card: filed as a card payment, or as a transfer under a card category.
export function isCardPayment(t: BillPayment): boolean {
  return t.direction === "debit" && (t.tx_type === "cc_payment" || (t.tx_type === "transfer" && /card/i.test(t.category ?? "")));
}

export function listBills(input: {
  debts: BillDebt[];
  payments: BillPayment[];
  loanPayments: LoanPayment[];
  today: string;
}): Bill[] {
  const { debts, payments, loanPayments, today } = input;
  const open = debts.filter((d) => d.next_due_date && Number(d.next_due_amount) > 0);
  const cardRows = payments.filter(isCardPayment);
  const names = (t: BillPayment, d: BillDebt) => !!d.account_ref && (t.description ?? "").includes(d.account_ref);
  const used = new Set<BillPayment>();
  const bills: Bill[] = [];
  const push = (group: BillDebt[], paid: number, paidOn: string | null) => {
    const due = group.reduce((s, d) => s + Number(d.next_due_amount), 0);
    const balance = group.reduce((s, d) => s + Number(d.balance), 0);
    const dueDate = group.map((d) => String(d.next_due_date)).sort()[0];
    const days = Math.round((time(dueDate) - time(today)) / 86_400_000);
    // A card with nothing owed was settled, even if no payment row is found.
    const settled = isCard(group[0]) && balance <= 0;
    const left = settled ? 0 : Math.max(0, due - paid);
    const status: BillStatus = left < 1 ? "paid" : paid > 0 ? "part" : days < 0 ? "late" : "due";
    const overstated = isCard(group[0]) && balance > 0 ? Math.min(paid, balance) : 0;
    bills.push({
      key: group[0].id,
      ids: group.map((d) => d.id),
      names: group.map((d) => d.name),
      workspaceId: group[0].workspace_id,
      isCard: isCard(group[0]),
      once: ["personal_loan", "other"].includes(group[0].debt_type),
      dueDate,
      days,
      due,
      paid,
      paidOn,
      left,
      status,
      overstated,
    });
  };
  const total = (rows: { amount: number }[]) => rows.reduce((s, r) => s + Number(r.amount), 0);
  const latest = (days: string[]) => days.map((d) => d.slice(0, 10)).sort().pop() ?? null;
  const since = (t: BillPayment, d: BillDebt) =>
    t.workspace_id === d.workspace_id && t.occurred_at.slice(0, 10) > String(d.balance_as_of ?? "").slice(0, 10);

  // Cards still owed that a payment doesn't name: one payment to the bank
  // often settles all of its cards, so these are weighed together.
  const groups = new Map<string, BillDebt[]>();
  for (const d of open) {
    if (!isCard(d)) {
      const mine = loanPayments.filter(
        (p) => p.debt_id === d.id && p.paid_on.slice(0, 10) > String(d.balance_as_of ?? "").slice(0, 10)
      );
      push([d], mine.reduce((s, p) => s + Number(p.total_paid), 0), latest(mine.map((p) => p.paid_on)));
      continue;
    }
    const named = cardRows.filter((t) => since(t, d) && names(t, d));
    named.forEach((t) => used.add(t));
    if (named.length > 0 || Number(d.balance) <= 0) {
      push([d], total(named), latest(named.map((t) => t.occurred_at)));
      continue;
    }
    const key = `${d.workspace_id}|${d.lender?.trim().toLowerCase() || d.id}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  for (const group of groups.values()) {
    const lender = group[0].lender?.trim().toLowerCase();
    const rows = cardRows.filter(
      (t) =>
        !used.has(t) &&
        !!lender &&
        (t.description ?? "").toLowerCase().includes(lender) &&
        group.every((d) => since(t, d))
    );
    if (rows.length > 0) push(group, total(rows), latest(rows.map((t) => t.occurred_at)));
    else group.forEach((d) => push([d], 0, null));
  }
  const rank: Record<BillStatus, number> = { late: 0, part: 1, due: 2, paid: 3 };
  return bills.sort((a, b) => rank[a.status] - rank[b.status] || a.dueDate.localeCompare(b.dueDate) || b.due - a.due);
}

export type DebtChange = {
  id: string;
  balance: number;
  balance_as_of: string;
  next_due_date: string | null;
  next_due_amount: number | null;
};

// The saved balances once a bill is paid. Anything still owed stays on the
// largest bill, with its due date. Null when the numbers don't add up.
export function settle(
  cards: Pick<BillDebt, "id" | "balance" | "balance_as_of" | "next_due_date">[],
  stillOwed: number,
  paidOn: string,
  today: string
): DebtChange[] | null {
  const owed = cards.reduce((s, c) => s + Number(c.balance), 0);
  if (cards.length === 0 || !Number.isFinite(stillOwed) || stillOwed < 0 || stillOwed >= owed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || Number.isNaN(time(paidOn)) || paidOn > today) return null;
  if (cards.some((c) => c.balance_as_of && paidOn < c.balance_as_of.slice(0, 10))) return null;
  const main = [...cards].sort((a, b) => Number(b.balance) - Number(a.balance))[0];
  if (stillOwed > Number(main.balance)) return null;
  return cards.map((c) => {
    const left = c.id === main.id ? Math.round(stillOwed * 100) / 100 : 0;
    return {
      id: c.id,
      balance: left,
      balance_as_of: paidOn,
      next_due_date: left > 0 ? c.next_due_date : null,
      next_due_amount: left > 0 ? left : null,
    };
  });
}
