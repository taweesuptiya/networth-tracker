import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { AppShell } from "@/components/app-shell";
import { loadProjectionConfig } from "@/app/actions/projection";
import { ProjectionPageClient } from "@/components/projection-page-client";
import { MarriageProjectionClient } from "@/components/marriage-projection-client";
import type { SavedBudget } from "@/components/projection-table";
import type { SavedBudgetMarriage } from "@/components/marriage-projection-client";
import { isMarriageConfig, type ProjectionConfig } from "@/lib/projection";
import { convertCurrency, valueInBase } from "@/lib/money";
import { actualWorth, cashByMonth, owedAt } from "@/lib/actual-worth";
import { householdNow } from "@/lib/marriage-plan";
import { startMonth } from "@/lib/plan-restart";
import { fillSnapshotGaps } from "@/lib/snapshot-gaps";

export default async function ProjectionPage({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspaces, error: workspacesError } = await supabase
    .from("workspaces")
    .select("id, name, base_currency, usd_to_thb")
    .order("name");
  if (workspacesError) throw new Error(`Could not load your workspaces: ${workspacesError.message}`);
  if (!workspaces || workspaces.length === 0) redirect("/");

  const params = await searchParams;
  const defaultId =
    workspaces.find((w) => w.name.toLowerCase() === "personal")?.id ?? workspaces[0].id;
  const activeId = params.ws ?? defaultId;
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];

  const config = await loadProjectionConfig(active.id);

  // Aggregate transactions by month for actuals overlay
  // Paged: a single request stops at 1000 rows and silently drops newer months.
  const txs = await fetchAllRows((from, to) =>
    supabase
      .from("transactions")
      .select("occurred_at, amount, direction, tx_type, category, principal_amount, target_workspace_id")
      .eq("workspace_id", active.id)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );

  const { aggregateMonthly } = await import("@/lib/tx-rules");
  const monthly = aggregateMonthly(
    (txs ?? []).map((t) => ({
      occurred_at: String(t.occurred_at),
      amount: Number(t.amount),
      direction: t.direction as "credit" | "debit",
      tx_type: String(t.tx_type),
      category: t.category as string | null,
      principal_amount: t.principal_amount == null ? null : Number(t.principal_amount),
      target_workspace_id: (t.target_workspace_id as string | null) ?? null,
    }))
  );

  const { data: budgetRows, error: budgetRowsError } = await supabase
    .from("monthly_budgets")
    .select("month, income_budget, expense_budget, net_save_budget, total_networth_budget, expense_lines")
    .eq("workspace_id", active.id)
    .order("month");
  if (budgetRowsError) throw new Error(`Could not load your budget: ${budgetRowsError.message}`);

  const { data: assetsData, error: assetsDataError } = await supabase
    .from("assets")
    .select("units, price_per_unit, manual_value, currency, type")
    .eq("workspace_id", active.id);
  if (assetsDataError) throw new Error(`Could not load your holdings: ${assetsDataError.message}`);
  const usdToThb = Number(active.usd_to_thb ?? 32.33);
  const netWorthNow = (assetsData ?? []).reduce(
    (s, a) => s + valueInBase(a, active.base_currency, usdToThb),
    0
  );
  // Cash held now
  const actualSavingsBalance = (assetsData ?? [])
    .filter((a) => (a as { type?: string }).type === "Cash")
    .reduce((s, a) => s + valueInBase(a, active.base_currency, usdToThb), 0);

  const headerStarting = (
    <div className="text-xs text-zinc-500">
      Net worth now, before debts:{" "}
      {Math.round(netWorthNow).toLocaleString("en-US", {
        maximumFractionDigits: 0,
      })}{" "}
      {active.base_currency}
    </div>
  );

  // A restarted plan begins later than the records do. Say where the months before it are.
  const start = config.start_month;
  const earlier = monthly.some((m) => m.month < start) && (
    <p className="text-xs text-ink-subtle mb-4">
      This plan starts in{" "}
      {new Date(`${start}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}. Earlier
      months are on{" "}
      <Link href={`/budget?ws=${active.id}`} className="underline hover:text-ink">
        Budget
      </Link>{" "}
      and{" "}
      <Link href={`/review?ws=${active.id}`} className="underline hover:text-ink">
        Monthly review
      </Link>
      .
    </p>
  );

  const { data: massRows, error: massRowsError } = await supabase
    .from("monthly_asset_snapshots")
    .select("month, value, asset_id, currency")
    .eq("workspace_id", active.id);
  if (massRowsError) throw new Error(`Could not load your monthly values: ${massRowsError.message}`);
  const { data: assetMeta, error: assetMetaError } = await supabase
    .from("assets")
    .select("id, name, type")
    .eq("workspace_id", active.id);
  if (assetMetaError) throw new Error(`Could not load your holdings: ${assetMetaError.message}`);
  // What was really held at each month end, the same way the dashboard works it out.
  const cashIds = new Set((assetMeta ?? []).filter((a) => a.type === "Cash").map((a) => a.id as string));
  const totals = new Map<string, number>();
  const cash = new Map<string, number>();
  for (const r of fillSnapshotGaps(
    (massRows ?? []).map((r) => ({
      month: String(r.month),
      asset_id: String(r.asset_id),
      value: Number(r.value),
      currency: String(r.currency ?? active.base_currency),
    }))
  ).rows) {
    const m = r.month.slice(0, 7);
    const value = convertCurrency(r.value, r.currency, active.base_currency, usdToThb);
    totals.set(m, (totals.get(m) ?? 0) + value);
    if (cashIds.has(r.asset_id)) cash.set(m, (cash.get(m) ?? 0) + value);
  }
  const dailySnaps = await fetchAllRows((from, to) =>
    supabase
      .from("networth_snapshots")
      .select("recorded_at, total_value, currency")
      .eq("workspace_id", active.id)
      .order("recorded_at")
      .order("id")
      .range(from, to)
  );
  // Ordered by time, so the last of each month wins.
  const dailyByMonth = new Map(
    dailySnaps.map((d) => [
      String(d.recorded_at).slice(0, 7),
      convertCurrency(Number(d.total_value), String(d.currency), active.base_currency, usdToThb),
    ])
  );
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  // Personal buys funds out of its cash, so cash flow can't stand in for a missing cash balance there.
  const worthByMonth = (saved: Map<string, number>, now: number, daily: Map<string, number>, walkBack: boolean) =>
    Object.fromEntries(
      actualWorth({
        months: [...new Set([...monthly.map((m) => m.month), ...saved.keys(), today.slice(0, 7)])],
        current: today.slice(0, 7),
        today: now,
        saved,
        daily,
        cash: walkBack ? cashByMonth(monthly) : new Map(),
      }).map((w) => [w.month, w.total])
    );

  // Marriage flow — separate, lighter projection page
  if (isMarriageConfig(config)) {
    const actuals = monthly.map((m) => ({
      month: m.month,
      income: m.income,
      earned_income: m.earned_income,
      moved_in: m.moved_in,
      expense: m.expense,
      net: m.net,
      expense_by_category: Object.fromEntries(m.expense_by_category),
      gross_expense_by_category: Object.fromEntries(m.gross_expense_by_category),
      reimbursement_by_category: Object.fromEntries(m.reimbursement_by_category),
    }));
    const { data: debtRows, error: debtRowsError } = await supabase
      .from("debts")
      .select("debt_type, balance, interest_rate")
      .eq("workspace_id", active.id)
      .eq("is_active", true);
    if (debtRowsError) throw new Error(`Could not load your debts: ${debtRowsError.message}`);
    const debts = (debtRows ?? []).map((d) => ({
      debt_type: String(d.debt_type),
      balance: Number(d.balance),
      interest_rate: d.interest_rate == null ? null : Number(d.interest_rate),
    }));
    const owed = debts.reduce((s, d) => s + d.balance, 0);
    const now = householdNow(
      startMonth(today),
      (assetsData ?? []).map((a) => ({
        type: String((a as { type?: string }).type),
        value: valueInBase(a, active.base_currency, usdToThb),
      })),
      debts
    );
    // The plan counts the home after its loan, so its real figure does too.
    const afterDebts = Object.fromEntries(
      Object.entries(worthByMonth(totals, netWorthNow, dailyByMonth, true)).map(([m, v]) => [m, v - owedAt(m, owed, monthly)])
    );
    const savedBudgets: SavedBudgetMarriage[] = (budgetRows ?? []).map((b) => ({
      month: String(b.month).slice(0, 7),
      income_budget: Number(b.income_budget),
      expense_budget: Number(b.expense_budget),
      net_save_budget: Number(b.net_save_budget),
      total_networth_budget: Number(b.total_networth_budget),
      expense_lines: (b.expense_lines ?? []) as { label: string; amount: number }[],
    }));

    return (
      <AppShell userEmail={user.email ?? null}>
        <header className="flex items-center justify-between border-b px-6 py-4">
          <div className="flex items-center gap-4">
            <h1 className="display text-lg">Marriage projection</h1>
            <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
          </div>
          {headerStarting}
        </header>
        <main className="flex-1 px-6 py-8 max-w-7xl w-full mx-auto">
          {earlier}
          <MarriageProjectionClient
            workspaceId={active.id}
            initialConfig={config}
            actuals={actuals}
            savedBudgets={savedBudgets}
            actualWorthByMonth={afterDebts}
            now={now}
            thisMonth={today.slice(0, 7)}
            actualSavingByMonth={worthByMonth(cash, actualSavingsBalance, new Map(), true)}
          />
        </main>
      </AppShell>
    );
  }

  // Personal flow — existing rich projection
  const assetNameById = new Map((assetMeta ?? []).map((a) => [a.id as string, a.name as string]));
  const assetMonthValues = new Map<string, Map<string, number>>();
  for (const r of massRows ?? []) {
    const name = assetNameById.get(r.asset_id as string) ?? "Unknown";
    const m = String(r.month).slice(0, 7);
    let inner = assetMonthValues.get(name);
    if (!inner) {
      inner = new Map();
      assetMonthValues.set(name, inner);
    }
    // Snapshots keep each holding's own currency (Grab is stored in USD).
    const value = convertCurrency(
      Number(r.value),
      String(r.currency ?? active.base_currency),
      active.base_currency,
      usdToThb
    );
    inner.set(m, (inner.get(m) ?? 0) + value);
  }

  const savedBudgets: SavedBudget[] = (budgetRows ?? []).map((b) => ({
    month: String(b.month).slice(0, 7),
    income_budget: Number(b.income_budget),
    expense_budget: Number(b.expense_budget),
    net_save_budget: Number(b.net_save_budget),
    total_networth_budget: Number(b.total_networth_budget),
    expense_lines: (b.expense_lines ?? []) as { label: string; amount: number }[],
  }));

  const actuals = monthly.map((m) => ({
    month: m.month,
    income: m.income,
    earned_income: m.earned_income,
    moved_in: m.moved_in,
    expense: m.expense,
    net: m.net,
    expense_by_category: Object.fromEntries(m.expense_by_category),
    gross_expense_by_category: Object.fromEntries(m.gross_expense_by_category),
    reimbursement_by_category: Object.fromEntries(m.reimbursement_by_category),
  }));

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="flex items-center justify-between border-b px-6 py-4">
        <div className="flex items-center gap-4">
          <h1 className="display text-lg">Net worth projection</h1>
          <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
        </div>
        {headerStarting}
      </header>

      <main className="flex-1 px-6 py-8 max-w-7xl w-full mx-auto">
        <p className="text-xs text-ink-subtle mb-4">
          <Link href="/tax-funds" className="underline hover:text-ink">
            Tax funds bought this year
          </Link>
          {" · "}
          <Link href="/plan-restart" className="underline hover:text-ink">
            Restart from today
          </Link>
        </p>
        {earlier}
        <ProjectionPageClient
          workspaceId={active.id}
          initialConfig={config as ProjectionConfig}
          actuals={actuals}
          savedBudgets={savedBudgets}
          actualWorthByMonth={worthByMonth(totals, netWorthNow, dailyByMonth, true)}
          actualSavingByMonth={worthByMonth(cash, actualSavingsBalance, new Map(), false)}
          assetMonthValues={Object.fromEntries(
            Array.from(assetMonthValues.entries()).map(([name, inner]) => [
              name,
              {
                type: Array.from(assetMeta ?? [])
                  .find((a) => a.name === name)?.type ?? "Other",
                values: Object.fromEntries(inner),
              },
            ])
          )}
        />
      </main>
    </AppShell>
  );
}
