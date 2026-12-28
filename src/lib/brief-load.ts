import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { loadRecords } from "@/lib/records-load";
import { loadTaxFunds } from "@/lib/tax-funds-load";
import { daysToYearEnd, buildLines, type Line } from "@/lib/brief";
import { pensionSign, toCheck } from "@/lib/balances";
import { DEFAULT_SIZE, findBigCosts, setAside, yearBefore } from "@/lib/big-costs";
import { summarizeBudget } from "@/lib/budget";
import { fullMonths as planMonths, HISTORY_MONTHS, planRows, type PlanMonth } from "@/lib/budget-plan";
import { cashDate, expectedEvents, monthEnd, nextMonth, project, usualSpending } from "@/lib/cash-ahead";
import { categoryRows } from "@/lib/category-join";
import { summarizeDebt, type Debt, type DebtAsset } from "@/lib/debt";
import { planGoals, type PlanGoal } from "@/lib/goal-plan";
import { runHealthChecks, type HealthConnection, type HealthImport, type HealthSnapshot } from "@/lib/health";
import { reviewYear, sharedWorkspace, summarizeHousehold } from "@/lib/household";
import { calculateEol, plannedBy, sharePriceFx, type EolConfig } from "@/lib/eol-projection";
import { outOfDate } from "@/lib/marriage-plan";
import { loadRestart } from "@/lib/plan-restart-load";
import { NO_CHANGE, applyChange, costGap, outcome, runPlan } from "@/lib/what-if";
import { summarizeIncome } from "@/lib/income";
import { summarizeInvestments, type Holding } from "@/lib/investments";
import { convertCurrency, valueInBase } from "@/lib/money";
import { isOwedToYou, maybeLoans, undatedDebt } from "@/lib/owed";
import { parsePerson, summarizePeople } from "@/lib/people";
import { summarizePlaces } from "@/lib/places";
import { groupBySpeed, guessedLine } from "@/lib/reach";
import { savingsFrom, summarizeSavings } from "@/lib/savings";
import { findSavedTwice } from "@/lib/saved-twice";
import { settledDay, yearCounted } from "@/lib/late-month";
import { summarizeSpending } from "@/lib/spending";
import { recordedDays, summarizeSubscriptions, yearStart } from "@/lib/subscriptions";
import { aggregateMonthly, normalizeCategory, type CategoryAlias } from "@/lib/tx-rules";
import { CLAIM_WITHIN_DAYS, summarizeWorkCosts, toClaim, WORK_CATEGORY } from "@/lib/work-costs";
import { worthChanges, type MonthValue } from "@/lib/worth-change";

const SPEND_PERIOD = 3; // the Spending page opens on three months
const SPENDS_OTHERWISE = 0.1; // real spending this far from the plan's is worth a second figure
const RECENT = 6; // the Goals page looks at six
const label = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// The same calculations, with the same starting view, as the full tools.
export const loadLines = cache(async (withHealth: boolean): Promise<{ lines: Line[]; currency: string; workspaces: string[] }> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { today, workspaces, accounts, debts, debtPayments, assets, transactions, bills } = await loadRecords();
  if (workspaces.length === 0) return { lines: [], currency: "", workspaces: [] };
  const year = reviewYear(today);
  // January looks back at the year just closed, like the pages.
  const taxYear = Number(today.slice(0, 4)) - (today.slice(5, 7) === "01" ? 1 : 0);
  const [snapshots, aliasRes, budgetRes, goalRes, tax, lifeRes, restart] = await Promise.all([
    fetchAllRows<MonthValue & { id: string }>((from, to) =>
      supabase
        .from("monthly_asset_snapshots")
        .select("id, asset_id, month, units, price, value")
        .order("month")
        .order("id")
        .range(from, to)
    ),
    supabase.from("category_aliases").select("workspace_id, alias, category"),
    supabase
      .from("monthly_budgets")
      .select("id, workspace_id, month, expense_budget, net_save_budget, total_networth_budget, expense_lines")
      .gte("month", `${year}-01-01`)
      .order("month"),
    supabase.from("goals").select("id, workspace_id, name, description, target_amount, target_date, asset_id"),
    loadTaxFunds(supabase, taxYear),
    supabase.from("eol_projections").select("workspace_id, config"),
    loadRestart(supabase, { pay: null, invest: null }),
  ]);
  const failed = aliasRes.error ?? budgetRes.error ?? goalRes.error ?? lifeRes.error;
  if (failed) throw new Error(`Could not load the summary: ${failed.message}`);

  const currency = workspaces[0].base_currency;
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const rateOf = (id: string) => Number(byId.get(id)?.usd_to_thb ?? 32.33);
  const inBase = (a: (typeof assets)[number]) => valueInBase(a, currency, rateOf(a.workspace_id));
  const total = (list: { amount: number }[]) => list.reduce((s, t) => s + Number(t.amount), 0);
  const between = (from: string, to: string) => transactions.filter((t) => t.occurred_at >= from && t.occurred_at <= to);
  const month = today.slice(0, 7);
  const personal = workspaces.find((w) => w.name.toLowerCase() === "personal") ?? workspaces[0];
  const aliases = (aliasRes.data ?? []) as (CategoryAlias & { workspace_id: string })[];
  const own = aliases.filter((a) => a.workspace_id === personal.id);

  // Own and owe
  const mine = new Map(assets.filter((a) => a.workspace_id === personal.id).map((a) => [a.id, a]));
  const worth = worthChanges(
    [...mine.values()],
    snapshots
      .filter((v) => mine.has(v.asset_id))
      .map((v) => ({ ...v, value: Number(v.value), units: v.units == null ? null : Number(v.units), price: v.price == null ? null : Number(v.price) })),
    (n, id) => convertCurrency(n, mine.get(id)!.currency, personal.base_currency, rateOf(personal.id))
  )[0];
  const investments = summarizeInvestments({
    assets: assets as Holding[],
    snapshots: snapshots.filter((s) => String(s.month) >= `${year}-01-01`),
    today,
    toBase: (amount, a) => convertCurrency(amount, a.currency, currency, rateOf(a.workspace_id)),
  });
  const debt = summarizeDebt({
    workspaces,
    assets: assets as DebtAsset[],
    debts: debts as Debt[],
    payments: debtPayments,
    year: new Date().getUTCFullYear(),
  });
  const open = bills.filter((b) => b.status !== "paid");
  const next = open.filter((b) => b.days >= 0).sort((a, b) => a.days - b.days)[0];
  const cash = assets.filter((a) => a.type === "Cash").reduce((s, a) => s + inBase(a), 0);
  const settled = settledDay(transactions.filter((t) => t.tx_type === "expense"), today);
  const savings = summarizeSavings({ transactions: between(savingsFrom(today), today), workspaces, cash, today, leaveOut: settled.leftOut });
  const tiers = groupBySpeed(
    assets.map((a) => ({ id: a.id, name: a.name, type: a.type, value: inBase(a), loan: 0, typed: a.manual_value != null }))
  );
  const tier = (speed: string) => tiers.find((t) => t.speed === speed)?.total ?? 0;
  const line = guessedLine(tiers);
  const unsure = line ? line.value - line.loan : 0;
  const typed = toCheck(assets, today);

  // Spending
  const spending = summarizeSpending({ transactions, aliases, today: settled.day, months: SPEND_PERIOD, household: true, normalize: normalizeCategory });
  const income = summarizeIncome(transactions, today);
  const shared = byId.get(
    sharedWorkspace(
      transactions.filter((t) => t.target_workspace_id).map((t) => t.target_workspace_id),
      workspaces.map((w) => w.id)
    )
  )!;
  const household = summarizeHousehold({
    leaveOut: settledDay(transactions.filter((t) => t.tx_type === "expense" && t.workspace_id === shared.id), today).leftOut,
    transactions: between(`${year}-01-01`, `${year}-12-31`).filter((t) => t.workspace_id === shared.id),
    otherName: "You",
    today,
  });
  const subscriptions = summarizeSubscriptions({
    transactions: between(yearStart(today), today).filter(
      (t) => ["Subscription", "Subscriptions"].includes(t.category ?? "") && ["expense", "reimbursement"].includes(t.tx_type)
    ),
    today,
    recordedTo: recordedDays(transactions, today),
  });
  const work = summarizeWorkCosts(
    transactions.filter((t) => t.category === WORK_CATEGORY && ["expense", "reimbursement"].includes(t.tx_type))
  );
  const [y, m, d] = today.split("-").map(Number);
  const yearAgo = new Date(Date.UTC(y - 1, m - 1, d + 1)).toISOString().slice(0, 10);
  const top = summarizePlaces(between(yearAgo, today).filter((t) => t.tx_type === "expense" && !t.target_workspace_id)).places[0];
  const people = summarizePeople(
    between(`${taxYear}-01-01`, `${taxYear}-12-31`).filter(
      (t) => ["expense", "reimbursement"].includes(t.tx_type) && !t.target_workspace_id
    ),
    /^[a-z]+/i.exec(user?.email ?? "")?.[0] ?? null
  );

  // Ahead
  const until = monthEnd(nextMonth(month));
  const usual = Math.round(usualSpending(transactions, today));
  const asOf = cashDate(assets.filter((a) => a.type === "Cash").map((a) => ({ value: inBase(a), savedOn: a.updated_at })), today);
  const flow = project({
    cash,
    today,
    asOf,
    until,
    events: expectedEvents({ transactions, bills, today, asOf, until }),
    spendPerMonth: usual,
  });
  type BudgetRow = PlanMonth & { workspace_id: string };
  const budgets = ((budgetRes.data ?? []) as BudgetRow[]).filter((b) => b.workspace_id === personal.id);
  const mineTx = transactions.filter((t) => t.workspace_id === personal.id);
  const byMonth = (rows: typeof transactions) =>
    aggregateMonthly(
      rows.map((t) => ({
        ...t,
        direction: t.direction as "credit" | "debit",
        category: normalizeCategory(t.category, own),
        principal_amount: null,
      }))
    );
  const thisYear = mineTx.filter((t) => t.occurred_at >= `${year}-01-01` && t.occurred_at <= today);
  const late = settledDay(mineTx.filter((t) => t.tx_type === "expense"), today).leftOut;
  const budget = summarizeBudget({
    budgets: budgets
      .filter((b) => b.month <= today)
      .map((b) => ({
        month: String(b.month).slice(0, 7),
        lines: (b.expense_lines ?? []).map((l) => ({ ...l, label: normalizeCategory(l.label, own) ?? l.label })),
      })),
    spending: byMonth(thisYear),
    recordedMonths: new Set(thisYear.map((t) => t.occurred_at.slice(0, 7))),
    today,
    leaveOut: late,
  });
  const ahead = budgets.filter((b) => b.month > today).map((b) => ({ ...b, month: String(b.month).slice(0, 7) }));
  const from = new Date(Date.UTC(y, m - 1 - HISTORY_MONTHS, 1)).toISOString().slice(0, 10);
  const history = mineTx.filter((t) => t.occurred_at >= from && t.occurred_at < `${month}-01`);
  const plan = planRows({
    ahead,
    spent: byMonth(history.filter((t) => t.category?.trim())),
    recorded: planMonths(history.map((t) => t.occurred_at)).filter((m) => !late.includes(m)),
  });
  const pastYear = between(yearBefore(today), today);
  const twice = findSavedTwice(pastYear.filter((t) => t.tx_type === "expense"));
  const big = findBigCosts({ transactions: pastYear, skip: new Set(twice.pairs.map((p) => p.second.id)), size: DEFAULT_SIZE, today });
  const balances = new Map(assets.map((a) => [a.id, inBase(a)]));
  const netWorth = new Map<string, number>();
  for (const a of assets) netWorth.set(a.workspace_id, (netWorth.get(a.workspace_id) ?? 0) + inBase(a));
  for (const d of debts) if (d.is_active) netWorth.set(d.workspace_id, (netWorth.get(d.workspace_id) ?? 0) - Number(d.balance));
  const goals = (goalRes.data ?? []) as PlanGoal[];
  const goalPlan = planGoals({ goals, balances, netWorth, keep: 0, today });
  const recent = savings.recent.slice(0, RECENT);
  const kept = recent.length > 0 ? recent.reduce((s, r) => s + r.kept - r.loanPaidDown, 0) / recent.length : null;

  // Records
  const budgetLabels = [
    ...new Set(
      budgets
        .filter((b) => b.month >= `${month}-01`)
        .flatMap((b) => (b.expense_lines ?? []).map((l) => l.label.trim()))
        .filter(Boolean)
    ),
  ];
  const names = categoryRows({ workspaceId: personal.id, transactions, aliases, budgetLabels });

  // The long-term plan, as What if runs it: from what is owned now, with living
  // costs at what is really spent when the plan is far off.
  const lifePlan = ((lifeRes.data ?? []) as { workspace_id: string; config: EolConfig }[]).find(
    (p) => p.workspace_id === personal.id && (p.config?.rows?.length ?? 0) > 0
  )?.config;
  const lifeAnswer = () => {
    if (!lifePlan) return null;
    const thisYear = Number(today.slice(0, 4));
    const eol = { ...lifePlan, rows: lifePlan.rows.filter((r) => r.year <= lifePlan.birthYear + lifePlan.endAge) };
    const fx = sharePriceFx(eol.sharePriceCurrency, personal.base_currency, rateOf(personal.id));
    const calculate = (c: EolConfig) => calculateEol(c, fx);
    const owned =
      [...mine.values()].reduce((s, a) => s + valueInBase(a, personal.base_currency, rateOf(personal.id)), 0) -
      debts.filter((x) => x.is_active && x.workspace_id === personal.id).reduce((s, x) => s + Number(x.balance), 0);
    const planned = plannedBy(calculate(eol), eol.startNW, today);
    const gap = planned != null && outOfDate(planned, owned) ? owned - planned : 0;
    const costs = costGap(eol, thisYear, plan.average);
    const run = (rise: number | null) => {
      const change = { ...NO_CHANGE, spend: costs?.percent ?? 0, rise };
      const { freeAge, brokeAge } = outcome(runPlan(applyChange(eol, change, thisYear, null), change, thisYear, calculate, gap), [], eol.defaultTaxRate, thisYear);
      return { freeAge, brokeAge };
    };
    const rise = eol.globalSalaryUpliftPct;
    return {
      endAge: eol.endAge,
      real: costs != null,
      planned: { rise, ...run(null) },
      slower: rise > 0 ? { rise: rise / 2, ...run(rise / 2) } : null,
    };
  };

  const headingFor = () => {
    if (!restart || restart.workspaceId !== personal.id) return null;
    const now = Object.values(restart.next.starting).reduce((s, n) => s + n, 0);
    const expected = restart.oldRows.find((r) => r.month === month)?.total_networth;
    const drifted = expected != null && outOfDate(expected, now);
    const rows = (drifted ? restart.rows : restart.oldRows.filter((r) => r.month > month)).slice(0, 12);
    const end = rows[rows.length - 1];
    if (!end) return null;
    // Cash earns nothing in the plan, so extra spending comes straight off it.
    const extra = plan.average > 0 ? rows.reduce((s, r) => s + plan.average - r.expenses, 0) : 0;
    const far = Math.abs(extra) > rows.reduce((s, r) => s + r.expenses, 0) * SPENDS_OTHERWISE;
    return { now, month: label(end.month), onBudget: end.total_networth, asNow: far ? end.total_networth - extra : null, drifted, noFund: pensionSign([{ workspace_id: personal.id, config: restart.old }], assets, income) != null };
  };

  const lines = buildLines({
    personal: personal.name,
    worth: worth
      ? {
          month: label(worth.month),
          change: worth.end - worth.start,
          prices: worth.totals.price,
          bought: worth.totals.bought + worth.totals.new + worth.totals.gone,
          cash: worth.totals.cash,
        }
      : null,
    investments: {
      now: investments.now,
      prices: investments.priceChange,
      since: investments.startMonth ? label(String(investments.startMonth).slice(0, 7)) : null,
      gain: investments.gain,
    },
    debt: { total: debt.debtsTotal, netWorth: debt.netWorth, homeEquity: debt.loanTotal > 0 ? debt.homeEquity : null },
    bills: {
      left: open.reduce((s, b) => s + b.left, 0),
      next: next ? { days: next.days, amount: next.left } : null,
      late: open.filter((b) => b.days < 0 && b.left >= 1).length,
      overstated: bills.reduce((s, b) => s + b.overstated, 0),
    },
    owed: {
      youOwe: debts.filter((x) => x.is_active && ["personal_loan", "other"].includes(x.debt_type)).reduce((s, x) => s + Number(x.balance), 0),
      owedToYou: assets.filter((a) => isOwedToYou(a)).reduce((s, a) => s + inBase(a), 0),
      ask: maybeLoans(transactions, (x) => parsePerson(x) != null).length,
    },
    reach: { quick: tier("now") + tier("days") - unsure, cash: tier("now"), months: savings.outgoPerMonth > 0 ? Math.max(0, tier("now")) / savings.outgoPerMonth : null, assumed: unsure },
    balances: { due: typed.filter((a) => a.due).length, of: typed.length },
    income: { pay: income.change?.now ?? null, before: income.change?.before ?? null, doubts: income.doubts.length },
    spending: { perMonth: spending.nowPerMonth, change: spending.nowPerMonth - spending.beforePerMonth, months: SPEND_PERIOD, before: settled.leftOut.length > 0 ? label(settled.leftOut[settled.leftOut.length - 1]) : null },
    household: { name: shared.name, year, left: household.settled.left, recorded: household.settled.months, unsorted: household.settled.noCategoryCosts },
    subscriptions: { perMonth: subscriptions.perMonth, repeating: subscriptions.repeating, repeats: subscriptions.repeats.length },
    work: {
      open: work.openCostTotal,
      recent: toClaim(work.openCosts, today).reduce((s, t) => s + Number(t.amount), 0),
      days: CLAIM_WITHIN_DAYS,
    },
    places: top ? { name: top.name, total: top.total } : null,
    people: { paid: people.paid, received: people.received, year: taxYear },
    savings: { year: yearCounted(year, settled.leftOut), months: savings.counted, kept: savings.kept, rate: savings.rate, unsorted: savings.unsortedSpending, gaps: savings.gaps.map((m) => label(m).split(" ")[0]) },
    cash: { lowest: flow.lowest.balance, on: day(flow.lowest.date), belowZero: flow.belowZero != null, perMonth: usual, from: asOf < today ? day(asOf) : null, undated: undatedDebt(debts.filter((d) => d.is_active)) },
    budget: { months: budget.months.length, year: yearCounted(budget.months[0]?.slice(0, 4) ?? year, late), left: budget.left, over: budget.overCount, unplanned: budget.unplanned,
      most: budget.unbudgeted[0]?.spent > 0 ? { name: budget.unbudgeted[0].category, spent: budget.unbudgeted[0].spent } : null,
      worst: budget.budgeted[0]?.left < 0 ? { name: budget.budgeted[0].category, by: -budget.budgeted[0].left } : null },
    budgetAhead: { budget: Number(ahead[0]?.expense_budget ?? 0), spent: plan.average, ahead: ahead.length },
    bigCosts: { perMonth: setAside(big.costs, big.months).perMonth, count: big.costs.length },
    goals: { count: goalPlan.goals.length, byWorth: goalPlan.worth.length, perMonth: goalPlan.perMonth, spare: kept == null ? null : kept - goalPlan.perMonth },
    taxFunds: {
      year: taxYear,
      daysLeft: daysToYearEnd(today),
      groups: tax.groups.map((g) => ({ name: g.group === "esg" ? "Thai ESG" : "RMF", bought: g.named + g.maybe, guessed: g.maybe, limit: g.limit })),
    },
    heading: headingFor(),
    life: lifeAnswer(),
    categories: { twice: names.filter((r) => r.into).length },
    health: withHealth ? await healthCounts() : null,
  });
  return { lines, currency, workspaces: workspaces.map((w) => w.name) };

  async function healthCounts() {
    const [connRes, importRes, prices, worthRows] = await Promise.all([
      supabase.from("google_connections").select("email, last_run_at, last_error"),
      supabase.from("statement_imports").select("status, attachment_name, created_at").order("created_at", { ascending: false }).limit(200),
      fetchAllRows<{ id: string; asset_id: string; recorded_at: string }>((a, b) =>
        supabase.from("price_history").select("id, asset_id, recorded_at").order("recorded_at").order("id").range(a, b)
      ),
      fetchAllRows<HealthSnapshot & { id: string }>((a, b) =>
        supabase.from("networth_snapshots").select("id, workspace_id, recorded_at").order("recorded_at").order("id").range(a, b)
      ),
    ]);
    const bad = connRes.error ?? importRes.error;
    if (bad) throw new Error(`Could not check your records: ${bad.message}`);
    const lastPriceAt: Record<string, string> = {};
    for (const p of prices) if (!lastPriceAt[p.asset_id] || p.recorded_at > lastPriceAt[p.asset_id]) lastPriceAt[p.asset_id] = p.recorded_at;
    const checks = runHealthChecks(
      {
        today,
        workspaces,
        assets,
        lastPriceAt,
        accounts,
        transactions: transactions.map((t) => ({ ...t, amount: Number(t.amount) })),
        connections: (connRes.data ?? []) as HealthConnection[],
        imports: (importRes.data ?? []) as HealthImport[],
        snapshots: worthRows,
      },
      new Date().toISOString()
    );
    return { bad: checks.filter((c) => c.status === "bad").length, warn: checks.filter((c) => c.status === "warn").length };
  }
});
