// Work costs paid out of pocket, against the money that came back for them.
// Pure functions with no imports, so tests can load this file directly.

export type WorkTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  tx_type: string; // expense or reimbursement
};

export const WORK_CATEGORY = "Business Spending";
// People round a payback up to a whole baht or the next five.
export const ROUNDED_UP_BY = 5;
export const PAID_BACK_WITHIN_DAYS = 45;
// A claim covering several receipts keeps the odd satang of one of them.
export const CLAIM_WITHIN_DAYS = 90;

// Names that usually mean pay, not money back for a cost.
export const looksLikePay = (description: string | null) => /\b(bonus|salary|payroll)\b/i.test(description ?? "");

// Costs recent enough to still claim, oldest first.
export function toClaim(openCosts: WorkTx[], today: string): WorkTx[] {
  return openCosts.filter((t) => dayNumber(today) - dayNumber(t.occurred_at) <= CLAIM_WITHIN_DAYS).sort((a, b) => newest(b, a));
}

export type WorkSummary = {
  cost: number;
  paidBack: number;
  matched: { cost: WorkTx; payback: WorkTx }[]; // newest first
  openCosts: WorkTx[]; // no payback of the same amount; newest first
  openCostTotal: number;
  otherPaybacks: { payback: WorkTx; mayInclude: WorkTx[] }[]; // newest first
  otherPaybackTotal: number;
};

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);
const satang = (n: number) => Math.round(Number(n) * 100);
const newest = (a: WorkTx, b: WorkTx) => b.occurred_at.localeCompare(a.occurred_at) || a.id.localeCompare(b.id);

export function summarizeWorkCosts(transactions: WorkTx[]): WorkSummary {
  const costs = transactions.filter((t) => t.tx_type === "expense").sort(newest);
  const paybacks = transactions.filter((t) => t.tx_type === "reimbursement").sort(newest);

  // Closest amount first, then closest day, each row used once.
  const candidates = costs
    .flatMap((cost) =>
      paybacks.map((payback) => ({
        cost,
        payback,
        extra: satang(payback.amount) - satang(cost.amount),
        days: Math.abs(dayNumber(payback.occurred_at) - dayNumber(cost.occurred_at)),
      }))
    )
    .filter((c) => c.extra >= 0 && c.extra <= ROUNDED_UP_BY * 100 && c.days <= PAID_BACK_WITHIN_DAYS)
    .sort((a, b) => a.extra - b.extra || a.days - b.days);
  const used = new Set<string>();
  const matched: WorkSummary["matched"] = [];
  for (const { cost, payback } of candidates) {
    if (used.has(cost.id) || used.has(payback.id)) continue;
    used.add(cost.id).add(payback.id);
    matched.push({ cost, payback });
  }
  matched.sort((a, b) => newest(a.cost, b.cost));

  const openCosts = costs.filter((t) => !used.has(t.id));
  const otherPaybacks = paybacks
    .filter((t) => !used.has(t.id))
    .map((payback) => ({
      payback,
      mayInclude: openCosts.filter((cost) => {
        const days = dayNumber(payback.occurred_at) - dayNumber(cost.occurred_at);
        const odd = satang(cost.amount) % 100;
        return (
          odd !== 0 &&
          odd === satang(payback.amount) % 100 &&
          satang(cost.amount) < satang(payback.amount) &&
          days >= 0 &&
          days <= CLAIM_WITHIN_DAYS
        );
      }),
    }));

  const total = (list: WorkTx[]) => list.reduce((s, t) => s + satang(t.amount), 0) / 100;
  return {
    cost: total(costs),
    paidBack: total(paybacks),
    matched,
    openCosts,
    openCostTotal: total(openCosts),
    otherPaybacks,
    otherPaybackTotal: total(otherPaybacks.map((p) => p.payback)),
  };
}

// Money back named bonus or salary, split by what the records say. `claims` match a
// work cost, whole or by their satang, so the name alone shouldn't move them to pay.
export function splitPay<T extends WorkTx & { category: string | null }>(transactions: T[], from: string) {
  const s = summarizeWorkCosts(
    transactions.filter((t) => t.category === WORK_CATEGORY && (t.tx_type === "expense" || t.tx_type === "reimbursement"))
  );
  const matched = new Set([
    ...s.matched.map((m) => m.payback.id),
    ...s.otherPaybacks.filter((p) => p.mayInclude.length > 0).map((p) => p.payback.id),
  ]);
  const named = transactions.filter(
    (t) => t.tx_type === "reimbursement" && t.occurred_at.slice(0, 7) >= from && looksLikePay(t.description)
  );
  return { pay: named.filter((t) => !matched.has(t.id)), claims: named.filter((t) => matched.has(t.id)) };
}
