import { PhoneFold } from "@/components/phone-fold";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import { StatCard, Table } from "@/components/page-parts";
import { WhatIfChart, type FuturePoint } from "@/components/what-if-chart";
import { calculateEol, plannedBy, sharePriceFx, type EolConfig } from "@/lib/eol-projection";
import { outOfDate } from "@/lib/marriage-plan";
import { valueInBase, type AssetRow } from "@/lib/money";
import { firstPaymentMonth, payoff, paymentFor } from "@/lib/payoff";
import { loadRealSpending } from "@/lib/real-spending-load";
import { KEYS, NO_CHANGE, applyChange, costGap, isChanged, outcome, parseChange, runPlan, type Change } from "@/lib/what-if";

const CHART_TO_AGE = 60;
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const millions = (n: number) => `${(n / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 })}M`;
const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm block mt-1 w-full";

const FIELDS: { key: (typeof KEYS)[number]; label: string; step: number; hint?: "ret" | "rise" }[] = [
  { key: "ret", label: "Return on investments, % a year", step: 0.5, hint: "ret" },
  { key: "rise", label: "Pay rise, % a year", step: 0.5, hint: "rise" },
  { key: "stop", label: "Stop work at age", step: 1 },
  { key: "extra", label: "Extra income a year, before tax", step: 10000 },
  { key: "spend", label: "Living costs, % more or less", step: 5 },
  { key: "cost", label: "A one-off cost", step: 10000 },
  { key: "costYear", label: "Year of that cost", step: 1 },
  { key: "rate", label: "Home loan rate, points up or down", step: 0.25 },
];
const EXAMPLES = [
  { label: "Stop work at 50, or at 55", query: "a_stop=50&b_stop=55" },
  { label: "Smaller pay rises", query: "a_rise=5&b_rise=3" },
  { label: "Weaker markets", query: "a_ret=3&b_ret=1" },
  { label: "Loan rate up 1 or 2 points", query: "a_rate=1&b_rate=2" },
];

function describe(c: Change, currency: string, nextYear: number): string {
  const parts: string[] = [];
  const signed = (n: number) => `${n > 0 ? "+" : "−"}${full(Math.abs(n))}`;
  if (c.stop != null) parts.push(`stop work at ${c.stop}`);
  if (c.rise != null) parts.push(`pay rises of ${c.rise}%`);
  if (c.ret != null) parts.push(`returns of ${c.ret}%`);
  if (c.extra) parts.push(`${signed(c.extra)} ${currency} income a year`);
  if (c.spend) parts.push(`living costs ${c.spend > 0 ? "up" : "down"} ${Math.abs(c.spend)}%`);
  if (c.cost) parts.push(`a cost of ${full(c.cost)} ${currency} in ${c.costYear ?? nextYear}`);
  if (c.rate) parts.push(`loan rate ${c.rate > 0 ? "up" : "down"} ${Math.abs(c.rate)} ${Math.abs(c.rate) === 1 ? "point" : "points"}`);
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

type Loan = {
  name: string;
  interest_rate: number | null;
  balance: number;
  balance_as_of: string | null;
  next_due_date: string | null;
  next_due_amount: number | null;
  secured_asset_id: string | null;
};
type Asset = AssetRow & { id: string; name: string; workspace_id: string };

// Read-only: the form only changes the address, so a comparison can be bookmarked.
export default async function WhatIfPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, planRes, loanRes, assetRes, owedRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase.from("eol_projections").select("workspace_id, config"),
    supabase
      .from("debts")
      .select("name, interest_rate, balance, balance_as_of, next_due_date, next_due_amount, secured_asset_id")
      .eq("debt_type", "home_loan")
      .eq("is_active", true)
      .order("balance", { ascending: false }),
    supabase.from("assets").select("id, name, workspace_id, units, price_per_unit, manual_value, currency"),
    supabase.from("debts").select("workspace_id, balance").eq("is_active", true),
  ]);
  const failed = workspaceRes.error ?? planRes.error ?? loanRes.error ?? assetRes.error ?? owedRes.error;
  if (failed) throw new Error(`Could not load your plan: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string; usd_to_thb: number }[];
  if (workspaces.length === 0) redirect("/");

  const saved = ((planRes.data ?? []) as { workspace_id: string; config: EolConfig }[]).find(
    (p) => (p.config?.rows?.length ?? 0) > 0 && workspaces.some((w) => w.id === p.workspace_id)
  );
  const shell = (body: React.ReactNode) => (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">What if</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">{body}</main>
    </AppShell>
  );
  if (!saved)
    return shell(
      <p className="card-surface rounded-2xl p-5 text-sm">
        Save a long-term plan first, then compare changes to it here.{" "}
        <Link href="/eol" className="underline hover:text-ink">
          Make a plan
        </Link>
      </p>
    );

  const owner = workspaces.find((w) => w.id === saved.workspace_id)!;
  const currency = owner.base_currency;
  const usdToThb = Number(owner.usd_to_thb ?? 32.33);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const thisYear = Number(today.slice(0, 4));
  const lastYear = saved.config.birthYear + saved.config.endAge;
  const plan: EolConfig = { ...saved.config, rows: saved.config.rows.filter((r) => r.year <= lastYear) };
  const fx = sharePriceFx(plan.sharePriceCurrency, currency, usdToThb);
  const calculate = (c: EolConfig) => calculateEol(c, fx);
  const params = await searchParams;

  const loan = ((loanRes.data ?? []) as Loan[])[0] ?? null;
  // The bank usually raises the payment to keep the end date, so that is what a change costs.
  const loanChange = (points: number) => {
    if (!loan || !points || !loan.next_due_amount) return null;
    const rate = Number(loan.interest_rate ?? 0);
    const firstMonth = firstPaymentMonth(loan.balance_as_of ?? today, loan.next_due_date);
    const now = payoff({ balance: Number(loan.balance), rate, payment: Number(loan.next_due_amount), firstMonth });
    if (!now) return null;
    const payment = paymentFor(Number(loan.balance), Math.max(0, rate + points), now.months);
    const before = paymentFor(Number(loan.balance), rate, now.months);
    if (payment == null || before == null) return null;
    return { extraPerYear: (payment - before) * 12, lastYear: Number(now.endMonth.slice(0, 4)) };
  };

  const changes = { a: parseChange(params, "a"), b: parseChange(params, "b") };
  const assets = (assetRes.data ?? []) as Asset[];
  const owed = (owedRes.data ?? []).filter((d) => d.workspace_id === owner.id).reduce((s, d) => s + Number(d.balance), 0);
  const worthNow = assets
    .filter((a) => a.workspace_id === owner.id)
    .reduce((s, a) => s + valueInBase(a, currency, usdToThb), -owed);
  // A plan far from what is owned would answer every question from the wrong start.
  const planned = plannedBy(calculate(plan), plan.startNW, today);
  const gap = planned != null && outOfDate(planned, worthNow) ? worthNow - planned : 0;
  const run = (c: Change) => runPlan(applyChange(plan, c, thisYear, loanChange(c.rate)), c, thisYear, calculate, gap);
  const base = run(NO_CHANGE);
  const futures = [
    { key: "plan" as const, name: "Your plan", change: null as Change | null, rows: base },
    ...(["a", "b"] as const)
      .filter((k) => isChanged(changes[k]))
      .map((k) => ({
        key: k,
        name: describe(changes[k], currency, thisYear + 1),
        change: changes[k] as Change | null,
        rows: run(changes[k]),
      })),
  ];
  const ageNow = thisYear - plan.birthYear;
  const ages = [40, 50, 60, plan.endAge].filter((a, i, all) => a > ageNow && a <= plan.endAge && all.indexOf(a) === i);
  const results = futures.map((f) => ({ ...f, out: outcome(f.rows, ages, plan.defaultTaxRate, thisYear) }));
  const at = (key: "a" | "b", year: number) =>
    futures.find((f) => f.key === key)?.rows.find((r) => r.year === year)?.netWorth ?? null;
  const points: FuturePoint[] = base
    .filter((r) => r.year >= thisYear && r.age <= Math.max(CHART_TO_AGE, ageNow + 10))
    .map((r) => ({ year: r.year, age: r.age, plan: r.netWorth, a: at("a", r.year), b: at("b", r.year) }));

  const home = loan ? assets.find((a) => a.id === loan.secured_asset_id) : undefined;
  const homeValue = home ? valueInBase(home, currency, usdToThb) : 0;
  const drop = Math.min(100, Math.max(0, Number(params.drop) || 0));
  const equity = homeValue - Number(loan?.balance ?? 0);
  const equityAfter = equity - (homeValue * drop) / 100;
  const flatRise = plan.globalSalaryUpliftPct;
  const real = await loadRealSpending(owner.id);
  const costs = costGap(plan, thisYear, real?.average ?? null);

  return shell(
    <>
      <p className="text-sm text-ink-subtle mb-4 max-w-3xl">
        Compare your long-term plan with one or two changes. Changes start next year, and your saved plan stays as it is.{" "}
        <Link href="/eol" className="underline hover:text-ink">
          Edit the plan
        </Link>
      </p>
      {planned != null && gap !== 0 && (
        <p className="card-surface rounded-2xl p-4 mb-6 text-sm">
          {`Your plan expects ${millions(planned)} ${currency} by now, but ${owner.name} is worth ${millions(worthNow)} today${owed > 0 ? ", after debts" : ""}. So every line below starts from what you own, with pay and costs as planned. Your saved plan still has the old figure. `}
          <Link href={`/eol?ws=${owner.id}`} className="underline hover:text-ink">
            Start the plan from today
          </Link>
        </p>
      )}

      {real && costs && (
        <p className="card-surface rounded-2xl p-4 mb-6 text-sm">
          {`Your plan has living costs of ${full(costs.planned)} ${currency} a month this year. You really spent ${full(real.average)} a month, over ${real.months} full ${real.months === 1 ? "month" : "months"}. `}
          <Link href={`/what-if?a_spend=${costs.percent}#results`} className="underline hover:text-ink">
            See the plan with what you really spend
          </Link>
        </p>
      )}

      <nav aria-label="Examples" className="flex flex-wrap gap-2 mb-4">
        {EXAMPLES.filter((e) => loan || !e.query.includes("rate")).map((e) => (
          <Link
            key={e.query}
            href={`/what-if?${e.query}#results`}
            className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 hover:text-ink"
          >
            {e.label}
          </Link>
        ))}
      </nav>
      <form key={JSON.stringify(params)} action="/what-if#results" className="mb-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-3">
          {(["a", "b"] as const).map((k) => {
            const box = (
            <fieldset key={k} className="card-surface rounded-2xl p-5">
              <legend className="sr-only">{k === "a" ? "First change" : "Second change"}</legend>
              <h2 className="font-medium mb-3">{k === "a" ? "First change" : "Second change"}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {FIELDS.filter((f) => loan || f.key !== "rate").map((f) => (
                  <label key={f.key} className="text-xs text-ink-subtle">
                    {f.label}
                    <input
                      type="number"
                      name={`${k}_${f.key}`}
                      step="any"
                      defaultValue={typeof params[`${k}_${f.key}`] === "string" ? (params[`${k}_${f.key}`] as string) : ""}
                      placeholder={
                        f.hint === "ret" ? `${plan.returnRate} in your plan` : f.hint === "rise" && flatRise ? `${flatRise} in your plan` : ""
                      }
                      className={field}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            );
            return k === "a" ? (
              box
            ) : (
              <PhoneFold
                key={k}
                title="Second change"
                answer={isChanged(changes.b) ? describe(changes.b, currency, thisYear + 1) : "Add one to compare two at once."}
                startOpen={isChanged(changes.b)}
              >
                {box}
              </PhoneFold>
            );
          })}
        </div>
        {drop > 0 && <input type="hidden" name="drop" value={drop} />}
        <div className="flex flex-wrap gap-2">
          <button className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper">Compare</button>
          <Link href="/what-if" className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700">
            Clear
          </Link>
        </div>
      </form>

      <section id="results" className="mb-6 scroll-mt-6">
        <h2 className="display text-xl mb-3">
          {`${owner.name} net worth to age ${points[points.length - 1]?.age ?? CHART_TO_AGE}, ${currency}`}
        </h2>
        <WhatIfChart data={points} names={futures.map((f) => ({ key: f.key, name: f.name }))} currency={currency} />
      </section>
      <section className="mb-6">
        <Table
          head={["", ...results.map((r) => r.name)]}
          numeric={results.map((_, i) => i + 1)}
          empty=""
          rows={[
            ...ages.map((age, i) => ({
              key: `at${age}`,
              cells: [
                `Net worth at ${age}`,
                ...results.map((r) => {
                  const n = r.out.at[i].netWorth;
                  const plain = results[0].out.at[i].netWorth;
                  if (n == null) return "—";
                  // Under 0.1M either way would show as no difference.
                  const gap = plain == null || !r.change ? "" : Math.abs(n - plain) < 5e4 ? " (same)" : ` (${n - plain < 0 ? "−" : "+"}${millions(Math.abs(n - plain))})`;
                  return millions(n) + gap;
                }),
              ],
            })),
            {
              key: "free",
              cells: ["Returns cover living costs from age", ...results.map((r) => (r.out.freeAge == null ? "Not by the end" : String(r.out.freeAge)))],
            },
            {
              key: "broke",
              cells: ["Money runs out at age", ...results.map((r) => (r.out.brokeAge == null ? "Never" : String(r.out.brokeAge)))],
            },
          ]}
        />
        <p className="text-xs text-ink-subtle mt-2 max-w-3xl">
          {`Future money, not today's prices: your plan has living costs rising ${plan.colGrowthRate}% a year${flatRise ? ` and pay rising ${flatRise}% a year` : ""} until ${plan.endAge}. A small change in either moves the later figures a lot. `}
          {loan && "The loan rate is charged to this plan in full, with the payment raised to keep the same end date."}
        </p>
      </section>

      {home && loan && (
        <section id="home" className="mb-6 scroll-mt-6">
          <h2 className="display text-xl mb-1">If the {home.name.toLowerCase()} loses value</h2>
          <p className="text-xs text-ink-subtle mb-3">Your long-term plan leaves the home out, so this is shown on its own.</p>
          <form action="/what-if#home" className="flex flex-wrap items-end gap-3 mb-4">
            {KEYS.flatMap((key) =>
              (["a", "b"] as const).map((k) => {
                const v = params[`${k}_${key}`];
                return typeof v === "string" && v ? <input key={`${k}_${key}`} type="hidden" name={`${k}_${key}`} value={v} /> : null;
              })
            )}
            <label className="text-xs text-ink-subtle">
              Price falls by, %
              <input type="number" name="drop" min={0} max={100} step="any" defaultValue={drop || 10} className={field} />
            </label>
            <button className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700">Show</button>
          </form>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <StatCard label="Your share now" value={full(equity)} unit={currency} sub={`Worth ${full(homeValue)}, less ${full(Number(loan.balance))} still owed`} />
            <StatCard
              label={drop > 0 ? `After a ${drop}% fall` : "After a fall"}
              value={drop > 0 ? full(equityAfter) : "—"}
              unit={drop > 0 ? currency : ""}
              negative={equityAfter < 0}
              sub={drop > 0 && equityAfter < 0 ? "You'd owe more than it's worth" : "What you'd have if you sold and cleared the loan"}
            />
            <StatCard
              label="Fall that wipes it out"
              value={homeValue > 0 && equity > 0 ? ((equity / homeValue) * 100).toFixed(1) : "0"}
              unit="%"
              sub="Past this, the loan is bigger than the home's value"
            />
          </div>
        </section>
      )}
    </>
  );
}
