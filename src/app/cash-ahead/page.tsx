import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { CashAheadChart } from "@/components/cash-ahead-chart";
import { StatCard, Table } from "@/components/page-parts";
import { listBills, type BillDebt, type BillPayment, type LoanPayment } from "@/lib/bills";
import {
  PAY_MONTHS,
  SPEND_MONTHS,
  monthEnd,
  nextMonth,
  onDay,
  project,
  regularPay,
  usualSpending,
  type CashEvent,
  type FlowTx,
} from "@/lib/cash-ahead";
import { valueInBase, type AssetRow } from "@/lib/money";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
type Cash = AssetRow & { name: string; workspace_id: string; updated_at: string | null };

// Read-only: the form only changes the address.
export default async function CashAheadPage({ searchParams }: { searchParams: Promise<{ spend?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const thisMonth = today.slice(0, 7);
  const [workspaceRes, assetRes, debtRes, paymentRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase
      .from("assets")
      .select("name, workspace_id, units, price_per_unit, manual_value, currency, updated_at")
      .eq("type", "Cash"),
    supabase
      .from("debts")
      .select("id, workspace_id, name, lender, debt_type, account_ref, balance, balance_as_of, next_due_date, next_due_amount")
      .eq("is_active", true)
      .order("name"),
    supabase.from("debt_payments").select("debt_id, paid_on, total_paid").order("paid_on", { ascending: false }).limit(200),
  ]);
  const failed = workspaceRes.error ?? assetRes.error ?? debtRes.error ?? paymentRes.error;
  if (failed) throw new Error(`Could not load your cash: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string; usd_to_thb: number }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const byId = new Map(workspaces.map((w) => [w.id, w]));

  const transactions = await fetchAllRows<FlowTx & BillPayment & { id: string }>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, direction, tx_type, category, target_workspace_id")
      .in("workspace_id", workspaces.map((w) => w.id))
      .gte("occurred_at", `${nextMonth(thisMonth, -SPEND_MONTHS)}-01`)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const accounts = ((assetRes.data ?? []) as Cash[]).filter((a) => byId.has(a.workspace_id));
  const cash = accounts.reduce((s, a) => s + valueInBase(a, currency, Number(byId.get(a.workspace_id)!.usd_to_thb ?? 32.33)), 0);
  const savedOn = accounts.map((a) => a.updated_at?.slice(0, 10) ?? "").sort()[0];
  const until = monthEnd(nextMonth(thisMonth));

  const events: CashEvent[] = [];
  for (const p of regularPay(transactions, today)) {
    const got = transactions.some(
      (t) => t.tx_type === "income" && t.category?.trim() === p.category && t.occurred_at.slice(0, 7) === thisMonth && Number(t.amount) >= p.amount * 0.5
    );
    for (const month of got ? [nextMonth(thisMonth)] : [thisMonth, nextMonth(thisMonth)])
      events.push({ date: onDay(month, p.day), label: p.category, amount: p.amount });
  }
  const debts = (debtRes.data ?? []) as BillDebt[];
  for (const b of listBills({ debts, payments: transactions, loanPayments: (paymentRes.data ?? []) as LoanPayment[], today })) {
    if (b.left >= 1 && b.dueDate <= until) events.push({ date: b.dueDate, label: b.names.join(" and "), amount: -b.left });
    // A card's next bill isn't known yet, but a loan asks for the same again.
    if (b.isCard) continue;
    for (let n = 1; ; n += 1) {
      const due = onDay(nextMonth(b.dueDate.slice(0, 7), n), Number(b.dueDate.slice(8, 10)));
      if (due > until) break;
      if (due > today) events.push({ date: due, label: b.names.join(" and "), amount: -b.due });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  const usual = usualSpending(transactions, today);
  const typed = Number((await searchParams).spend);
  const changed = (await searchParams).spend?.trim() && Number.isFinite(typed) && typed >= 0;
  const spend = changed ? Math.min(typed, 1e8) : Math.round(usual);
  const p = project({ cash, today, until, events, spendPerMonth: spend });
  const end = p.points[p.points.length - 1];

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Cash ahead</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4 max-w-3xl">
          {`Where your cash is heading by ${date(until)}, both workspaces together: savings, regular pay, bills due and usual spending. `}
          <Link href="/bills" className="underline hover:text-ink">
            See bills due
          </Link>
        </p>
        {p.belowZero && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm">
            {`At this pace cash runs out around ${date(p.belowZero)}. Spend less, move money in before then, or check that the balance and pay below are right.`}
          </p>
        )}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard
            label="In savings now"
            value={full(cash)}
            unit={currency}
            sub={savedOn ? `Oldest balance saved on ${date(savedOn)}` : "No cash saved yet"}
          />
          <StatCard
            label="Lowest point"
            value={full(p.lowest.balance)}
            unit={currency}
            negative={p.lowest.balance < 0}
            sub={p.lowest.date === today ? "Today" : `On ${date(p.lowest.date)}`}
          />
          <StatCard label={`On ${date(until)}`} value={full(end.balance)} unit={currency} negative={end.balance < 0} sub="If nothing changes" />
        </section>
        <section className="mb-6">
          <h2 className="display text-xl mb-3">Cash each day, {currency}</h2>
          <CashAheadChart points={p.points} lowest={p.lowest} currency={currency} />
        </section>
        <form className="card-surface rounded-2xl p-4 mb-6 flex flex-wrap items-end gap-3" key={spend}>
          <label className="text-xs text-ink-subtle">
            {`Spending a month (${currency})`}
            <input
              type="number"
              name="spend"
              min={0}
              step="any"
              defaultValue={spend}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-40"
            />
          </label>
          <button className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper">Try it</button>
          {changed && (
            <Link href="/cash-ahead" className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700">
              Back to usual
            </Link>
          )}
          <p className="text-xs text-ink-subtle basis-full">
            {`Your usual is ${full(usual)}: the middle of your last ${SPEND_MONTHS} full months, after money paid back. Loan payments are listed below instead, and spending with no category is left out. Card spending really leaves cash a few weeks later, when the bill is due.`}
          </p>
        </form>
        <section className="mb-6">
          <h2 className="display text-xl mb-3">Coming in and going out</h2>
          <Table
            head={["Date", "What", `Amount (${currency})`]}
            numeric={[2]}
            empty="No regular pay or bills found."
            rows={events.map((e, i) => ({
              key: `${e.date}-${i}`,
              cells: [e.date <= today ? `${date(e.date)}, not paid yet` : date(e.date), e.label, `${e.amount < 0 ? "-" : ""}${full(Math.abs(e.amount))}`],
            }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            {`Pay counts only if it arrived in each of the last ${PAY_MONTHS} full months, at the lowest of the three. Investments you plan to buy aren't in here, so take them off the lowest point yourself.`}
          </p>
        </section>
      </main>
    </AppShell>
  );
}
