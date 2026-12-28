import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import { StatCard, Table } from "@/components/page-parts";
import { PlanRestartButton } from "@/components/plan-restart-button";
import { loadRestart } from "@/lib/plan-restart-load";

const full = (n: number) => {
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const amount = (text: string | undefined) => {
  const n = Number(text);
  return text?.trim() && Number.isFinite(n) && n >= 0 && n <= 1e9 ? n : null;
};
const input = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-40";

// The plan changes only when a button is pressed.
export default async function PlanRestartPage({
  searchParams,
}: {
  searchParams: Promise<{ pay?: string; invest?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const params = await searchParams;
  const plan = await loadRestart(supabase, { pay: amount(params.pay) || null, invest: amount(params.invest) });

  const back = (
    <Link href="/projection" className="underline hover:text-ink">
      See Projection
    </Link>
  );
  let body = (
    <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">No personal projection is saved yet. {back}</p>
  );
  if (plan) {
    const { old, next, oldRows, rows, currency, today } = plan;
    const was = oldRows.find((r) => r.month === today.slice(0, 7));
    const owned = Object.values(next.starting).reduce((s, n) => s + n, 0);
    const first = rows[0];
    // A year on, or the last month when the plan is shorter.
    const end = rows[Math.min(11, rows.length - 1)];
    const oldEnd = oldRows.find((r) => r.month === end.month);
    const low = rows.find((r) => r.saving_balance < 0);
    const pay = next.income.salary_monthly;
    const invest = next.deductions.rmf_esg_monthly;
    const steady = plan.usualPay != null || amount(params.pay);
    const line = (label: string, before: number | undefined, now: number) => ({
      key: label,
      cells: [label, before == null ? "—" : full(before), full(now)],
    });
    body = (
      <>
        <p className="text-sm text-ink-subtle mb-6">
          {old.start_month >= next.start_month
            ? `Your projection already starts in ${month(old.start_month)}. You can start it again from today's balances. `
            : `Your projection began in ${month(old.start_month)} and has drifted from what you own. This starts it again in ${month(next.start_month)} from today's balances, your pay and your saved budget. `}
          {back}
        </p>
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
          <StatCard
            label="You own today, before debts"
            value={full(owned)}
            unit={currency}
            sub={was ? `The old plan expected ${full(was.total_networth)} by the end of this month` : "The old plan doesn't cover this month"}
          />
          <StatCard
            label={`New plan, end of ${month(end.month)}`}
            value={full(end.total_networth)}
            unit={currency}
            sub={oldEnd ? `The old plan says ${full(oldEnd.total_networth)}` : "The old plan stops before then"}
          />
        </section>
        {plan.fundMissing != null && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm">
            {`Your old plan pays ${full(plan.fundMissing)} ${currency} a month into a provident fund, but no fund is saved, so the new plan leaves it out. If you have one, add its balance before you restart. `}
            <Link href="/balances" className="underline hover:text-ink">
              Add it
            </Link>
          </p>
        )}
        {low && (
          <p role="status" className="card-surface rounded-2xl p-4 mb-6 text-sm">
            {`On this plan your savings run out in ${month(low.month)}. Each month ${full(first.expenses)} is budgeted and ${full(invest)} invested, from ${full(pay)} of pay.`}
          </p>
        )}
        <form className="card-surface rounded-2xl p-4 mb-6 flex flex-wrap items-end gap-3" key={`${pay}-${invest}`}>
          <label className="text-xs text-ink-subtle">
            {`Take-home pay a month (${currency})`}
            <input type="number" name="pay" min={1} step="any" required defaultValue={pay} className={input} />
          </label>
          <label className="text-xs text-ink-subtle">
            {`Invested a month (${currency})`}
            <input type="number" name="invest" min={0} step="any" required defaultValue={invest} className={input} />
          </label>
          <button className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700">Try it</button>
          <p className="text-xs text-ink-subtle basis-full">
            {`${plan.usualPay == null ? `Your last months don't all have a salary saved, so enter what arrives in your account.${plan.pastPay == null ? "" : ` The lowest of the last three saved was ${full(plan.pastPay)}.`}` : "Pay starts at the lowest of your last three monthly salaries, after tax."} Investing starts at ${full(plan.usualInvest)}, what you put into funds and shares over the last year, spread over 12 months.`}
          </p>
        </form>
        <section className="mb-6">
          <h2 className="display text-xl mb-3">What changes</h2>
          <Table
            head={[currency, `Old plan, ${month(today.slice(0, 7))}`, "New plan"]}
            numeric={[1, 2]}
            empty=""
            rows={[
              line("Savings", was?.saving_balance, next.starting.savings),
              line("Shares", was?.stock_balance, next.starting.stock),
              line("Provident fund", was?.pvd_balance, next.starting.pvd),
              line("Funds", was?.ssf_rmf_balance, next.starting.ssf_rmf),
              line("Pay a month, after tax", was && was.net_pay + was.rmf_esg, pay),
              line("Invested a month", was?.rmf_esg, first.rmf_esg),
              line("Into the provident fund a month", was && was.provident + was.employer, first.provident + first.employer),
              line("Spending a month", was?.expenses, first.expenses),
              line("Left over a month", was?.net_cash_save, first.net_cash_save),
            ]}
          />
          <p className="text-xs text-ink-subtle mt-2">
            {`${plan.hasBudget ? "Spending comes from your saved budget." : "No budget is saved ahead, so spending stays as the old plan had it."} Growth rates and the ${full(old.income.salary_annual_raise_pct * 100)}% raise each January stay the same; the first raise is a year after the start.${plan.fund > 0 ? " Money going into your provident fund is counted on top of your take-home pay, your part and your employer's together, as in the old plan." : ""}`}
          </p>
        </section>
        <p className="text-sm text-ink-subtle mb-3">
          {`This replaces your saved projection${plan.budgets.length > 0 ? ` and moves the net worth targets of ${plan.budgets.length} budget ${plan.budgets.length === 1 ? "month" : "months"}. Your spending lines stay as they are` : ""}. Projection will show ${month(next.start_month)} onwards; earlier months stay on Budget and Monthly review.`}
        </p>
        {steady ? (
          <PlanRestartButton pay={pay} invest={invest} seen={plan.updatedAt} />
        ) : (
          <p className="text-sm">Enter your take-home pay above and press Try it first.</p>
        )}
      </>
    );
  }

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Restart your projection</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-3xl w-full mx-auto">{body}</main>
    </AppShell>
  );
}
