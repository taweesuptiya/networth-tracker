import { rawValue, valueInBase, type AssetRow } from "@/lib/money";

// Same rules as the Debt and equity tab on the Claude net worth page, so both
// show the same numbers from the same tables (debts, debt_payments, assets).

export type DebtWorkspace = {
  id: string;
  name: string;
  base_currency: string;
  usd_to_thb: number | null;
};

export type DebtAsset = AssetRow & {
  id: string;
  workspace_id: string;
  updated_at: string;
};

export type Debt = {
  id: string;
  workspace_id: string;
  name: string;
  debt_type: string;
  interest_rate: number | null;
  balance: number;
  balance_as_of: string | null;
  next_due_date: string | null;
  next_due_amount: number | null;
  secured_asset_id: string | null;
  is_active: boolean;
};

export type DebtPayment = {
  id: string;
  debt_id: string;
  paid_on: string;
  total_paid: number;
  principal: number | null;
  interest: number | null;
  balance_after: number | null;
  split_source: string;
};

export type LoanPayment = {
  id: string;
  paidOn: string;
  paid: number;
  principal: number | null;
  interest: number | null;
  loanLeft: number | null;
  equityAfter: number | null;
  estimated: boolean;
};

function homeValue(asset: DebtAsset | undefined): number | null {
  if (!asset) return null;
  if (asset.manual_value == null && (asset.units == null || asset.price_per_unit == null)) {
    return null;
  }
  return rawValue(asset);
}

/** Totals and loan payments for the workspaces in view (one, or all for Household). */
export function summarizeDebt({
  workspaces,
  assets,
  debts,
  payments,
  year,
}: {
  workspaces: DebtWorkspace[];
  assets: DebtAsset[];
  debts: Debt[];
  payments: DebtPayment[];
  year: number;
}) {
  const wsById = new Map(workspaces.map((w) => [w.id, w]));
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const inView = debts.filter((d) => wsById.has(d.workspace_id));
  const active = inView.filter((d) => d.is_active);

  let assetsTotal = 0;
  for (const a of assets) {
    const w = wsById.get(a.workspace_id);
    if (w) assetsTotal += valueInBase(a, w.base_currency, Number(w.usd_to_thb ?? 32.33));
  }

  let debtsTotal = 0;
  let loanTotal = 0;
  let cardTotal = 0;
  let condo: number | null = null;
  let condoSetOn: string | null = null;
  for (const d of active) {
    const balance = Number(d.balance);
    debtsTotal += balance;
    if (d.debt_type === "credit_card") cardTotal += balance;
    if (d.debt_type !== "home_loan") continue;
    loanTotal += balance;
    const asset = d.secured_asset_id ? assetById.get(d.secured_asset_id) : undefined;
    const value = homeValue(asset);
    if (asset && value != null) {
      condo = (condo ?? 0) + value;
      const setOn = asset.updated_at.slice(0, 10);
      if (!condoSetOn || setOn > condoSetOn) condoSetOn = setOn;
    }
  }

  const homeLoans = new Map(
    inView.filter((d) => d.debt_type === "home_loan").map((d) => [d.id, d])
  );
  const loanPayments: LoanPayment[] = [];
  let principalYtd = 0;
  let interestYtd = 0;
  for (const p of payments) {
    const loan = homeLoans.get(p.debt_id);
    if (!loan) continue;
    if (p.paid_on.startsWith(String(year))) {
      principalYtd += Number(p.principal ?? 0);
      interestYtd += Number(p.interest ?? 0);
    }
    const value = homeValue(
      loan.secured_asset_id ? assetById.get(loan.secured_asset_id) : undefined
    );
    const left = p.balance_after == null ? null : Number(p.balance_after);
    loanPayments.push({
      id: p.id,
      paidOn: p.paid_on,
      paid: Number(p.total_paid),
      principal: p.principal == null ? null : Number(p.principal),
      interest: p.interest == null ? null : Number(p.interest),
      loanLeft: left,
      equityAfter: value == null || left == null ? null : value - left,
      estimated: p.split_source === "estimated",
    });
  }
  loanPayments.sort((a, b) => a.paidOn.localeCompare(b.paidOn));

  return {
    debts: active,
    assetsTotal,
    debtsTotal,
    loanTotal,
    cardTotal,
    netWorth: assetsTotal - debtsTotal,
    condo,
    condoSetOn,
    homeEquity: condo == null ? null : condo - loanTotal,
    principalYtd,
    interestYtd,
    loanPayments,
  };
}

export function debtKind(type: string): string {
  const text = type.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Where a debt's saved bill stands. A card with nothing owed was settled, even
// though the old bill is still saved with it.
export function dueState(
  debt: Pick<Debt, "debt_type" | "balance" | "next_due_date">,
  today: string
): "none" | "paid" | "late" | "due" {
  if (!debt.next_due_date) return "none";
  if (debt.debt_type === "credit_card" && Number(debt.balance) <= 0) return "paid";
  return debt.next_due_date.slice(0, 10) < today ? "late" : "due";
}
