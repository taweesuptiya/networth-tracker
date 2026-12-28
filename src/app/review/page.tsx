import { redirect } from "next/navigation";
import Link from "next/link";
import { monthMoves } from "@/lib/tracking-change";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { actualWorth, cashByMonth, owedAt } from "@/lib/actual-worth";
import { keptRate, monthsKept } from "@/lib/month-kept";
import { settledDay } from "@/lib/late-month";
import { loadSpendingDays } from "@/lib/late-month-load";
import { fillSnapshotGaps } from "@/lib/snapshot-gaps";
import { FirstRows } from "@/components/first-rows";
import { PhoneFold } from "@/components/phone-fold";
import { AppShell } from "@/components/app-shell";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { BackfillButton } from "@/components/backfill-button";
import { aggregateMonthly } from "@/lib/tx-rules";
import { loadProjectionConfig } from "@/app/actions/projection";
import { project } from "@/lib/projection";
import { valueInBase } from "@/lib/money";

const fmt = (n: number) =>
  Math.round(n).toLocaleString("en-US", { maximumFractionDigits: 0 });

const monthLabel = (m: string) =>
  new Date(m + "-01").toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });

function monthRange(m: string): { from: string; to: string } {
  const [y, mo] = m.split("-").map(Number);
  const lastDay = new Date(y, mo, 0).getDate();
  return {
    from: `${y}-${String(mo).padStart(2, "0")}-01`,
    to: `${y}-${String(mo).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
  };
}

export default async function ReviewPage({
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
  const baseCurrency = active.base_currency;
  const usdToThb = Number(active.usd_to_thb ?? 32.33);

  // Aggregate transactions per month (excludes transfers/cc_payments, nets reimbursements)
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

  // Saved budgets per month
  const { data: budgetRows, error: budgetRowsError } = await supabase
    .from("monthly_budgets")
    .select("month, income_budget, expense_budget, net_save_budget, total_networth_budget, expense_lines")
    .eq("workspace_id", active.id);
  if (budgetRowsError) throw new Error(`Could not load your budget: ${budgetRowsError.message}`);
  const budgetMap = new Map(
    (budgetRows ?? []).map((b) => [
      String(b.month).slice(0, 7),
      {
        income: Number(b.income_budget),
        expense: Number(b.expense_budget),
        net_save: Number(b.net_save_budget),
        total_nw: Number(b.total_networth_budget),
        lines: (b.expense_lines ?? []) as { label: string; amount: number }[],
      },
    ])
  );

  // Projection forecast per month for the same months (for forecast comparison + asset change estimates)
  const config = await loadProjectionConfig(active.id);
  const { isMarriageConfig, projectMarriage } = await import("@/lib/projection");
  const forecastRows = isMarriageConfig(config)
    ? projectMarriage(config).map((r) => ({
        month: r.month,
        total_income: r.total_income,
        expenses: r.expenses,
        expense_breakdown: r.expense_breakdown,
        net_cash_save: r.net_cash_save,
        total_networth: r.total_networth,
      }))
    : project(config).map((r) => ({
        month: r.month,
        total_income: r.total_income,
        expenses: r.expenses,
        expense_breakdown: r.expense_breakdown,
        net_cash_save: r.net_cash_save,
        total_networth: r.total_networth,
      }));
  const forecastMap = new Map(forecastRows.map((r) => [r.month, r]));

  // Net worth snapshots — first/last per month for delta
  // Paged: one daily row per workspace passes the 1000-row cap in under 3 years.
  const snapshotRows = await fetchAllRows((from, to) =>
    supabase
      .from("networth_snapshots")
      .select("recorded_at, total_value")
      .eq("workspace_id", active.id)
      .order("recorded_at")
      .order("id")
      .range(from, to)
  );
  const monthSnapshots = new Map<string, { first: number; last: number }>();
  for (const s of snapshotRows ?? []) {
    const m = String(s.recorded_at).slice(0, 7);
    const v = Number(s.total_value);
    const cur = monthSnapshots.get(m);
    if (!cur) monthSnapshots.set(m, { first: v, last: v });
    else cur.last = v;
  }

  const moves = monthMoves(
    (snapshotRows ?? []).map((s) => ({ recorded_at: String(s.recorded_at), total_value: Number(s.total_value) }))
  );

  // Per-asset monthly snapshots — sum to get a precise per-month investment total
  const { data: massRows, error: massRowsError } = await supabase
    .from("monthly_asset_snapshots")
    .select("month, asset_id, value, currency")
    .order("month")
    .eq("workspace_id", active.id);
  if (massRowsError) throw new Error(`Could not load your monthly values: ${massRowsError.message}`);
  const investmentByMonth = new Map<string, number>();
  const { rows: monthlySnaps } = fillSnapshotGaps(
    (massRows ?? []).map((r) => ({
      month: String(r.month),
      asset_id: String(r.asset_id),
      value: Number(r.value),
      currency: String(r.currency),
    }))
  );
  for (const r of monthlySnaps) {
    const m = r.month.slice(0, 7);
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

  // Current assets — for "today" baseline reference
  const { data: assetsData, error: assetsDataError } = await supabase
    .from("assets")
    .select("name, type, units, price_per_unit, manual_value, currency")
    .eq("workspace_id", active.id);
  if (assetsDataError) throw new Error(`Could not load your holdings: ${assetsDataError.message}`);
  const currentTotal = (assetsData ?? []).reduce(
    (s, a) => s + valueInBase(a, baseCurrency, usdToThb),
    0
  );

  // Months with records or a saved budget, newest first. Budgets are saved well
  // ahead, and a month that hasn't begun has nothing to review.
  const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date()).slice(0, 7);
  const allMonths = new Set<string>();
  for (const m of monthly) allMonths.add(m.month);
  for (const m of budgetMap.keys()) allMonths.add(m);
  const months = Array.from(allMonths).filter((m) => m <= thisMonth).sort().reverse();

  // Spending pattern alerts — flag months with expense > 1.25× rolling 3-month average
  const monthlyByKey = new Map(monthly.map((x) => [x.month, x]));
  const spendingAlerts = new Map<string, boolean>();
  // also track which category spiked
  const spendingAlertCategory = new Map<string, string | null>();
  {
    const monthsAscForAlert = [...months].sort();
    for (let i = 0; i < monthsAscForAlert.length; i++) {
      const m = monthsAscForAlert[i];
      const actual = monthlyByKey.get(m);
      if (!actual || actual.expense === 0) continue;
      const prevSlice = monthsAscForAlert
        .slice(Math.max(0, i - 3), i)
        .map((pm) => monthlyByKey.get(pm)?.expense ?? 0)
        .filter((e) => e > 0);
      if (prevSlice.length < 2) continue;
      const avg = prevSlice.reduce((s, e) => s + e, 0) / prevSlice.length;
      if (avg > 0 && actual.expense > avg * 1.25) {
        spendingAlerts.set(m, true);
        // Find which category contributed most to the spike
        const prevCatAvg = new Map<string, number>();
        const prevMonths = monthsAscForAlert.slice(Math.max(0, i - 3), i);
        for (const pm of prevMonths) {
          const pa = monthlyByKey.get(pm);
          if (!pa) continue;
          for (const [cat, v] of pa.expense_by_category) {
            prevCatAvg.set(cat, (prevCatAvg.get(cat) ?? 0) + v / prevMonths.length);
          }
        }
        let topCat: string | null = null;
        let topDelta = 0;
        for (const [cat, v] of actual.expense_by_category) {
          const delta = v - (prevCatAvg.get(cat) ?? 0);
          if (delta > topDelta) { topDelta = delta; topCat = cat; }
        }
        spendingAlertCategory.set(m, topCat);
      }
    }
  }

  // Savings rate summary — last 12 full months with income data
  const firstDay = `${thisMonth}-01`;
  const { leftOut } = settledDay(await loadSpendingDays(supabase, [active.id], firstDay), firstDay);
  const keptMonths = monthsKept(monthly, thisMonth, leftOut);
  const savingsRateByMonth = new Map(keptMonths.map((k) => [k.month, k.rate]));
  const last12 = [...keptMonths].sort((a, b) => b.month.localeCompare(a.month)).slice(0, 12);
  const avgSavingsRate = keptRate(last12);
  const last12WithRate = last12.flatMap((k) => (k.rate == null ? [] : [{ month: k.month, rate: k.rate }]));
  const bestEntry = last12WithRate.reduce<{ month: string; rate: number } | null>(
    (best, r) => (best === null || r.rate > best.rate ? r : best),
    null
  );
  const worstEntry = last12WithRate.reduce<{ month: string; rate: number } | null>(
    (worst, r) => (worst === null || r.rate < worst.rate ? r : worst),
    null
  );

  const currentMonth = thisMonth;

  // The same month-end rule as the dashboard. Marriage's plan counts the home
  // after its loan, so its real figure is taken after debts too.
  const afterDebts = isMarriageConfig(config);
  const dailyByMonth = new Map([...monthSnapshots].map(([m, v]) => [m, v.last]));
  const actualNwByMonth = new Map(
    actualWorth({
      months,
      current: currentMonth,
      today: currentTotal,
      saved: investmentByMonth,
      daily: dailyByMonth,
      cash: cashByMonth(monthly),
    }).map((w) => [w.month, w.total - (afterDebts ? owedAt(w.month, owed, monthly) : 0)])
  );

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex items-baseline gap-4 mb-2">
          <span className="text-[11px] uppercase tracking-[0.2em] text-ink-faint font-mono">
            Monthly Review
          </span>
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">
            How the months <span className="italic text-oxblood">moved</span>.
          </h1>
          <div className="flex items-center gap-3 md:pb-1">
            <Link href={`/year?ws=${active.id}`} className="text-xs underline text-ink-subtle hover:text-ink">
              The year
            </Link>
            <Link href="/people" className="text-xs underline text-ink-subtle hover:text-ink">
              By person
            </Link>
            <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
            <span className="text-xs text-ink-faint font-mono">
              today: {fmt(currentTotal)} {baseCurrency} before debts
            </span>
          </div>
        </div>
        <p className="text-sm text-ink-subtle mt-4 max-w-2xl">
          Each card connects one month&apos;s spending to the asset balance change. Click any
          category or merchant to drill into the underlying transactions.
        </p>
        <div className="mt-4">
          <BackfillButton workspaceId={active.id} />
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-10 max-w-6xl w-full mx-auto stagger">
        {avgSavingsRate !== null && (
          <div className="border border-paper-border rounded-lg p-5 mb-10 grid grid-cols-2 md:grid-cols-4 gap-5">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-1">
                Savings rate, 12 months
              </p>
              <p
                className={
                  "metric text-2xl " +
                  (avgSavingsRate >= 0.2
                    ? "text-jade-bright"
                    : avgSavingsRate >= 0
                      ? "text-ink"
                      : "text-oxblood-bright")
                }
              >
                {(avgSavingsRate * 100).toFixed(1)}%
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-1">
                Best month
              </p>
              <p className="metric text-2xl text-jade-bright">
                {bestEntry ? `${(bestEntry.rate * 100).toFixed(1)}%` : "—"}
              </p>
              {bestEntry && (
                <p className="text-xs text-ink-faint mt-0.5">{monthLabel(bestEntry.month)}</p>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-1">
                Worst month
              </p>
              <p className="metric text-2xl text-oxblood-bright">
                {worstEntry ? `${(worstEntry.rate * 100).toFixed(1)}%` : "—"}
              </p>
              {worstEntry && (
                <p className="text-xs text-ink-faint mt-0.5">
                  {monthLabel(worstEntry.month)}
                </p>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-1">
                Months tracked
              </p>
              <p className="metric text-2xl">{last12.length}</p>
            </div>
            <p className="col-span-full text-xs text-ink-subtle">
              Full months only: everything kept, out of everything earned. A month with little pay saved has no rate of its own. Where pay is the main income, money moved in (loans included) doesn&apos;t count as saved.
              {leftOut.length > 0 && ` ${[...leftOut].reverse().map(monthLabel).join(" and ")} ${leftOut.length > 1 ? "are" : "is"} left out until the statements are in.`}
            </p>
          </div>
        )}

        {months.length === 0 ? (
          <p className="text-ink-subtle">
            No transactions or budget yet. Upload a statement to start.
          </p>
        ) : (
          <FirstRows kind="items" total={months.length}>
          {months.map((m) => {
            const actual = monthlyByKey.get(m);
            const budget = budgetMap.get(m);
            const forecast = forecastMap.get(m);
            const snap = monthSnapshots.get(m);

            const earnedIncome = actual?.earned_income ?? 0;
            const movedIn = actual?.moved_in ?? 0;
            const actualExpense = actual?.expense ?? 0;
            const movedOut = actual?.moved_out ?? 0;
            const actualNet = actual?.net ?? 0; // earned + moved in - spent - moved out
            const savedRate = savingsRateByMonth.get(m);

            const budgetIncome = budget?.income ?? forecast?.total_income ?? 0;
            const budgetExpense = budget?.expense ?? forecast?.expenses ?? 0;
            const budgetNet = budget?.net_save ?? forecast?.net_cash_save ?? 0;

            // Top expense categories for the month
            const topCats = actual
              ? Array.from(actual.expense_by_category.entries())
                  .filter(([, v]) => v > 0)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 5)
              : [];
            const totalCatSpend = topCats.reduce((s, [, v]) => s + v, 0);

            // Investment value (sum of per-asset month-end snapshots) — precise when backfilled
            const investmentEnd = investmentByMonth.get(m);
            const prevMonthIdx = months.indexOf(m) + 1; // months sorted desc; previous month is later in array
            const prevM = months[prevMonthIdx];
            const investmentStart = prevM ? investmentByMonth.get(prevM) : undefined;
            const investmentChange =
              investmentEnd != null && investmentStart != null
                ? investmentEnd - investmentStart
                : null;

            // Asset balance changes
            const move = moves.get(m);
            const nwChange = move ? move.moved : null;
            const savingChange = actualNet;
            // Prefer precise investment change when available; fall back to derived value
            const otherAssetChange =
              investmentChange != null
                ? investmentChange
                : nwChange != null
                  ? nwChange - savingChange
                  : null;

            const { from, to } = monthRange(m);
            const txParams = (extra: Record<string, string>) => {
              const p = new URLSearchParams({ ws: active.id, from, to, ...extra });
              return `/transactions?${p.toString()}`;
            };

            return (
              <article
                key={m}
                className="rule-bottom pb-10 mb-10 grid grid-cols-1 md:grid-cols-12 gap-x-8 gap-y-6"
              >
                {/* Month label + headline */}
                <div className="md:col-span-3">
                  <div className="flex items-baseline gap-2 mb-2">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                      {monthLabel(m)}
                    </p>
                    {spendingAlerts.get(m) && (
                      <span
                        className="text-[9px] uppercase tracking-wider text-oxblood border border-oxblood/50 rounded px-1 py-0.5"
                        title={
                          spendingAlertCategory.get(m)
                            ? `Spending 25%+ above avg · spike: ${spendingAlertCategory.get(m)}`
                            : "Spending was more than 25% above the previous 3-month average"
                        }
                      >
                        ↑ {spendingAlertCategory.get(m) ?? "high spend"}
                      </span>
                    )}
                  </div>
                  <p className="metric text-4xl">
                    {actualNet >= 0 ? "+" : "−"}
                    {fmt(Math.abs(actualNet))}
                  </p>
                  <p className="text-xs text-ink-subtle mt-1 font-mono">
                    Net cash · {baseCurrency}
                  </p>
                  {savedRate != null && (
                    <p className="text-xs mt-3 font-mono text-ink-subtle">
                      Saved{" "}
                      <span
                        className={
                          savedRate >= 0.2
                            ? "text-jade-bright"
                            : savedRate >= 0
                              ? "text-ink"
                              : "text-oxblood-bright"
                        }
                      >
                        {(savedRate * 100).toFixed(1)}%
                      </span>
                      {" "}of income
                    </p>
                  )}
                  {nwChange != null && (
                    <p
                      className={
                        "text-xs mt-2 font-mono " +
                        (nwChange >= 0 ? "text-jade-bright" : "text-oxblood-bright")
                      }
                    >
                      Net worth: {nwChange >= 0 ? "+" : "−"}
                      {fmt(Math.abs(nwChange))}
                    </p>
                  )}
                  {move?.steps.map((step) => (
                    <p key={step.date + step.amount} className="text-xs mt-1 text-ink-subtle">
                      {`Not counted: ${step.amount >= 0 ? "+" : "−"}${fmt(Math.abs(step.amount))} on ${Number(step.date.slice(8))} ${new Date(`${step.date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}, a jump too big for prices or spending. Likely an asset added, removed or corrected.`}
                    </p>
                  ))}
                </div>

                <MonthDetail
                  folded={m !== months[0]}
                  answer={`${fmt(earnedIncome)} earned, ${fmt(actualExpense)} spent${movedIn ? `, ${fmt(movedIn)} moved in` : ""}${movedOut ? `, ${fmt(movedOut)} moved out` : ""}`}
                >
                {/* Cash flow vs budget */}
                <div className="md:col-span-4 border-l pl-8">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-3">
                    Cash flow
                  </p>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[10px] text-ink-faint uppercase tracking-wider">
                        <th></th>
                        <th className="text-right pb-1">Actual</th>
                        <th className="text-right pb-1">Budget</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular">
                      <tr>
                        <td className="py-1">Income</td>
                        <td className="text-right">
                          <Link
                            prefetch={false}
                            href={txParams({ tx_type: "income" })}
                            className="hover:underline"
                          >
                            {fmt(earnedIncome)}
                          </Link>
                        </td>
                        {/* The income budget covers both lines. */}
                        <td
                          rowSpan={2}
                          className="text-right align-middle text-ink-subtle"
                        >
                          {fmt(budgetIncome)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1">Moved in</td>
                        <td className="text-right">
                          <Link
                            prefetch={false}
                            href={txParams({ tx_type: "transfer_in" })}
                            className="hover:underline"
                          >
                            {fmt(movedIn)}
                          </Link>
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1">Expense</td>
                        <td className="text-right">
                          <Link
                            prefetch={false}
                            href={txParams({ tx_type: "expense" })}
                            className="hover:underline"
                          >
                            {fmt(actualExpense)}
                          </Link>
                        </td>
                        <td className="text-right text-ink-subtle">
                          {fmt(budgetExpense)}
                        </td>
                      </tr>
                      {movedOut > 0 && (
                        <tr>
                          <td className="py-1">Moved out</td>
                          <td className="text-right">{fmt(movedOut)}</td>
                          <td></td>
                        </tr>
                      )}
                      <tr className="border-t">
                        <td className="py-1 font-medium">Net save</td>
                        <td
                          className={
                            "text-right font-medium " +
                            (actualNet >= 0 ? "text-jade-bright" : "text-oxblood-bright")
                          }
                        >
                          {actualNet >= 0 ? "+" : "−"}
                          {fmt(Math.abs(actualNet))}
                        </td>
                        <td className="text-right text-ink-subtle">{fmt(budgetNet)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Top spending categories */}
                <div className="md:col-span-5 border-l pl-8">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-3">
                    Where it went
                  </p>
                  {topCats.length === 0 ? (
                    <p className="text-xs text-ink-faint italic">No spending recorded.</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {topCats.map(([cat, amt]) => {
                        const pct = totalCatSpend > 0 ? (amt / totalCatSpend) * 100 : 0;
                        const budgetForCat =
                          budget?.lines?.find((l) => l.label === cat)?.amount ?? 0;
                        const overBudget = budgetForCat > 0 && amt > budgetForCat;
                        return (
                          <li key={cat}>
                            <Link
                              prefetch={false}
                              href={txParams({ category: cat })}
                              className="flex items-baseline justify-between gap-2 hover:bg-paper-darker -mx-2 px-2 py-1 transition-colors"
                            >
                              <span className="truncate">
                                {cat}
                                {overBudget && (
                                  <span className="ml-2 text-[10px] uppercase tracking-wider text-oxblood">
                                    over
                                  </span>
                                )}
                              </span>
                              <span className="font-mono text-sm whitespace-nowrap">
                                {fmt(amt)}
                                <span className="text-ink-faint ml-2 text-xs">
                                  {pct.toFixed(0)}%
                                </span>
                              </span>
                            </Link>
                            <div className="ml-2 mr-2 h-[2px] bg-paper-darker mt-0.5 mb-1">
                              <div
                                className="h-full bg-oxblood"
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Asset movement + asset-vs-budget */}
                <div className="md:col-span-12 mt-2 pt-4 border-t">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-ink-faint mb-3">
                    Asset movement & target
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-6 text-sm">
                    <div>
                      <p className="text-xs text-ink-subtle">
                        Saving change (from cash flow)
                      </p>
                      <p
                        className={
                          "font-mono text-lg mt-1 " +
                          (savingChange >= 0 ? "text-jade-bright" : "text-oxblood-bright")
                        }
                      >
                        {savingChange >= 0 ? "+" : "−"}
                        {fmt(Math.abs(savingChange))}
                      </p>
                    </div>
                    {otherAssetChange != null && (
                      <div>
                        <p className="text-xs text-ink-subtle">
                          {investmentChange != null
                            ? "Net worth change (saved month ends)"
                            : "Everything else (prices, buys, balances not updated)"}
                        </p>
                        <p
                          className={
                            "font-mono text-lg mt-1 " +
                            (otherAssetChange >= 0
                              ? "text-jade-bright"
                              : "text-oxblood-bright")
                          }
                        >
                          {otherAssetChange >= 0 ? "+" : "−"}
                          {fmt(Math.abs(otherAssetChange))}
                        </p>
                      </div>
                    )}
                    {(() => {
                      const isCurrent = m === currentMonth;
                      const hasSnapshot = (investmentByMonth.get(m) ?? 0) > 0 || (snap?.last ?? 0) > 0;
                      const actualNw = actualNwByMonth.get(m) ?? null;
                      const isEstimated = !isCurrent && !hasSnapshot && actualNw != null;
                      const expected = budget?.total_nw ?? forecast?.total_networth ?? null;
                      if (expected == null && actualNw == null) return null;
                      return (
                        <>
                          <div>
                            <p className="text-xs text-ink-subtle">
                              Net worth (actual, {afterDebts ? "after" : "before"} debts)
                              {isCurrent && (
                                <span className="ml-1 text-[10px] uppercase tracking-wider text-oxblood">
                                  live
                                </span>
                              )}
                              {isEstimated && (
                                <span
                                  className="ml-1 text-[10px] uppercase tracking-wider text-ink-faint"
                                  title="Nothing saved for this month, so it is worked back from today's total through the cash flow since"
                                >
                                  est.
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-lg mt-1">
                              {actualNw != null ? fmt(actualNw) : "—"}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-ink-subtle">
                              Net worth (target / budget)
                            </p>
                            <p className="font-mono text-lg mt-1 text-ink-subtle">
                              {expected != null ? fmt(expected) : "—"}
                            </p>
                            {expected != null && actualNw != null && (
                              <p
                                className={
                                  "text-xs font-mono mt-1 " +
                                  (actualNw >= expected
                                    ? "text-jade-bright"
                                    : "text-oxblood-bright")
                                }
                              >
                                vs target:{" "}
                                {actualNw >= expected ? "+" : "−"}
                                {fmt(Math.abs(actualNw - expected))} (
                                {actualNw >= expected ? "+" : "−"}
                                {Math.abs(((actualNw - expected) / expected) * 100).toFixed(
                                  1
                                )}
                                %)
                              </p>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
                </MonthDetail>
              </article>
            );
          })}
          </FirstRows>
        )}
      </main>
    </AppShell>
  );
}

// The newest month is open. On a phone, earlier ones show their headline first.
function MonthDetail({ folded, answer, children }: { folded: boolean; answer: string; children: React.ReactNode }) {
  if (!folded) return children;
  return (
    <PhoneFold title="Cash flow, spending and worth" answer={answer} inGrid>
      {children}
    </PhoneFold>
  );
}
