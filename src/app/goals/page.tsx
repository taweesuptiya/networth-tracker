import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { LateMonthNote } from "@/components/late-month-note";
import { StatCard } from "@/components/page-parts";
import { SaveGoal } from "@/components/save-goal";
import { planGoals, type GoalNeed, type PlanGoal } from "@/lib/goal-plan";
import { valueInBase, type AssetRow } from "@/lib/money";
import { loadRecords } from "@/lib/records-load";
import { reviewYear, savingsFrom, summarizeSavings, type SavingsTx } from "@/lib/savings";
import { onlyRecord } from "@/lib/unsorted";

const RECENT = 6;
const SAFETY_MONTHS = 3;
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const month = (iso: string) =>
  new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

type Asset = AssetRow & { id: string; name: string; type: string; workspace_id: string };

export default async function GoalsPage({ searchParams }: { searchParams: Promise<{ keep?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, assetRes, goalRes, debtRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase
      .from("assets")
      .select("id, name, type, workspace_id, units, price_per_unit, manual_value, currency")
      .order("name"),
    supabase.from("goals").select("id, workspace_id, name, description, target_amount, target_date, asset_id"),
    supabase.from("debts").select("workspace_id, balance").eq("is_active", true),
  ]);
  const failed = workspaceRes.error ?? assetRes.error ?? goalRes.error ?? debtRes.error;
  if (failed) throw new Error(`Could not load goals: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string; usd_to_thb: number }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const byId = new Map(workspaces.map((w) => [w.id, w]));

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const keep = Math.max(0, Math.floor(Number((await searchParams).keep) || 0));
  const balances = new Map<string, number>();
  const netWorth = new Map<string, number>();
  const assets = ((assetRes.data ?? []) as Asset[]).filter((a) => byId.has(a.workspace_id));
  let cash = 0;
  for (const a of assets) {
    const value = valueInBase(a, currency, Number(byId.get(a.workspace_id)?.usd_to_thb ?? 32.33));
    balances.set(a.id, value);
    netWorth.set(a.workspace_id, (netWorth.get(a.workspace_id) ?? 0) + value);
    if (a.type === "Cash") cash += value;
  }
  // Goals measured against net worth count what is owed.
  for (const d of debtRes.data ?? []) netWorth.set(d.workspace_id, (netWorth.get(d.workspace_id) ?? 0) - Number(d.balance));
  const goals = ((goalRes.data ?? []) as PlanGoal[]).filter((g) => byId.has(g.workspace_id));
  const plan = planGoals({ goals, balances, netWorth, keep, today });

  const transactions = await fetchAllRows<SavingsTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, amount, direction, tx_type, category, principal_amount, target_workspace_id")
      .in("workspace_id", workspaces.map((w) => w.id))
      .gte("occurred_at", savingsFrom(today))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const savings = summarizeSavings({ transactions, workspaces, cash, today, real: onlyRecord((await loadRecords()).transactions) });
  const recent = savings.recent.slice(0, RECENT);
  const kept =
    recent.length > 0 ? recent.reduce((s, m) => s + m.kept - m.loanPaidDown, 0) / recent.length : null;
  const gaps = recent.filter((m) => m.missing.length > 0).length;
  const spare = kept == null ? null : kept - plan.perMonth;
  // What would be left if the unexplained payments were all card bills counted twice.
  const best = spare == null || savings.outgoLow == null ? null : spare + savings.outgoPerMonth - savings.outgoLow;
  const accounts = assets
    .filter((a) => a.type === "Cash")
    .map((a) => ({ id: a.id, label: `${a.name} (${byId.get(a.workspace_id)?.name})` }));
  const accountName = new Map(assets.map((a) => [a.id, `${a.name} (${byId.get(a.workspace_id)?.name})`]));
  const [y, m] = today.split("-").map(Number);
  const inAYear = `${y + 1}-${String(m).padStart(2, "0")}`;
  const hasSafety = goals.some((g) => /safety|emergency/i.test(g.name));

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Goals</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <LateMonthNote today={today} />
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          What to put away each month to reach every goal on time, in both workspaces. When goals share an account, the
          soonest gets the money first. To change or delete a goal, use the{" "}
          <Link href="/" className="underline hover:text-ink">
            dashboard
          </Link>
          .
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard
            label="Needed each month"
            value={full(plan.perMonth)}
            unit={currency}
            sub={plan.goals.length === 0 ? "No goals saved in an account yet" : `For ${plan.goals.length} ${plan.goals.length === 1 ? "goal" : "goals"} saved in an account`}
          />
          <StatCard
            label="Kept in a usual month"
            value={kept == null ? "—" : full(kept)}
            unit={kept == null ? "" : currency}
            negative={(kept ?? 0) < 0}
            sub={
              kept == null
                ? "No full month recorded yet"
                : `After spending and loan payments, over ${recent.length} months.${gaps > 0 ? " Some have records missing." : ""} Investments come out of this too`
            }
          />
          <StatCard
            label={spare != null && spare < 0 ? "Short each month" : "Left over each month"}
            value={spare == null ? "—" : full(Math.abs(spare))}
            unit={spare == null ? "" : currency}
            negative={(spare ?? 0) < 0}
            sub={
              spare == null
                ? "Needs a full month of records"
                : plan.goals.length === 0
                  ? spare < 0
                    ? best != null && best >= 0
                      ? `Perhaps ${full(best)} left over instead, see the note below`
                      : "More goes out than comes in, before saving for anything"
                    : "Before saving for any goal"
                  : spare < 0
                    ? "At this pace the goals won't all be reached in time"
                    : "Enough for every goal at this pace"
            }
          />
        </section>

        {savings.unsortedSpending > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm">
            {`${full(savings.unsortedSpending)} ${currency} of spending in ${reviewYear(today)} has no category, so what you keep may be off. ${best == null ? "" : `At best, if the ones not confirmed yet are card bills counted twice, you ${best < 0 ? `are ${full(-best)} short` : `have ${full(best)} left over`} each month. `}`}
            <Link href="/unsorted" className="underline hover:text-ink">
              Sort it
            </Link>
          </p>
        )}

        <section className="mb-6">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
            <h2 className="display text-xl">Saving for</h2>
            {plan.goals.length > 0 && (
              <form className="flex items-end gap-2">
                <label className="text-xs text-ink-subtle">
                  Leave in each account for daily costs ({currency})
                  <input
                    type="number"
                    name="keep"
                    min={0}
                    step={1000}
                    defaultValue={keep}
                    className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-32"
                  />
                </label>
                <button className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700">Update</button>
              </form>
            )}
          </div>
          {plan.goals.length === 0 ? (
            <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">
              No goals saved in an account yet. Make one below, or from a{" "}
              <Link href="/trip" className="underline hover:text-ink">
                trip estimate
              </Link>
              .
            </p>
          ) : (
            <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {plan.goals.map((g) => (
                <GoalCard key={g.goal.id} g={g} currency={currency} where={accountName.get(g.goal.asset_id!) ?? ""} />
              ))}
            </ul>
          )}
        </section>

        {plan.worth.length > 0 && (
          <section className="mb-6">
            <h2 className="display text-xl mb-1">Measured against net worth, after debts</h2>
            <p className="text-xs text-ink-subtle mb-3">
              These have no account, so they aren&apos;t in the monthly amount. For something you&apos;ll pay for, choose
              an account on the dashboard.
            </p>
            <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {plan.worth.map((g) => (
                <GoalCard key={g.goal.id} g={g} currency={currency} where={`${byId.get(g.goal.workspace_id)?.name} net worth`} />
              ))}
            </ul>
          </section>
        )}

        {!hasSafety && savings.outgoPerMonth > 0 && (
          <section className="card-surface rounded-2xl p-5 mb-6">
            <h2 className="font-medium mb-1">Start a safety fund</h2>
            <p className="text-sm text-ink-subtle mb-4">
              {`${SAFETY_MONTHS} months of what you usually pay out, at ${full(savings.outgoPerMonth)} ${currency} a month${savings.outgoLow == null ? "" : `, or ${full(savings.outgoLow)} if the unconfirmed payments with no category are card bills counted twice`}. You have ${full(cash)} ${currency} in cash now. Change the amount or date to suit you.`}
            </p>
            <SaveGoal
              name="Safety fund"
              amount={savings.outgoPerMonth * SAFETY_MONTHS}
              month={inAYear}
              note={`${SAFETY_MONTHS} months of costs`}
              accounts={accounts}
              currency={currency}
              goalsHref="/goals"
            />
          </section>
        )}
      </main>
    </AppShell>
  );
}

function GoalCard({ g, currency, where }: { g: GoalNeed; currency: string; where: string }) {
  const target = Number(g.goal.target_amount);
  const share = target > 0 ? Math.min(100, (g.saved / target) * 100) : 100;
  const text =
    g.state === "ready"
      ? "You have enough for this."
      : g.state === "late"
        ? `${full(g.left)} ${currency} short, and the date has come. Choose a later month or a smaller amount.`
        : g.state === "no-date"
          ? `${full(g.left)} ${currency} to go. Add a date to see a monthly amount.`
          : `Put away ${full(g.perMonth!)} ${currency} a month for ${g.monthsLeft} ${g.monthsLeft === 1 ? "month" : "months"}.`;
  return (
    <li className="card-surface rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium break-words">{g.goal.name}</p>
          <p className="text-xs text-ink-subtle mt-1">
            {g.goal.target_date ? `By ${month(g.goal.target_date)} · ` : ""}
            {where}
          </p>
        </div>
        <p className="text-sm whitespace-nowrap">
          {full(g.saved)} of {full(target)}
        </p>
      </div>
      <div className="h-1.5 rounded-full bg-paper-darker mt-3 overflow-hidden" aria-hidden="true">
        <div className={"h-full rounded-full " + (g.state === "ready" ? "bg-jade" : "bg-ink")} style={{ width: `${share}%` }} />
      </div>
      <p className={"text-sm mt-3 " + (g.state === "late" ? "text-oxblood-bright" : "")}>{text}</p>
      {g.goal.description && <p className="text-xs text-ink-subtle mt-1">{g.goal.description}</p>}
    </li>
  );
}
