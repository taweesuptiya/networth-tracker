import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import {
  breakEvenRate,
  compareOffer,
  firstPaymentMonth,
  paymentFor,
  payoff,
  readNumber,
  worthMovingBelow,
  yearsAndMonths,
  type Payoff,
} from "@/lib/payoff";

const EXTRA_MONTHLY = [5_000, 10_000, 20_000, 50_000];
const EXTRA_ONCE = [100_000, 500_000, 1_000_000];
const RATE_RISES = [0.5, 1, 2, 3];
const OFFER_YEARS = 3;
const MAX_COSTS = 100_000_000;

type Asked = { stay?: string; offer?: string; costs?: string; years?: string };

type Loan = {
  id: string;
  workspace_id: string;
  name: string;
  interest_rate: number | null;
  balance: number;
  balance_as_of: string | null;
  next_due_date: string | null;
  next_due_amount: number | null;
};

const full = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 });

const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export default async function PayoffPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (key: string) => {
    const v = params[key];
    return (Array.isArray(v) ? v[0] : v)?.slice(0, 15);
  };
  const asked: Asked = { stay: one("stay"), offer: one("offer"), costs: one("costs"), years: one("years") };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, loanRes, paymentRes] = await Promise.all([
    supabase.from("workspaces").select("id, base_currency"),
    supabase
      .from("debts")
      .select(
        "id, workspace_id, name, interest_rate, balance, balance_as_of, next_due_date, next_due_amount"
      )
      .eq("debt_type", "home_loan")
      .eq("is_active", true)
      .order("balance", { ascending: false }),
    supabase
      .from("debt_payments")
      .select("debt_id, paid_on, total_paid")
      .order("paid_on", { ascending: false }),
  ]);
  // A failed read must not look like "no loan".
  const failed = workspaceRes.error ?? loanRes.error ?? paymentRes.error;
  if (failed) throw new Error(`Could not load the home loan: ${failed.message}`);

  const currencyOf = new Map(
    (workspaceRes.data ?? []).map((w) => [w.id as string, w.base_currency as string])
  );
  const loans = (loanRes.data ?? []) as Loan[];
  const lastPaid = new Map<string, number>();
  for (const p of paymentRes.data ?? []) {
    if (!lastPaid.has(p.debt_id)) lastPaid.set(p.debt_id, Number(p.total_paid));
  }

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Loan payoff</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          When the home loan ends if nothing changes, and what would move that date. These are
          estimates: the bank works out interest by the day and can change the rate or the payment.{" "}
          <Link href="/debt" className="underline hover:text-ink">
            Back to Debt &amp; Equity
          </Link>
        </p>
        {loans.length === 0 && (
          <p className="card-surface rounded-2xl p-4 text-sm text-ink-subtle">
            No active home loan recorded.
          </p>
        )}
        {loans.map((loan) => (
          <LoanPlan
            key={loan.id}
            loan={loan}
            asked={asked}
            payment={loan.next_due_amount == null ? (lastPaid.get(loan.id) ?? null) : Number(loan.next_due_amount)}
            currency={currencyOf.get(loan.workspace_id) ?? "THB"}
          />
        ))}
      </main>
    </AppShell>
  );
}

function LoanPlan({
  loan,
  asked,
  payment,
  currency,
}: {
  loan: Loan;
  asked: Asked;
  payment: number | null;
  currency: string;
}) {
  if (loan.interest_rate == null || payment == null || !loan.balance_as_of) {
    return (
      <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
        {loan.name} needs a rate, a balance date and a monthly payment before its end date can be
        worked out.
      </p>
    );
  }
  const balance = Number(loan.balance);
  const rate = Number(loan.interest_rate);
  const firstMonth = firstPaymentMonth(loan.balance_as_of, loan.next_due_date);
  const plan = (change: { payment?: number; rate?: number; once?: number }) =>
    payoff({ balance, rate, payment, firstMonth, ...change });
  const now = plan({});
  const limit = breakEvenRate(balance, payment);

  const saving = (p: Payoff | null) => [
    p ? month(p.endMonth) : "Not within 100 years",
    p && now ? yearsAndMonths(now.months - p.months) : "—",
    full(p?.interest ?? null),
    p && now ? full(now.interest - p.interest) : "—",
  ];
  const savingHead = ["Loan ends", "Sooner by", `Interest left (${currency})`, "Interest saved"];

  return (
    <div className="mb-10">
      <h2 className="text-sm text-ink-subtle mb-3">{loan.name}</h2>
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
        <StatCard
          label="Still owed"
          value={full(balance)}
          unit={currency}
          sub={`On ${day(loan.balance_as_of)}, at ${rate.toFixed(2)}%`}
        />
        <StatCard
          label="Last payment"
          value={now ? month(now.endMonth) : "Over 100 years"}
          sub={
            now
              ? `${yearsAndMonths(now.months)} of ${full(payment)} a month`
              : `${full(payment)} a month barely covers the interest, or doesn't`
          }
        />
        <StatCard
          label="Interest still to pay"
          value={full(now?.interest ?? null)}
          unit={currency}
          sub="From the next payment to the last"
        />
      </section>

      <section className="mb-6">
        <h2 className="display text-xl mb-3">Paying more each month</h2>
        <Table
          head={["Extra a month", ...savingHead]}
          numeric={[0, 3, 4]}
          empty=""
          rows={EXTRA_MONTHLY.map((extra) => ({
            key: String(extra),
            cells: [full(extra), ...saving(plan({ payment: payment + extra }))],
          }))}
        />
      </section>

      <section className="mb-6">
        <h2 className="display text-xl mb-3">Paying a lump sum now</h2>
        <Table
          head={["Paid once", ...savingHead]}
          numeric={[0, 3, 4]}
          empty=""
          rows={EXTRA_ONCE.filter((once) => once < balance).map((once) => ({
            key: String(once),
            cells: [full(once), ...saving(plan({ once }))],
          }))}
        />
        <p className="text-xs text-ink-subtle mt-2">
          Assumes the monthly payment stays at {full(payment)}. Ask the bank first whether paying
          early has a fee.
        </p>
      </section>

      <OfferCheck asked={asked} balance={balance} rate={rate} payment={payment} currency={currency} />

      <section className="mb-6">
        <h2 className="display text-xl mb-1">If the rate goes up</h2>
        {limit != null && (
          <p className="text-xs text-ink-subtle mb-3">
            Above about {limit.toFixed(2)}%, {full(payment)} a month no longer covers the interest,
            and the loan would grow.
          </p>
        )}
        <Table
          head={[
            "Rate",
            `Loan ends at ${full(payment)} a month`,
            `Interest left (${currency})`,
            "Payment to keep today's end date",
          ]}
          numeric={[0, 2, 3]}
          empty=""
          rows={[0, ...RATE_RISES].map((rise) => {
            const p = plan({ rate: rate + rise });
            return {
              key: String(rise),
              cells: [
                `${(rate + rise).toFixed(2)}%`,
                p ? month(p.endMonth) : "Not within 100 years",
                full(p?.interest ?? null),
                rise === 0 ? full(payment) : full(now ? paymentFor(balance, rate + rise, now.months) : null),
              ],
            };
          })}
        />
      </section>
    </div>
  );
}

// Nothing is saved: the form only changes the address.
function OfferCheck({
  asked,
  balance,
  rate,
  payment,
  currency,
}: {
  asked: Asked;
  balance: number;
  rate: number;
  payment: number;
  currency: string;
}) {
  const stayRate = asked.stay?.trim() ? readNumber(asked.stay, 0, 25) : rate;
  const offerRate = readNumber(asked.offer, 0, 25);
  const costs = asked.costs?.trim() ? readNumber(asked.costs, 0, MAX_COSTS) : 0;
  const years = asked.years?.trim() ? readNumber(asked.years, 1, 30) : OFFER_YEARS;
  const wrong = [
    stayRate == null && "your rate",
    offerRate == null && "the offered rate",
    costs == null && "the costs",
    years == null && "the years (1 to 30)",
  ].filter(Boolean);
  const months = Math.round((years ?? OFFER_YEARS) * 12);
  const input = { balance, payment, stayRate: stayRate ?? rate, costs: costs ?? 0, months };
  const o = wrong.length === 0 ? compareOffer({ ...input, offerRate: offerRate! }) : null;
  const below = wrong.length === 0 ? worthMovingBelow(input) : null;
  const period = yearsAndMonths(months);
  const box = "block mt-1 w-32 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm text-ink";
  const fields = [
    { name: "stay", label: "Your rate (%)", value: asked.stay || rate.toFixed(2) },
    { name: "offer", label: "Offered rate (%)", value: asked.offer ?? "" },
    { name: "costs", label: `Costs of moving (${currency})`, value: asked.costs ?? "" },
    { name: "years", label: "Years to compare", value: asked.years || String(OFFER_YEARS) },
  ];

  return (
    <section className="mb-6" id="offer">
      <h2 className="display text-xl mb-1">Is a new rate worth it?</h2>
      <p className="text-xs text-ink-subtle mb-3 max-w-3xl">
        {`Compares a bank's offer with the loan you have, paying ${full(payment)} a month either way. If your rate is about to change, type the new one under "Your rate". Compare only the years each rate is promised for.`}
      </p>
      <div className="card-surface rounded-2xl p-5">
        <form action="#offer" className="flex flex-wrap items-end gap-3">
          {fields.map((f) => (
            <label key={f.name} className="text-xs text-ink-subtle">
              {f.label}
              <input name={f.name} inputMode="decimal" defaultValue={f.value} className={box} />
            </label>
          ))}
          <button className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper">Compare</button>
        </form>
        <div aria-live="polite" className="text-sm mt-4 space-y-1">
          {asked.offer != null && wrong.length > 0 && <p>{`Check ${wrong.join(" and ")}.`}</p>}
          {o && (
            <>
              <p className="font-medium">
                {o.net > 0
                  ? `Moving keeps about ${full(o.net)} ${currency} over ${period}, after its costs.`
                  : o.net < 0
                    ? `Moving loses about ${full(-o.net)} ${currency} over ${period}.`
                    : `Moving makes no difference over ${period}.`}
              </p>
              <p>{`Interest: ${full(o.stay)} if you stay, ${full(o.move)} if you move.`}</p>
              {(costs ?? 0) > 0 && (
                <p>
                  {o.paidBackIn == null
                    ? `The costs aren't earned back within ${period}.`
                    : `The costs are earned back after ${yearsAndMonths(o.paidBackIn)}.`}
                </p>
              )}
              {(costs ?? 0) > 0 && (
                <p>
                  {below == null
                    ? "With these costs, no offered rate would be worth it."
                    : `With these costs, an offer is worth it at ${below.toFixed(2)}% or lower.`}
                </p>
              )}
              {o.growsAt.map((r) => (
                <p key={r}>
                  {`At ${r.toFixed(2)}%, ${full(payment)} a month doesn't cover the interest. The loan would grow, so expect the bank to ask for a higher payment.`}
                </p>
              ))}
            </>
          )}
        </div>
      </div>
      <p className="text-xs text-ink-subtle mt-2 max-w-3xl">
        Ask both banks for every cost: closing the old loan early, valuation, registering the new mortgage and insurance.
        Your own bank may also lower the rate if you ask.
      </p>
    </section>
  );
}

function StatCard({
  label,
  value,
  unit,
  sub,
}: {
  label: string;
  value: string;
  unit?: string;
  sub: string;
}) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p className="metric text-2xl mt-3 whitespace-nowrap">
        {value} {unit && <span className="text-xs text-ink-subtle">{unit}</span>}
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
