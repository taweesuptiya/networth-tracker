import { Suspense } from "react";
import { redirect } from "next/navigation";
import { withPastYear } from "@/lib/history-rows";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { setupWorkspaces } from "@/app/actions/workspaces";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { AssetTable, type Asset } from "@/components/asset-table";
import { AllocationChart } from "@/components/allocation-chart";
import { FxEditor } from "@/components/fx-editor";
import { RefreshButton } from "@/components/refresh-button";
import { AppShell } from "@/components/app-shell";
import { TodoList, TodoListLoading } from "@/components/todo-list";
import { DashboardCharts } from "@/components/dashboard-charts";
import type { SavedBudget } from "@/components/projection-table";
import { valueInBase, convertCurrency, formatMoney } from "@/lib/money";
import { loadProjectionConfig } from "@/app/actions/projection";
import { project, projectMarriage, isMarriageConfig, type MonthRow } from "@/lib/projection";
import { aggregateMonthly } from "@/lib/tx-rules";
import { GoalTracker, type Goal, type AssetSummary } from "@/components/goal-tracker";
import { PortfolioHistoryChart } from "@/components/portfolio-history-chart";
import { CashflowCalendar } from "@/components/cashflow-calendar";
import { projectRecurring } from "@/lib/recurring";
import { planGoals } from "@/lib/goal-plan";
import { fillSnapshotGaps } from "@/lib/snapshot-gaps";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspaces } = await supabase
    .from("workspaces")
    .select("id, name, base_currency, usd_to_thb")
    .order("name");

  if (!workspaces || workspaces.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <div className="text-center max-w-sm px-6">
          <div className="text-4xl mb-4">👋</div>
          <h1 className="text-xl font-semibold mb-2">Welcome to Ledger</h1>
          <p className="text-zinc-500 text-sm mb-6">
            Your account is ready. Click below to set up your Personal and Marriage
            workspaces and get started.
          </p>
          <form action={setupWorkspaces}>
            <button
              type="submit"
              className="w-full px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-zinc-100 dark:text-zinc-900 text-sm font-medium hover:opacity-90 transition-opacity"
            >
              Set up my workspaces →
            </button>
          </form>
        </div>
      </div>
    );
  }

  const params = await searchParams;
  const defaultId =
    workspaces.find((w) => w.name.toLowerCase() === "personal")?.id ?? workspaces[0].id;
  const activeId = params.ws ?? defaultId;
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];
  const baseCurrency = active.base_currency;
  const usdToThb = Number(active.usd_to_thb ?? 32.33);

  const { data: assetsData } = await supabase
    .from("assets")
    .select("id, name, type, symbol, price_source, units, price_per_unit, manual_value, cost_basis, currency, notes")
    .eq("workspace_id", active.id)
    .order("type")
    .order("name");

  const assets: Asset[] = assetsData ?? [];

  const totalsByType = new Map<string, number>();
  let total = 0;
  let totalCost = 0;
  let costAssetsValue = 0;
  for (const a of assets) {
    const v = valueInBase(a, baseCurrency, usdToThb);
    total += v;
    totalsByType.set(a.type, (totalsByType.get(a.type) ?? 0) + v);
    if (a.cost_basis != null) {
      totalCost += convertCurrency(Number(a.cost_basis), a.currency, baseCurrency, usdToThb);
      costAssetsValue += v;
    }
  }
  const allocation = Array.from(totalsByType.entries()).map(([type, value]) => ({
    type,
    value,
  }));
  const totalGain = totalCost > 0 ? costAssetsValue - totalCost : null;
  const totalGainPct = totalCost > 0 ? (totalGain! / totalCost) * 100 : null;

  // Charts data: projection rows + actuals + saved budgets
  const config = await loadProjectionConfig(active.id);
  // Adapt Marriage rows into the MonthRow shape the dashboard chart expects
  // (only the fields actually consumed by NetworthChart / MonthlyBreakdownChart matter here)
  const rows: MonthRow[] = isMarriageConfig(config)
    ? projectMarriage(config).map((r) => ({
        month: r.month,
        salary: 0,
        rsu: 0,
        bonus_stock: 0,
        bonus_cash: 0,
        total_income: r.total_income,
        sso: 0,
        provident: 0,
        employer: 0,
        tax: 0,
        rmf_esg: 0,
        net_pay: r.total_income,
        expenses: r.expenses,
        expense_breakdown: r.expense_breakdown,
        net_cash_save: r.net_cash_save,
        net_stock_save: 0,
        saving_balance: r.saving_balance,
        stock_balance: 0,
        pvd_balance: 0,
        ssf_rmf_balance: 0,
        marriage_balance: r.equity, // condo equity for marriage
        total_networth: r.total_networth,
        saving_rate: r.total_income > 0 ? r.net_cash_save / r.total_income : 0,
      }))
    : project(config);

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
  const actuals = monthly.map((m) => ({
    month: m.month,
    income: m.income,
    expense: m.expense,
    net: m.net,
    expense_by_category: Object.fromEntries(m.expense_by_category),
  }));

  const { data: budgetRows } = await supabase
    .from("monthly_budgets")
    .select("month, income_budget, expense_budget, net_save_budget, total_networth_budget, expense_lines")
    .eq("workspace_id", active.id)
    .order("month");
  const savedBudgets: SavedBudget[] = (budgetRows ?? []).map((b) => ({
    month: String(b.month).slice(0, 7),
    income_budget: Number(b.income_budget),
    expense_budget: Number(b.expense_budget),
    net_save_budget: Number(b.net_save_budget),
    total_networth_budget: Number(b.total_networth_budget),
    expense_lines: (b.expense_lines ?? []) as { label: string; amount: number }[],
  }));

  // Compute actual net worth per month from per-asset snapshots (precise) when available;
  // anchor today on currentTotal; for months without snapshots, walk back from today by
  // subtracting subsequent cash flow as a fallback estimate.
  const { data: massRows } = await supabase
    .from("monthly_asset_snapshots")
    .select("month, asset_id, value, currency")
    .eq("workspace_id", active.id)
    .order("month");
  const { rows: monthlySnaps, filledMonths } = fillSnapshotGaps(
    (massRows ?? []).map((r) => ({
      month: String(r.month),
      asset_id: String(r.asset_id),
      value: Number(r.value),
      currency: String(r.currency),
    }))
  );
  const investmentByMonth = new Map<string, number>();
  for (const r of monthlySnaps) {
    const m = String(r.month).slice(0, 7);
    const raw = Number(r.value);
    const converted =
      r.currency === "USD" && baseCurrency === "THB"
        ? raw * usdToThb
        : r.currency === "THB" && baseCurrency === "USD"
          ? raw / usdToThb
          : raw;
    investmentByMonth.set(m, (investmentByMonth.get(m) ?? 0) + converted);
  }

  // Daily net worth snapshots (09:00 job): the last one of each month is that
  // month's real total. Used where no per-asset monthly snapshot exists, before
  // falling back to the cash-flow estimate.
  const dailySnaps = await fetchAllRows((from, to) =>
    supabase
      .from("networth_snapshots")
      .select("recorded_at, total_value, currency")
      .eq("workspace_id", active.id)
      .order("recorded_at")
      .order("id")
      .range(from, to)
  );
  const dailyByMonth = new Map<string, number>();
  for (const s of dailySnaps) {
    const m = String(s.recorded_at).slice(0, 7);
    const raw = Number(s.total_value);
    const v =
      s.currency === "USD" && baseCurrency === "THB"
        ? raw * usdToThb
        : s.currency === "THB" && baseCurrency === "USD"
          ? raw / usdToThb
          : raw;
    dailyByMonth.set(m, v); // ordered by time, so the last of the month wins
  }

  const actualsByMonth = new Map(actuals.map((a) => [a.month, a]));
  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const actualNetworth: { month: string; total: number }[] = [];

  // Walk months from oldest to newest among rows that have either a snapshot or actual cash flow
  const monthsWithData = new Set<string>();
  for (const m of investmentByMonth.keys()) monthsWithData.add(m);
  for (const a of actuals) monthsWithData.add(a.month);
  const sortedDataMonths = Array.from(monthsWithData).sort();

  // For months that have monthly_asset_snapshots → use the snapshot total directly (it IS the NW for that month)
  // For months without, fall back to walking from currentTotal backwards.
  const todayNw = total;
  // Build a quick map from snapshot months
  const snapshotForMonth = (m: string) => investmentByMonth.get(m);

  // First pass — record snapshot months precisely; use forecast row order for chart x-axis
  const chartRows = withPastYear(rows, currentMonthKey);
  for (const r of chartRows) {
    const m = r.month;
    const snap = snapshotForMonth(m);
    const a = actualsByMonth.get(m);
    if (m === currentMonthKey && todayNw > 0) {
      actualNetworth.push({ month: m, total: todayNw });
    } else if (snap != null && snap > 0) {
      actualNetworth.push({ month: m, total: snap });
    } else if ((dailyByMonth.get(m) ?? 0) > 0) {
      actualNetworth.push({ month: m, total: dailyByMonth.get(m)! });
    } else if (a) {
      // No snapshot and not current: estimate from todayNw backwards by subtracting future cash flow
      // (only works if we already have cumulative actuals — for forward months past today we skip)
      if (m > currentMonthKey) continue;
      let est = todayNw;
      for (const f of sortedDataMonths) {
        if (f > m) {
          const af = actualsByMonth.get(f);
          if (af) est -= af.net;
        }
      }
      actualNetworth.push({ month: m, total: est });
    }
  }

  // RMF/SSF/PVD tax deduction tracker (personal workspace only)
  type TaxTracker = {
    annualSalary: number;
    deductionCap: number;
    ytdRmfSsf: number;
    ytdPvd: number;
    ytdTotal: number;
    remaining: number;
    monthsLeft: number;
    suggestedMonthly: number;
    pct: number;
  };
  let taxTracker: TaxTracker | null = null;
  if (!isMarriageConfig(config)) {
    const pc = config;
    const annualSalary = (pc.income?.salary_monthly ?? 0) * 12;
    if (annualSalary > 0) {
      const monthsElapsed = new Date().getMonth() + 1; // 1–12
      const ytdRmfSsf = (pc.deductions?.rmf_esg_monthly ?? 0) * monthsElapsed;
      const ytdPvd =
        (pc.income?.salary_monthly ?? 0) *
        ((pc.deductions?.provident_pct ?? 0) / 100) *
        monthsElapsed;
      const ytdTotal = ytdRmfSsf + ytdPvd;
      const deductionCap = Math.min(annualSalary * 0.3, 500_000);
      const remaining = Math.max(0, deductionCap - ytdTotal);
      const monthsLeft = 12 - monthsElapsed;
      taxTracker = {
        annualSalary,
        deductionCap,
        ytdRmfSsf,
        ytdPvd,
        ytdTotal,
        remaining,
        monthsLeft,
        suggestedMonthly: monthsLeft > 0 ? remaining / monthsLeft : 0,
        pct: Math.min(100, deductionCap > 0 ? (ytdTotal / deductionCap) * 100 : 0),
      };
    }
  }

  // Net worth milestones — find upcoming round-number targets from the forecast
  const nwSteps =
    baseCurrency === "USD"
      ? [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000]
      : [1_000_000, 3_000_000, 5_000_000, 10_000_000, 15_000_000, 20_000_000, 30_000_000];
  const milestoneReachMonth = new Map<number, string>();
  let prevNw = 0;
  for (const r of rows) {
    for (const tgt of nwSteps) {
      if (!milestoneReachMonth.has(tgt) && r.total_networth >= tgt && prevNw < tgt) {
        milestoneReachMonth.set(tgt, r.month);
      }
    }
    prevNw = r.total_networth;
  }
  const upcomingMilestones = nwSteps
    .filter((tgt) => tgt > total)
    .map((tgt) => ({ amount: tgt, month: milestoneReachMonth.get(tgt) ?? null }))
    .filter((m) => m.month !== null)
    .slice(0, 4) as { amount: number; month: string }[];

  // Change since last month's snapshot. Only shown when that snapshot covers
  // every holding; a partial one would look like a huge jump.
  const prevMonthKey = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1))
    .toISOString()
    .slice(0, 7);
  const prevMonthAssets = new Set(
    (massRows ?? [])
      .filter((r) => String(r.month).startsWith(prevMonthKey))
      .map((r) => String(r.asset_id))
  );
  const prevMonthComplete = assets.every(
    (a) => prevMonthAssets.has(a.id) || valueInBase(a, baseCurrency, usdToThb) <= 0
  );
  const prevMonthNw = prevMonthComplete ? (investmentByMonth.get(prevMonthKey) ?? 0) : 0;
  const nwChangeAmt = prevMonthNw > 0 ? total - prevMonthNw : null;
  const nwChangePct = prevMonthNw > 0 ? (nwChangeAmt! / prevMonthNw) * 100 : null;

  // Goals
  const { data: goalsData } = await supabase
    .from("goals")
    .select("id, name, description, target_amount, target_date, asset_id")
    .eq("workspace_id", active.id)
    .order("created_at");
  const goals: Goal[] = (goalsData ?? []).map((g) => ({
    ...g,
    target_amount: Number(g.target_amount),
  }));

  // Asset summaries for goal linking (id, name, value in base currency)
  const assetSummaries: AssetSummary[] = assets.map((a) => ({
    id: a.id,
    name: a.name,
    value: valueInBase(a, baseCurrency, usdToThb),
  }));

  // Goals saved in the same account share its money, soonest first.
  const savedFor = Object.fromEntries(
    planGoals({
      goals: goals.map((g) => ({ ...g, workspace_id: active.id })),
      balances: new Map(assetSummaries.map((a) => [a.id, a.value])),
      netWorth: new Map(),
      keep: 0,
      today: new Date().toISOString().slice(0, 10),
    }).goals.map((g) => [g.goal.id, g.saved])
  );

  // Average monthly net savings (last 12 months with income data)
  const monthsWithIncome = actuals.filter((a) => a.income > 0).slice(-12);
  const avgMonthlySavings =
    monthsWithIncome.length > 0
      ? monthsWithIncome.reduce((s, a) => s + a.net, 0) /
        monthsWithIncome.length
      : 0;

  // Cash flow card — monthly bills and income projected from the last 90 days
  const todayIso = new Date().toISOString().slice(0, 10);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const recentTxs = await fetchAllRows((from, to) =>
    supabase
      .from("transactions")
      .select("occurred_at, description, amount, direction, tx_type, category")
      .eq("workspace_id", active.id)
      .gte("occurred_at", ninetyDaysAgo)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const projectedItems = projectRecurring(recentTxs, todayIso);

  // Current month metrics
  const currentMonth = new Date().toISOString().slice(0, 7);
  const thisMonth = actuals.find((a) => a.month === currentMonth);
  const thisIncome = thisMonth?.income ?? 0;
  const thisExpense = thisMonth?.expense ?? 0;
  const thisNet = thisMonth?.net ?? thisIncome - thisExpense;

  const dateString = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const monthLabel = new Date().toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex items-baseline gap-4 mb-2">
          <span className="text-[11px] uppercase tracking-[0.2em] text-ink-faint font-mono">
            {dateString}
          </span>
          <span className="text-[11px] uppercase tracking-[0.2em] text-ink-faint font-mono">
            № 01 · Dashboard
          </span>
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">
            Net Worth, <span className="text-oxblood">{active.name.toLowerCase()}</span>
          </h1>
          <div className="flex items-center gap-3 md:gap-4 md:pb-1">
            <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
            <RefreshButton workspaceId={active.id} />
            <FxEditor workspaceId={active.id} initial={usdToThb} />
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto stagger">
        {/* TOP ROW: Hero NW card + 3 monthly metric cards */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 mb-6">
          <div className="xl:col-span-5 card-hero rounded-2xl p-6 flex flex-col justify-between min-h-[180px]">
            <div className="flex items-center justify-between">
              <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                Total net worth · {active.name}
              </p>
              <span className="text-[10px] uppercase tracking-[0.18em] font-mono text-ink-faint">
                {dateString.split(" ").slice(0, 2).join(" ")}
              </span>
            </div>
            <div className="mt-2 @container">
              <p className="metric" style={fitText(fmt(total), "3.75rem")}>
                {fmt(total)}
              </p>
              <p className="text-xs text-ink-subtle mt-2 font-mono">{baseCurrency}</p>
            </div>
            <div className="flex items-end justify-between gap-3 mt-2 pt-3 border-t border-ink/10">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-ink-faint">
                  Cost basis
                </p>
                <p className="font-mono text-base mt-0.5">
                  {totalCost > 0 ? fmt(totalCost) : "—"}
                </p>
              </div>
              {nwChangePct != null ? (
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint">
                    vs last month
                  </p>
                  <p
                    className={`font-mono text-base mt-0.5 ${
                      nwChangePct >= 0 ? "text-jade-bright" : "text-oxblood-bright"
                    }`}
                  >
                    {nwChangePct >= 0 ? "+" : ""}
                    {nwChangePct.toFixed(1)}%
                    <span className="text-xs text-ink-faint ml-1">
                      ({nwChangeAmt! >= 0 ? "+" : "−"}{fmt(Math.abs(nwChangeAmt!))})
                    </span>
                  </p>
                </div>
              ) : totalGain != null ? (
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint">
                    Unrealized
                  </p>
                  <p
                    className={`font-mono text-base mt-0.5 ${
                      totalGain >= 0 ? "text-jade-bright" : "text-oxblood-bright"
                    }`}
                  >
                    {totalGain >= 0 ? "+" : "−"}
                    {fmt(Math.abs(totalGain))}{" "}
                    <span className="text-xs">
                      ({totalGainPct! >= 0 ? "+" : ""}
                      {totalGainPct!.toFixed(1)}%)
                    </span>
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
            <PillCard
              label={`${monthLabel}`}
              sub="Income"
              value={thisIncome > 0 ? `+${fmt(thisIncome)}` : "—"}
              unit={baseCurrency}
              tone={thisIncome > 0 ? "jade" : undefined}
            />
            <PillCard
              label={`${monthLabel}`}
              sub="Expenses"
              value={thisExpense > 0 ? `−${fmt(thisExpense)}` : "—"}
              unit={baseCurrency}
              tone={thisExpense > 0 ? "oxblood" : undefined}
            />
            <PillCard
              label={`${monthLabel}`}
              sub="Net flow"
              value={
                thisNet === 0
                  ? "—"
                  : `${thisNet >= 0 ? "+" : "−"}${fmt(Math.abs(thisNet))}`
              }
              unit={baseCurrency}
              tone={thisNet >= 0 ? "jade" : "oxblood"}
            />
          </div>
        </section>

        <Suspense fallback={<TodoListLoading />}>
          <TodoList />
        </Suspense>

        {/* MIDDLE ROW: Charts (2/3) + Allocation (1/3) */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
          <div className="lg:col-span-2">
            <DashboardCharts
              rows={chartRows}
              actuals={actuals}
              savedBudgets={savedBudgets}
              actualNetworth={actualNetworth}
            />
          </div>
          <div className="card-surface rounded-2xl p-5">
            <div className="flex items-baseline justify-between mb-2">
              <h2 className="display italic text-lg leading-none">Allocation</h2>
              <span className="text-[10px] uppercase tracking-wider text-ink-faint">
                by type
              </span>
            </div>
            <AllocationChart data={allocation} baseCurrency={baseCurrency} />
          </div>
        </section>

        {/* PORTFOLIO HISTORY + CASH FLOW CALENDAR */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
          <div className="lg:col-span-2 card-surface rounded-2xl p-5">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="display italic text-xl leading-none">Portfolio History</h2>
              <span className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                by asset type · {baseCurrency}
              </span>
            </div>
            <PortfolioHistoryChart
              snapshots={monthlySnaps}
              filledMonths={filledMonths}
              assets={assets.map((a) => ({ id: a.id, name: a.name, type: a.type }))}
              baseCurrency={baseCurrency}
              usdToThb={usdToThb}
            />
          </div>
          <div className="card-surface rounded-2xl p-5">
            <CashflowCalendar
              items={projectedItems}
              baseCurrency={baseCurrency}
              currentMonth={todayIso.slice(0, 7)}
            />
          </div>
        </section>

        {/* TAX DEDUCTION TRACKER */}
        {taxTracker && (
          <section className="mb-6">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="display italic text-xl leading-none">Tax Deductions</h2>
              <span className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                RMF · SSF · PVD · {new Date().getFullYear()}
              </span>
            </div>
            <div className="card-surface rounded-2xl p-5">
              {/* Progress bar */}
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-xs text-ink-subtle font-mono">YTD invested</span>
                <span className="text-xs font-mono">
                  <span className={taxTracker.pct >= 80 ? "text-jade-bright" : ""}>
                    {fmt(taxTracker.ytdTotal)}
                  </span>
                  <span className="text-ink-faint">
                    {" "}/ {fmt(taxTracker.deductionCap)} {baseCurrency}
                  </span>
                </span>
              </div>
              <div className="h-2 rounded-full bg-paper-darker mb-5 overflow-hidden">
                <div
                  className={
                    "h-full rounded-full transition-all " +
                    (taxTracker.pct >= 100 ? "bg-jade-bright" : "bg-oxblood")
                  }
                  style={{ width: `${taxTracker.pct}%` }}
                />
              </div>
              {/* Stats grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm mb-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint mb-1">
                    Est. annual salary
                  </p>
                  <p className="font-mono">{fmt(taxTracker.annualSalary)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint mb-1">
                    Deduction cap (30% · 500K)
                  </p>
                  <p className="font-mono">{fmt(taxTracker.deductionCap)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint mb-1">
                    YTD RMF/SSF
                  </p>
                  <p className="font-mono text-jade-bright">+{fmt(taxTracker.ytdRmfSsf)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint mb-1">
                    YTD PVD (employee)
                  </p>
                  <p className="font-mono text-jade-bright">+{fmt(taxTracker.ytdPvd)}</p>
                </div>
              </div>
              {/* Recommendation */}
              {taxTracker.remaining > 0 && taxTracker.monthsLeft > 0 ? (
                <p className="text-xs text-ink-subtle border-t border-paper-border pt-3">
                  Remaining:{" "}
                  <span className="font-mono font-medium text-ink">
                    {fmt(taxTracker.remaining)} {baseCurrency}
                  </span>
                  {" "}— invest{" "}
                  <span className="font-mono font-medium text-oxblood-bright">
                    {fmt(taxTracker.suggestedMonthly)}/mo
                  </span>
                  {" "}over the next {taxTracker.monthsLeft} month
                  {taxTracker.monthsLeft !== 1 ? "s" : ""} to max out your deduction.
                </p>
              ) : taxTracker.remaining <= 0 ? (
                <p className="text-xs text-jade-bright border-t border-paper-border pt-3 font-medium">
                  Deduction cap reached — no more room this year.
                </p>
              ) : null}
            </div>
          </section>
        )}

        {/* NET WORTH MILESTONES */}
        {upcomingMilestones.length > 0 && (
          <section className="mb-6">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="display italic text-xl leading-none">Milestones</h2>
              <span className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                based on projection
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {upcomingMilestones.map(({ amount, month }) => {
                const [y, mo] = month.split("-").map(Number);
                const monthsAway =
                  (y - new Date().getFullYear()) * 12 +
                  (mo - (new Date().getMonth() + 1));
                const pct = Math.min(100, (total / amount) * 100);
                const label = new Date(month + "-01").toLocaleDateString("en-GB", {
                  month: "short",
                  year: "numeric",
                });
                return (
                  <div key={amount} className="card-surface rounded-2xl p-4">
                    <p className="text-[10px] uppercase tracking-wider text-ink-faint mb-1">
                      {baseCurrency === "USD"
                        ? amount >= 1_000_000
                          ? `$${(amount / 1_000_000).toFixed(1)}M`
                          : `$${(amount / 1_000).toFixed(0)}K`
                        : amount >= 1_000_000
                          ? `฿${(amount / 1_000_000).toFixed(0)}M`
                          : `฿${(amount / 1_000).toFixed(0)}K`}
                    </p>
                    <p className="metric text-2xl">{label}</p>
                    <p className="text-xs text-ink-faint mt-0.5 font-mono">
                      {monthsAway} mo away
                    </p>
                    <div className="h-1 rounded-full bg-paper-darker mt-3 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-oxblood"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-ink-faint mt-1 font-mono">
                      {pct.toFixed(0)}% there
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* GOALS */}
        <section className="mb-6">
          <div className="card-surface rounded-2xl p-5">
            <GoalTracker
              workspaceId={active.id}
              goals={goals}
              assets={assetSummaries}
              currentNetworth={total}
              baseCurrency={baseCurrency}
              avgMonthlySavings={avgMonthlySavings}
              savedFor={savedFor}
            />
          </div>
        </section>

        {/* HOLDINGS */}
        <section>
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="display italic text-xl leading-none">Holdings</h2>
            <span className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
              {assets.length} assets
            </span>
          </div>
          <div className="card-surface rounded-2xl overflow-hidden">
            <AssetTable
              workspaceId={active.id}
              baseCurrency={baseCurrency}
              usdToThb={usdToThb}
              assets={assets}
            />
          </div>
        </section>
      </main>
    </AppShell>
  );
}

function fmt(n: number) {
  return Math.round(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

// As large as `max`, or smaller when the card is too narrow for the number.
// The box around it must be a container (@container).
const fitText = (text: string, max: string) => ({ fontSize: `min(${max}, ${(100 / (text.length * 0.68)).toFixed(1)}cqw)` });

function PillCard({
  label,
  sub,
  value,
  unit,
  tone,
}: {
  label: string;
  sub: string;
  value: string;
  unit: string;
  tone?: "jade" | "oxblood";
}) {
  const toneCls =
    tone === "jade"
      ? "text-jade-bright"
      : tone === "oxblood"
        ? "text-oxblood-bright"
        : "";
  return (
    <div className="card-surface rounded-2xl p-5 flex flex-col justify-between min-h-[180px]">
      <div>
        <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
          {label}
        </p>
        <p className="text-[11px] text-ink-subtle mt-1 italic">{sub}</p>
      </div>
      <div className="mt-3 @container">
        <p className={"metric " + toneCls} style={fitText(value, "1.875rem")}>
          {value}
        </p>
        <p className="text-xs text-ink-faint mt-2 font-mono">{unit}</p>
      </div>
    </div>
  );
}
