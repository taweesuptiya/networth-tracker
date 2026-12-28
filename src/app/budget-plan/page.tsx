import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { LateMonthNote } from "@/components/late-month-note";
import { BudgetPlanList } from "@/components/budget-plan-list";
import { StatCard, ViewLink } from "@/components/page-parts";
import { lateChoice, settledDay } from "@/lib/late-month";
import { HISTORY_MONTHS, fullMonths, planRows, type PlanMonth } from "@/lib/budget-plan";
import { aggregateMonthly, normalizeCategory, type CategoryAlias } from "@/lib/tx-rules";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
type Tx = {
  id: string;
  occurred_at: string;
  amount: number;
  direction: "credit" | "debit";
  tx_type: string;
  category: string | null;
  target_workspace_id: string | null;
};

// The budget changes only when a button is pressed.
export default async function BudgetPlanPage({ searchParams }: { searchParams: Promise<{ ws?: string; late?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  if (workspaceRes.error) throw new Error(`Could not load your budget: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const { ws, late } = await searchParams;
  const active =
    workspaces.find((w) => w.id === ws) ?? workspaces.find((w) => w.name.toLowerCase() === "personal") ?? workspaces[0];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const [y, m] = today.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1 - HISTORY_MONTHS, 1)).toISOString().slice(0, 10);

  const [budgetRes, aliasRes, transactions] = await Promise.all([
    supabase
      .from("monthly_budgets")
      .select("id, month, expense_budget, net_save_budget, total_networth_budget, expense_lines")
      .eq("workspace_id", active.id)
      .gt("month", today)
      .order("month"),
    supabase.from("category_aliases").select("alias, category").eq("workspace_id", active.id),
    fetchAllRows<Tx>((from, to) =>
      supabase
        .from("transactions")
        .select("id, occurred_at, amount, direction, tx_type, category, target_workspace_id")
        .eq("workspace_id", active.id)
        .gte("occurred_at", start)
        .lt("occurred_at", `${today.slice(0, 7)}-01`)
        .order("occurred_at")
        .order("id")
        .range(from, to)
    ),
  ]);
  const failed = budgetRes.error ?? aliasRes.error;
  if (failed) throw new Error(`Could not load your budget: ${failed.message}`);
  const aliases = (aliasRes.data ?? []) as CategoryAlias[];
  const ahead = ((budgetRes.data ?? []) as PlanMonth[]).map((b) => ({ ...b, month: String(b.month).slice(0, 7) }));
  // Loan payments count in full, as the budget has them. Rows with no category
  // belong to no line.
  const spent = aggregateMonthly(
    transactions
      .filter((t) => t.category?.trim())
      .map((t) => ({ ...t, category: normalizeCategory(t.category, aliases), principal_amount: null }))
  );
  const { leftOut } = settledDay(
    transactions.filter((t) => t.tx_type === "expense").map((t) => ({ workspace_id: active.id, occurred_at: t.occurred_at })),
    today
  );
  const { rows, months, average } = planRows({
    ahead,
    spent,
    recorded: fullMonths(transactions.map((t) => t.occurred_at)).filter((m) => late === "1" || !leftOut.includes(m)),
  });
  const budget = ahead.length > 0 ? Number(ahead[0].expense_budget) : 0;
  const span = (list: string[]) => (list.length === 1 ? month(list[0]) : `${month(list[0])} to ${month(list[list.length - 1])}`);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Budget ahead, {active.name.toLowerCase()}</h1>
        <nav aria-label="View" className="flex w-fit mt-4 rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
          {[...workspaces].reverse().map((w) => (
            <ViewLink key={w.id} href={`/budget-plan?ws=${w.id}`} label={w.name} active={w.id === active.id} />
          ))}
        </nav>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-3xl w-full mx-auto">
        <LateMonthNote
          today={today}
          workspaceId={active.id}
          then={lateChoice(leftOut, late === "1", (c) => `/budget-plan?ws=${active.id}${c ? "&late=1" : ""}`)}
        />
        {ahead.length === 0 || months.length === 0 ? (
          <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">
            {ahead.length === 0 ? "No budget is saved for the months ahead. " : "No full month of records to compare with yet. "}
            <Link href="/projection" className="underline hover:text-ink">
              Set one on Projection
            </Link>
          </p>
        ) : (
          <>
            <p className="text-sm text-ink-subtle mb-6">
              {`Your budget for ${span(ahead.map((a) => a.month))}, against what you spent from ${span(months)}, after money paid back. A change here applies to every month ahead. Saving a new budget on Projection replaces it. `}
              <Link href={`/budget?ws=${active.id}`} className="underline hover:text-ink">
                See Budget
              </Link>
            </p>
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-8">
              <StatCard label={`Budget, ${month(ahead[0].month)}`} value={full(budget)} unit={active.base_currency} sub="All lines together" />
              <StatCard
                label="Spent a month"
                value={full(average)}
                unit={active.base_currency}
                sub={`Average of ${months.length} full ${months.length === 1 ? "month" : "months"}, without uncategorized rows`}
              />
            </section>
            <BudgetPlanList key={active.id} workspaceId={active.id} rows={rows} currency={active.base_currency} />
          </>
        )}
      </main>
    </AppShell>
  );
}
