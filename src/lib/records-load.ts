import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { listBills, type BillDebt, type LoanPayment } from "@/lib/bills";
import type { HandAsset } from "@/lib/balances";
import type { FlaggedTx } from "@/lib/review-queue";
import type { UnsortedTx } from "@/lib/unsorted";
import type { SavedTx } from "@/lib/saved-twice";
import type { FiledTx } from "@/lib/rule-ideas";
import type { DebtPayment } from "@/lib/debt";

export type Workspace = { id: string; name: string; base_currency: string; usd_to_thb: number };
export type Account = { id: string; name: string; type: string; workspace_id: string };
export type AssetRecord = HandAsset & { cost_basis: number | null };
export type DebtRecord = BillDebt & { interest_rate: number | null; secured_asset_id: string | null; is_active: boolean };
export type TxRecord = FlaggedTx & UnsortedTx & SavedTx & FiledTx & {
  account_id: string | null;
  principal_amount: number | null;
  target_workspace_id: string | null;
};

export const bangkok = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(d);

// Everything the dashboard's lists and the four main pages work from, read once
// per page view. A failed read throws: it must not look like "nothing there".
export const loadRecords = cache(async () => {
  const supabase = await createClient();
  const [workspaceRes, accountRes, debtRes, paymentRes, assetRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase.from("accounts").select("id, name, type, workspace_id").order("name"),
    supabase
      .from("debts")
      .select(
        "id, workspace_id, name, lender, debt_type, account_ref, interest_rate, balance, balance_as_of, next_due_date, next_due_amount, secured_asset_id, is_active"
      )
      .order("name"),
    supabase
      .from("debt_payments")
      .select("id, debt_id, paid_on, total_paid, principal, interest, balance_after, split_source")
      .order("paid_on", { ascending: false })
      .limit(1000),
    supabase
      .from("assets")
      .select("id, workspace_id, name, type, price_source, units, price_per_unit, manual_value, currency, cost_basis, updated_at")
      .order("name"),
  ]);
  const failed = workspaceRes.error ?? accountRes.error ?? debtRes.error ?? paymentRes.error ?? assetRes.error;
  if (failed) throw new Error(`Could not load your records: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as Workspace[];
  const transactions = await fetchAllRows<TxRecord>((from, to) =>
    supabase
      .from("transactions")
      .select(
        "id, workspace_id, occurred_at, description, amount, direction, tx_type, category, account_id, needs_review, review_reason, linked_tx_id, target_workspace_id, principal_amount"
      )
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const mine = new Set(workspaces.map((w) => w.id));
  const today = bangkok(new Date());
  const debts = ((debtRes.data ?? []) as DebtRecord[]).filter((d) => mine.has(d.workspace_id));
  const debtPayments = (paymentRes.data ?? []) as (DebtPayment & LoanPayment)[];
  return {
    today,
    workspaces,
    accounts: (accountRes.data ?? []) as Account[],
    debts,
    debtPayments,
    assets: ((assetRes.data ?? []) as AssetRecord[])
      .filter((a) => mine.has(a.workspace_id))
      .map((a) => ({ ...a, updated_at: a.updated_at && bangkok(new Date(a.updated_at)) })),
    transactions,
    bills: listBills({
      debts: debts.filter((d) => d.is_active),
      payments: transactions,
      loanPayments: debtPayments,
      today,
    }),
  };
});
