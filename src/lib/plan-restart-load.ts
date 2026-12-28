import type { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { valueInBase, type AssetRow } from "@/lib/money";
import { isMarriageConfig, project, type MarriageProjectionConfig, type ProjectionConfig } from "@/lib/projection";
import {
  fundPerMonth,
  groupHoldings,
  investedPerMonth,
  lastKnownPay,
  moveBudgets,
  restartPlan,
  startMonth,
  takeHomePay,
  type BudgetTotals,
} from "@/lib/plan-restart";

type Client = Awaited<ReturnType<typeof createClient>>;
type Tx = { id: string; occurred_at: string; amount: number; direction: string; tx_type: string; category: string | null };

// The saved plan and the one that would replace it. The page and the save both
// use this, so what is saved is what was shown. Null: nothing saved to restart.
export async function loadRestart(supabase: Client, asked: { pay: number | null; invest: number | null }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const { data: ws, error: wsError } = await supabase
    .from("workspaces")
    .select("id, name, base_currency, usd_to_thb")
    .order("name");
  if (wsError) throw new Error(`Could not load your plan: ${wsError.message}`);
  const active = (ws ?? []).find((w) => w.name.toLowerCase() === "personal");
  if (!active) return null;
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const [planRes, assetRes, budgetRes, transactions] = await Promise.all([
    supabase.from("projections").select("config, updated_at").eq("workspace_id", active.id),
    supabase.from("assets").select("name, type, units, price_per_unit, manual_value, currency").eq("workspace_id", active.id),
    supabase
      .from("monthly_budgets")
      .select("id, month, income_budget, expense_budget, net_save_budget, total_networth_budget, expense_lines")
      .eq("workspace_id", active.id)
      .gt("month", today)
      .order("month"),
    fetchAllRows<Tx>((from, to) =>
      supabase
        .from("transactions")
        .select("id, occurred_at, amount, direction, tx_type, category")
        .eq("workspace_id", active.id)
        .in("tx_type", ["income", "asset_buy"])
        .gte("occurred_at", yearAgo)
        .order("occurred_at")
        .order("id")
        .range(from, to)
    ),
  ]);
  const failed = planRes.error ?? assetRes.error ?? budgetRes.error;
  if (failed) throw new Error(`Could not load your plan: ${failed.message}`);
  const saved = planRes.data?.[0] as { config: ProjectionConfig | MarriageProjectionConfig; updated_at: string } | undefined;
  if (!saved?.config?.starting || isMarriageConfig(saved.config)) return null;
  const old: ProjectionConfig = saved.config;

  const starting = groupHoldings(
    ((assetRes.data ?? []) as (AssetRow & { name: string; type: string })[]).map((a) => ({
      type: a.type,
      name: a.name,
      value: valueInBase(a, active.base_currency, Number(active.usd_to_thb ?? 32.33)),
    }))
  );
  const usualPay = takeHomePay(transactions, today);
  const usualInvest = investedPerMonth(transactions, today) ?? old.deductions.rmf_esg_monthly;
  const pastPay = usualPay ?? lastKnownPay(transactions, today);
  const pay = asked.pay ?? pastPay;
  const invest = asked.invest ?? usualInvest;
  const lines = (budgetRes.data?.[0]?.expense_lines ?? []) as { label: string; amount: number }[];
  // Counted only once the fund is among the assets: until then it may not be real.
  const planned = fundPerMonth(old);
  const fund = starting.pvd > 0 ? planned : 0;
  const from = { month: startMonth(today), starting, pay, invest, lines };
  const next = restartPlan(old, { ...from, fund });
  const fundMissing = starting.pvd <= 0 && planned > 0 ? planned : null;
  const oldRows = project(old);
  const rows = project(next);
  const budgets: BudgetTotals[] = (budgetRes.data ?? []).map((b) => ({
    id: b.id,
    month: String(b.month),
    income_budget: Number(b.income_budget),
    expense_budget: Number(b.expense_budget),
    net_save_budget: Number(b.net_save_budget),
    total_networth_budget: Number(b.total_networth_budget),
  }));
  return {
    workspaceId: active.id as string,
    currency: active.base_currency as string,
    today,
    updatedAt: saved.updated_at,
    old,
    next,
    oldRows,
    rows,
    usualPay,
    pastPay,
    usualInvest,
    fund,
    fundMissing,
    // The same plan with those payments, to show what leaving them out changes.
    nextWithFund: fundMissing == null ? null : restartPlan(old, { ...from, fund: fundMissing }),
    hasBudget: lines.length > 0,
    budgets: moveBudgets(budgets, rows),
  };
}
