import { Suspense } from "react";
import Link from "next/link";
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
import { PaidDebt } from "@/components/paid-debt";
import { TodoList, TodoListLoading } from "@/components/todo-list";
import { PhoneFold } from "@/components/phone-fold";
import { AtAGlance } from "@/components/at-a-glance";
import { outOfDate } from "@/lib/marriage-plan";
import { actualWorth, cashByMonth, owedAt } from "@/lib/actual-worth";
import { monthsKept } from "@/lib/month-kept";
import { daysToYearEnd, yearEndText } from "@/lib/brief";
import { LateMonthNote } from "@/components/late-month-note";
import { settledDay } from "@/lib/late-month";
import { YEARS_AHEAD, firstSooner, milestones, movedToToday } from "@/lib/milestones";
import { loadRestart } from "@/lib/plan-restart-load";
import { loadSpendingDays } from "@/lib/late-month-load";
import { DashboardCharts } from "@/components/dashboard-charts";
import type { SavedBudget } from "@/components/projection-table";
import { valueInBase, convertCurrency, formatMoney } from "@/lib/money";
import { loadTaxFunds } from "@/lib/tax-funds-load";
import { loadProjectionConfig } from "@/app/actions/projection";
import { project, projectMarriage, isMarriageConfig, type MonthRow } from "@/lib/projection";
import { aggregateMonthly } from "@/lib/tx-rules";
import { GoalTracker, type Goal, type AssetSummary } from "@/components/goal-tracker";
import { PortfolioHistoryChart } from "@/components/portfolio-history-chart";
import { CashflowCalendar } from "@/components/cashflow-calendar";
import { payDate, weekdaysFromEnd } from "@/lib/cash-ahead";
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

  const { data: workspaces, error: workspacesError } = await supabase
    .from("workspaces")
    .select("id, name, base_currency, usd_to_thb")
    .order("name");
  if (workspacesError) throw new Error(`Could not load your workspaces: ${workspacesError.message}`);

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

  const { data: assetsData, error: assetsDataError } = await supabase
    .from("assets")
    .select("id, name, type, symbol, price_source, units, price_per_unit, manual_value, cost_basis, currency, notes")
    .eq("workspace_id", active.id)
    .order("type")
    .order("name");
  if (assetsDataError) throw new Error(`Could not load your holdings: ${assetsDataError.message}`);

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

  const { data: budgetRows, error: budgetRowsError } = await supabase
    .from("monthly_budgets")
    .select("month, income_budget, expense_budget, net_save_budget, total_networth_budget, expense_lines")
    .eq("workspace_id", active.id)
    .order("month");
  if (budgetRowsError) throw new Error(`Could not load your budget: ${budgetRowsError.message}`);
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
  const { data: massRows, error: massRowsError } = await supabase
    .from("monthly_asset_snapshots")
    .select("month, asset_id, value, currency")
    .eq("workspace_id", active.id)
    .order("month");
  if (massRowsError) throw new Error(`Could not load your monthly values: ${massRowsError.message}`);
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

  // Same total as Debt & Equity: every active debt's balance.
  const { data: debtRows, error: debtRowsError } = await supabase
    .from("debts")
    .select("balance")
    .eq("workspace_id", active.id)
    .eq("is_active", true);
  if (debtRowsError) throw new Error(`Could not load your debts: ${debtRowsError.message}`);
  const owed = (debtRows ?? []).reduce((s, d) => s + Number(d.balance), 0);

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

  // The day in Thailand: before 7am there, UTC is still on yesterday.
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const currentMonthKey = todayIso.slice(0, 7);
  const chartRows = withPastYear(rows, currentMonthKey);
  // Marriage's plan counts the home after its loan, so the real line does too.
  const afterDebts = isMarriageConfig(config);
  const actualNetworth = actualWorth({
    months: chartRows.map((r) => r.month),
    current: currentMonthKey,
    today: total,
    saved: investmentByMonth,
    daily: dailyByMonth,
    cash: cashByMonth(monthly),
  }).map((w) => (afterDebts ? { ...w, total: w.total - owedAt(w.month, owed, monthly) } : w));
  const planNow = rows.find((r) => r.month === currentMonthKey)?.total_networth;
  const planReal = afterDebts ? total - owed : total;
  const planDrifted = planNow != null && outOfDate(planNow, planReal);

  // The answers shown on a phone while the charts are folded.
  const spentNow = monthly.find((m) => m.month === currentMonthKey)?.expense ?? 0;
  const budgetNow = savedBudgets.find((b) => b.month === currentMonthKey)?.expense_budget ?? 0;
  const spendingAnswer = `${fmt(spentNow)} spent this month${budgetNow > 0 ? ` of ${fmt(budgetNow)} budgeted` : ""}`;
  const allocationAnswer = [...allocation]
    .filter((a) => a.value > 0)
    .sort((a, b) => b.value - a.value)
    .map((a) => `${a.type} ${Math.round((a.value / total) * 100)}%`)
    .join(", ");
  const firstSaved = [...investmentByMonth.keys()].sort()[0];
  const historyAnswer =
    firstSaved && firstSaved < currentMonthKey
      ? `${fmt(investmentByMonth.get(firstSaved)!)} in ${new Date(`${firstSaved}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })}, ${fmt(total)} now`
      : undefined;

  // Tax funds really bought this year (personal workspace only)
  const taxYear = Number(todayIso.slice(0, 4));
  const taxFunds = isMarriageConfig(config) ? null : await loadTaxFunds(supabase, taxYear);

  // Net worth milestones — find upcoming round-number targets from the forecast
  const nwSteps =
    baseCurrency === "USD"
      ? [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000]
      : [1_000_000, 3_000_000, 5_000_000, 10_000_000, 15_000_000, 20_000_000, 30_000_000];
  // A drifted plan would date these from money that isn't there, so they start
  // from what is owned now instead.
  const restart = planDrifted && !afterDebts ? await loadRestart(supabase, { pay: null, invest: null }) : null;
  const fresh = restart && restart.workspaceId === active.id ? restart.next : null;
  const upcomingMilestones = milestones(
    fresh ? project({ ...fresh, months: YEARS_AHEAD * 12 }) : planDrifted ? movedToToday(rows, currentMonthKey, planReal) : rows,
    nwSteps,
    planReal
  );
  const noFund = fresh && restart?.nextWithFund ? restart : null;
  const withFund = noFund?.nextWithFund && firstSooner(upcomingMilestones, project({ ...noFund.nextWithFund, months: YEARS_AHEAD * 12 }));
  const raise = fresh ? fresh.income.salary_annual_raise_pct * 100 : 0;
  const milestoneNote = fresh
    ? `From what you own today, with your usual pay${raise > 0 ? `, a ${fmt(raise)}% raise each January` : ""} and your saved budget. Spending more than the budget pushes these back.`
    : planDrifted
      ? "From what you own today, growing as your saved plan does."
      : null;

  // Change since last month's snapshot. Only shown when that snapshot covers
  // every holding; a partial one would look like a huge jump.
  const prevMonthKey = new Date(Date.UTC(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)) - 2, 1))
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
  const { data: goalsData, error: goalsDataError } = await supabase
    .from("goals")
    .select("id, name, description, target_amount, target_date, asset_id")
    .eq("workspace_id", active.id)
    .order("created_at");
  if (goalsDataError) throw new Error(`Could not load your goals: ${goalsDataError.message}`);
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
      today: todayIso,
    }).goals.map((g) => [g.goal.id, g.saved])
  );

  // Average kept a month (last 12 full months with income)
  const { leftOut } = settledDay(await loadSpendingDays(supabase, [active.id], todayIso), todayIso);
  const keptMonths = monthsKept(monthly, currentMonthKey, leftOut).slice(-12);
  const avgMonthlySavings =
    keptMonths.length > 0 ? keptMonths.reduce((s, m) => s + m.kept, 0) / keptMonths.length : 0;

  // Cash flow card — monthly bills and income projected from the last 90 days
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
  const projectedItems = projectRecurring(recentTxs, todayIso, (dates, month) => {
    const fromEnd = weekdaysFromEnd(dates);
    return fromEnd == null ? null : payDate(month, { day: 1, fromEnd });
  });

  // Current month metrics
  const currentMonth = currentMonthKey;
  const thisMonth = monthly.find((a) => a.month === currentMonth);
  const thisIncome = thisMonth?.earned_income ?? 0;
  const thisMovedIn = thisMonth?.moved_in ?? 0;
  const thisMovedOut = thisMonth?.moved_out ?? 0;
  const thisExpense = thisMonth?.expense ?? 0;
  const thisNet = thisMonth?.net ?? 0;

  const dateString = new Date().toLocaleDateString("en-GB", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const monthLabel = new Date().toLocaleDateString("en-GB", {
    timeZone: "Asia/Bangkok",
    month: "long",
    year: "numeric",
  });

  const yearEnd = daysToYearEnd(todayIso);
  const hasAside = !!taxFunds || upcomingMilestones.length > 0;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-4 pb-3 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex items-baseline gap-4 mb-1 md:mb-2">
          <span className="text-[11px] uppercase tracking-[0.2em] text-ink-faint font-mono">
            {dateString}
          </span>
          <span className="text-[11px] uppercase tracking-[0.2em] text-ink-faint font-mono">
            Dashboard
          </span>
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-2xl md:text-5xl leading-[1.05]">
            Net Worth, <span className="text-oxblood">{active.name.toLowerCase()}</span>
          </h1>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 sm:gap-3 md:flex-nowrap md:gap-4 md:pb-1">
            <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
            <RefreshButton workspaceId={active.id} />
            <FxEditor workspaceId={active.id} initial={usdToThb} />
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto stagger">
        {/* TOP ROW: Hero NW card + 3 monthly metric cards */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-3 sm:gap-5 mb-4 sm:mb-6">
          <div className="xl:col-span-5 card-hero rounded-2xl p-4 sm:p-6 flex flex-col justify-between sm:min-h-[180px]">
            <div className="flex items-center justify-between">
              <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                Total net worth · {active.name}
              </p>
              <span className="hidden sm:inline text-[10px] uppercase tracking-[0.18em] font-mono text-ink-faint">
                {dateString.split(" ").slice(0, 2).join(" ")}
              </span>
            </div>
            <div className="mt-2 @container">
              <p className="metric" style={fitText(fmt(total), "3.75rem")}>
                {fmt(total)}
              </p>
              <p className="text-xs text-ink-subtle mt-2 font-mono">
                {baseCurrency}
                {owed > 0 && " before debts"}
              </p>
              {owed > 0 && (
                <Link href={`/debt?ws=${active.id}`} className="block text-sm mt-1 hover:underline">
                  <span className="font-mono">{fmt(total - owed)}</span> after{" "}
                  <span className="font-mono">{fmt(owed)}</span> of debts
                </Link>
              )}
              {owed > 0 && (
                <Suspense>
                  <PaidDebt workspaceId={active.id} />
                </Suspense>
              )}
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
              {nwChangeAmt != null && nwChangePct != null && Math.round(nwChangeAmt) === 0 ? (
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-ink-faint">vs last month</p>
                  <p className="font-mono text-base mt-0.5">No change</p>
                </div>
              ) : nwChangePct != null ? (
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

          <div className="xl:col-span-7 grid grid-cols-3 gap-x-3 gap-y-2 sm:gap-5">
            {/* On a phone the month and the moved money are said once, not in each narrow card. */}
            <p className="sm:hidden col-span-full text-xs text-ink-subtle">{`${monthLabel}, ${baseCurrency}`}</p>
            <PillCard
              label={`${monthLabel}`}
              sub="Income"
              value={thisIncome > 0 ? `+${fmt(thisIncome)}` : "—"}
              unit={baseCurrency}
              tone={thisIncome > 0 ? "jade" : undefined}
              note={thisMovedIn > 0 ? `+${fmt(thisMovedIn)} moved in, loans included` : undefined}
            />
            <PillCard
              label={`${monthLabel}`}
              sub="Expenses"
              value={thisExpense > 0 ? `−${fmt(thisExpense)}` : "—"}
              unit={baseCurrency}
              tone={thisExpense > 0 ? "oxblood" : undefined}
              note={thisMovedOut > 0 ? `−${fmt(thisMovedOut)} moved out` : undefined}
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
            {(thisMovedIn > 0 || thisMovedOut > 0) && (
              <p className="sm:hidden col-span-full text-xs text-ink-subtle">
                {[
                  thisMovedIn > 0 && `+${fmt(thisMovedIn)} moved in, loans included`,
                  thisMovedOut > 0 && `−${fmt(thisMovedOut)} moved out`,
                ]
                  .filter(Boolean)
                  .join("; ")}
              </p>
            )}
          </div>
        </section>

        <Suspense fallback={<TodoListLoading />}>
          <TodoList limit={5} />
        </Suspense>

        <Suspense fallback={<p className="text-sm text-ink-subtle mb-6">Working out the answers…</p>}>
          <LateMonthNote today={todayIso} />
          <AtAGlance />
        </Suspense>

        {/* MIDDLE ROW: Charts (2/3) + Allocation and cash flow (1/3) */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
          <div className="lg:col-span-2">
            {planDrifted && (
              <p className="text-sm mb-3">
                {`Your plan says ${fmt(planNow)} ${baseCurrency}${afterDebts ? " after debts" : ""} by the end of this month, and you own ${fmt(planReal)}${afterDebts || owed <= 0 ? "" : " before debts"}. `}
                {noFund && (
                  <>
                    If you have a provident fund,{" "}
                    <Link href="/balances" className="underline hover:text-ink">
                      add it first
                    </Link>
                    .{" "}
                  </>
                )}
                <Link href={afterDebts ? `/projection?ws=${active.id}` : "/plan-restart"} className="underline hover:text-ink">
                  {afterDebts ? "Bring it up to date" : "Restart it from today"}
                </Link>
              </p>
            )}
            <PhoneFold title="Net worth and spending charts" answer={spendingAnswer}>
            <DashboardCharts
              chartTitle={afterDebts ? "Net worth after debts, planned and actual" : undefined}
              rows={chartRows}
              actuals={actuals}
              savedBudgets={savedBudgets}
              actualNetworth={actualNetworth}
            />
            </PhoneFold>
          </div>
          <div className="space-y-5">
            <PhoneFold title="Allocation" answer={allocationAnswer}>
            <div className="card-surface rounded-2xl p-5">
              <div className="flex items-baseline justify-between mb-2">
                <h2 className="display italic text-lg leading-none">Allocation</h2>
                <span className="text-[10px] uppercase tracking-wider text-ink-faint">
                  by type
                </span>
              </div>
              <AllocationChart data={allocation} baseCurrency={baseCurrency} />
            </div>
            </PhoneFold>
            <div className="card-surface rounded-2xl p-5">
              <CashflowCalendar
                items={projectedItems}
                baseCurrency={baseCurrency}
                currentMonth={todayIso.slice(0, 7)}
              />
            </div>
          </div>
        </section>

        {/* PORTFOLIO HISTORY AND GOALS + TAX FUNDS AND MILESTONES */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
          <div className={(hasAside ? "lg:col-span-2" : "lg:col-span-3") + " space-y-5"}>
            <PhoneFold title="Portfolio history" answer={historyAnswer}>
            <div className="card-surface rounded-2xl p-5">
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
            </PhoneFold>
            <div className="card-surface rounded-2xl p-5">
              <GoalTracker
                workspaceId={active.id}
                goals={goals}
                assets={assetSummaries}
                currentNetworth={total - owed}
                baseCurrency={baseCurrency}
                avgMonthlySavings={avgMonthlySavings}
                savedFor={savedFor}
              />
            </div>
          </div>
          {hasAside && (
          <div className="space-y-5">
        {/* TAX DEDUCTION TRACKER */}
        {taxFunds && (
          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="display italic text-xl leading-none">Tax funds {taxYear}</h2>
              <Link href="/tax-funds" className="text-xs underline text-ink-subtle hover:text-ink">
                See the orders
              </Link>
            </div>
            <div className="card-surface rounded-2xl p-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-5">
                {taxFunds.groups.map((g) => {
                  const bought = g.named + g.maybe;
                  return (
                    <div key={g.group}>
                      <div className="flex items-baseline justify-between gap-3 mb-2 text-xs">
                        <span className="text-ink-subtle">
                          {g.group === "esg" ? "Thai ESG" : "RMF"} bought
                        </span>
                        <span className="font-mono">
                          {fmt(bought)}
                          {g.limit != null && (
                            <span className="text-ink-faint">
                              {" "}/ {fmt(g.limit)} THB
                            </span>
                          )}
                        </span>
                      </div>
                      {g.limit != null && (
                        <div className="h-2 rounded-full bg-paper-darker overflow-hidden">
                          <div
                            className={"h-full rounded-full " + (bought >= g.limit ? "bg-jade-bright" : "bg-oxblood")}
                            style={{ width: `${Math.min(100, (bought / g.limit) * 100)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-ink-subtle border-t border-paper-border pt-3 mt-5">
                {yearEnd != null && `${yearEndText(yearEnd)} `}
                Orders saved this year against the yearly limits. Each limit is also held to 30% of taxable
                income, and the RMF one is shared with your provident fund, so the real room can be smaller.
              </p>
            </div>
          </section>
        )}

        {/* NET WORTH MILESTONES */}
        {upcomingMilestones.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="display italic text-xl leading-none">Milestones</h2>
              <span className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                {planDrifted ? "from today" : "based on projection"}
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-2 gap-4">
              {upcomingMilestones.map(({ amount, month }) => {
                const [y, mo] = (month ?? currentMonthKey).split("-").map(Number);
                const monthsAway =
                  (y - Number(todayIso.slice(0, 4))) * 12 +
                  (mo - Number(todayIso.slice(5, 7)));
                const pct = Math.min(100, Math.max(0, (planReal / amount) * 100));
                const label = month
                  ? new Date(month + "-01").toLocaleDateString("en-GB", { month: "short", year: "numeric" })
                  : "Later";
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
                      {month === null ? (fresh ? `more than ${YEARS_AHEAD} years away` : "after your plan ends") : monthsAway > 0 ? `${monthsAway} mo away` : monthsAway === 0 ? "this month" : "planned, not reached"}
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
            {milestoneNote && <p className="text-xs text-ink-subtle mt-3">{milestoneNote}</p>}
            {withFund && (
              <p className="text-xs text-ink-subtle mt-2">
                {`This leaves out the ${fmt(noFund?.fundMissing ?? 0)} a month your saved plan puts into a provident fund. If you have one, ${fmt(withFund.amount)} comes by ${new Date(`${withFund.month}-01`).toLocaleDateString("en-GB", { month: "short", year: "numeric" })} instead. `}
                <Link href="/balances" className="underline hover:text-ink">
                  Add its balance
                </Link>
              </p>
            )}
            {!planDrifted && upcomingMilestones.some((m) => m.month !== null && m.month < currentMonthKey) && (
              <p className="text-xs text-ink-subtle mt-3">
                Your projection has drifted from what you own.{" "}
                <Link
                  href={isMarriageConfig(config) ? `/projection?ws=${active.id}` : "/plan-restart"}
                  className="underline hover:text-ink"
                >
                  {isMarriageConfig(config) ? "Update it on Projection" : "Restart it from today"}
                </Link>
              </p>
            )}
          </section>
        )}
          </div>
          )}
        </section>

        {/* HOLDINGS */}
        {/* Closed to keep the page short; open when there is nothing yet, so Add is in sight. */}
        <details open={assets.length === 0}>
          <summary className="card-surface rounded-2xl p-5 cursor-pointer">
            <h2 className="display italic text-xl leading-none inline ml-1">Holdings</h2>
            <span className="text-xs text-ink-subtle ml-3">
              {assets.length} {assets.length === 1 ? "asset" : "assets"}, {fmt(total)} {baseCurrency}. Open to add or edit.
            </span>
          </summary>
          <div className="card-surface rounded-2xl overflow-hidden mt-3">
            <AssetTable
              workspaceId={active.id}
              baseCurrency={baseCurrency}
              usdToThb={usdToThb}
              assets={assets}
            />
          </div>
        </details>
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
  note,
}: {
  label: string;
  sub: string;
  value: string;
  unit: string;
  tone?: "jade" | "oxblood";
  note?: string;
}) {
  const toneCls =
    tone === "jade"
      ? "text-jade-bright"
      : tone === "oxblood"
        ? "text-oxblood-bright"
        : "";
  return (
    <div className="card-surface rounded-2xl p-3 sm:p-5 sm:min-h-[180px]">
      <div>
        <p className="hidden sm:block text-[10px] uppercase tracking-[0.2em] text-ink-faint">
          {label}
        </p>
        <p className="text-[11px] text-ink-subtle sm:mt-1 italic">{sub}</p>
      </div>
      {/* Sized as if at least 8 characters, so a small amount never dwarfs the ones beside it. */}
      <div className="mt-1 sm:mt-3 @container">
        <p className={"metric " + toneCls} style={fitText(value.padEnd(8), "1.875rem")}>
          {value}
        </p>
        <p className="hidden sm:block text-xs text-ink-faint mt-2 font-mono">{unit}</p>
        {note && <p className="hidden sm:block text-xs text-ink-subtle mt-1">{note}</p>}
      </div>
    </div>
  );
}
