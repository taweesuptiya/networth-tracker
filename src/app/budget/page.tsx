import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { LateMonthNote } from "@/components/late-month-note";
import { lateChoice, settledDay } from "@/lib/late-month";
import { loadSpendingDays } from "@/lib/late-month-load";
import { reviewYear, summarizeBudget, type BudgetRow } from "@/lib/budget";
import { aggregateMonthly, normalizeCategory, type CategoryAlias } from "@/lib/tx-rules";

const full = (n: number | null) => {
  if (n == null) return "—";
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const month = (ym: string, style: "short" | "long" = "short") =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: style, timeZone: "UTC" });

type TxRow = {
  id: string;
  occurred_at: string;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  target_workspace_id: string | null;
};

// Read-only: this page never writes. Budgets are edited on Projection.
export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; late?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  if (workspaceRes.error) throw new Error(`Could not load budget: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");

  // Budgets are saved per workspace, so there is no Household view.
  const params = await searchParams;
  const active =
    workspaces.find((w) => w.id === params.ws) ??
    workspaces.find((w) => w.name.toLowerCase() === "personal") ??
    workspaces[0];
  const currency = active.base_currency;
  // The household's day, not the server's: Bangkok is ahead of UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const year = reviewYear(today);

  const [budgetRes, aliasRes, spendingDays, txs] = await Promise.all([
    supabase
      .from("monthly_budgets")
      .select("month, expense_lines")
      .eq("workspace_id", active.id)
      .gte("month", `${year}-01-01`)
      .lte("month", today),
    supabase.from("category_aliases").select("alias, category").eq("workspace_id", active.id),
    loadSpendingDays(supabase, [active.id], today),
    fetchAllRows<TxRow>((from, to) =>
      supabase
        .from("transactions")
        .select("id, occurred_at, amount, direction, tx_type, category, target_workspace_id")
        .eq("workspace_id", active.id)
        .gte("occurred_at", `${year}-01-01`)
        .lte("occurred_at", today)
        .order("occurred_at")
        .order("id")
        .range(from, to)
    ),
  ]);
  // A failed read must not look like "no budget".
  const failed = budgetRes.error ?? aliasRes.error;
  if (failed) throw new Error(`Could not load budget: ${failed.message}`);

  const aliases = (aliasRes.data ?? []) as CategoryAlias[];
  // No principal_amount on purpose: the budget for a loan is the whole payment,
  // so the whole payment has to be compared with it.
  const spending = aggregateMonthly(
    txs.map((t) => ({
      ...t,
      direction: t.direction as "credit" | "debit",
      category: normalizeCategory(t.category, aliases),
      principal_amount: null,
    }))
  );
  const countLate = params.late === "1";
  const { leftOut } = settledDay(spendingDays, today);
  const s = summarizeBudget({
    budgets: (budgetRes.data ?? []).map((b) => ({
      month: String(b.month).slice(0, 7),
      lines: ((b.expense_lines ?? []) as { label: string; amount: number }[]).map((l) => ({
        ...l,
        label: normalizeCategory(l.label, aliases) ?? l.label,
      })),
    })),
    spending,
    recordedMonths: new Set(txs.map((t) => String(t.occurred_at).slice(0, 7))),
    today,
    leaveOut: countLate ? [] : leftOut,
  });

  const last = s.months[s.months.length - 1];
  const period =
    s.months.length === 0 ? "" : s.months.length === 1 ? month(last) : `${month(s.months[0])} to ${month(last)}`;
  const now = month(s.currentMonth);
  const cells = (r: BudgetRow) => [
    r.category,
    full(r.budget),
    full(r.spent),
    full(r.left),
    full(r.spentPerMonth),
    full(r.monthBudget),
    full(r.monthSpent),
  ];

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">
            Budget {year}, {active.name.toLowerCase()}
          </h1>
          <nav
            aria-label="View"
            className="flex self-start md:self-auto rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5"
          >
            {[...workspaces].reverse().map((w) => (
              <ViewLink key={w.id} href={`/budget?ws=${w.id}`} label={w.name} active={w.id === active.id} />
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <LateMonthNote
          today={today}
          workspaceId={active.id}
          then={lateChoice(leftOut, countLate, (c) => `/budget?ws=${active.id}${c ? "&late=1" : ""}`)}
        />
        <p className="text-sm text-ink-subtle mb-4">
          {period
            ? `Full months only: ${period}, after money paid back. Loan payments count in full, as the budget has them, so totals can be higher than on Monthly review.`
            : "No full month with both a budget and records yet."}
          {s.skipped.length > 0 &&
            ` Left out, budget included, because nothing is recorded: ${s.skipped.map((m) => month(m, "long")).join(", ")}. A bill from then that was paid later still counts as spent.`}
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard label={`Spent, ${period || "no full month"}`} value={s.spent} currency={currency} sub={`Budget ${full(s.budget)}`} />
          <StatCard
            label={s.left < 0 ? "Over budget" : "Left in budget"}
            value={Math.abs(s.left)}
            currency={currency}
            sub={`${s.overCount} of ${s.budgeted.length} budgeted categories over${s.unplanned > 0 ? `. ${full(s.unplanned)} spent has no budget at all` : ""}`}
          />
          <StatCard
            label={`${month(s.currentMonth, "long")} so far`}
            value={s.monthSpent}
            currency={currency}
            sub={`Budget ${full(s.monthBudget)}`}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Budgeted categories</h2>
          <Table
            head={["Category", `Budget (${currency})`, "Spent", "Left", "Spent a month", `${now} budget`, `${now} spent`]}
            numeric={[1, 2, 3, 4, 5, 6]}
            empty={`No budget saved for ${active.name} in ${year}.`}
            rows={s.budgeted.map((r) => ({ key: r.category, cells: cells(r) }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            Most over budget first. Below zero in Left means over. Budgets come from Projection.{" "}
            <Link href={`/budget-plan?ws=${active.id}`} className="underline hover:text-ink">
              Adjust the months ahead
            </Link>
          </p>
        </section>

        {s.unbudgeted.length > 0 && (
          <section className="mb-6">
            <h2 className="display text-xl mb-3">Spending with no budget</h2>
            {s.unplanned > 0 && (
              <p className="text-sm mb-3">
                {`${full(s.unplanned)} ${currency} in all. The budget for the months ahead may already cover some of these. `}
                <Link href={`/budget-plan?ws=${active.id}`} className="underline hover:text-ink">
                  Check the months ahead
                </Link>
              </p>
            )}
            <Table
              head={["Category", `Spent (${currency})`, "Spent a month", `${now} spent`]}
              numeric={[1, 2, 3]}
              empty=""
              rows={s.unbudgeted.map((r) => ({
                key: r.category,
                cells: [r.category, full(r.spent), full(r.spentPerMonth), full(r.monthSpent)],
              }))}
            />
            <p className="text-xs text-ink-subtle mt-2">
              Already in the totals above. Below zero means more was paid back than spent.
            </p>
          </section>
        )}
      </main>
    </AppShell>
  );
}

function ViewLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        "px-3 py-1 text-xs rounded-md transition-colors " +
        (active ? "bg-ink text-paper" : "text-ink-subtle hover:text-ink")
      }
    >
      {label}
    </Link>
  );
}

function StatCard({
  label,
  value,
  currency,
  sub,
}: {
  label: string;
  value: number | null;
  currency: string;
  sub: string;
}) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p
        className={
          "metric text-2xl mt-3 whitespace-nowrap " + (value != null && value < 0 ? "text-oxblood-bright" : "")
        }
      >
        {full(value)} <span className="text-xs text-ink-subtle">{currency}</span>
      </p>
      <p className="text-xs text-ink-subtle mt-3">{sub}</p>
    </div>
  );
}

function Table({
  head,
  numeric,
  rows,
  empty,
}: {
  head: string[];
  numeric: number[];
  rows: { key: string; cells: string[] }[];
  empty: string;
}) {
  const align = (i: number) => (numeric.includes(i) ? "text-right" : "text-left");
  return (
    <div className="card-surface rounded-2xl overflow-x-auto">
      <table className="w-full text-sm whitespace-nowrap">
        <thead>
          <tr className="border-b text-xs text-ink-subtle">
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-3 font-medium ${align(i)}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="px-3 py-6 text-ink-subtle">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.key} className="border-b last:border-b-0">
              {r.cells.map((c, i) => (
                <td
                  key={i}
                  className={`px-3 py-3 ${align(i)} ${
                    numeric.includes(i) && c.startsWith("-") ? "text-oxblood-bright" : ""
                  }`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
