import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import {
  breakEvenRate,
  firstPaymentMonth,
  paymentFor,
  payoff,
  yearsAndMonths,
  type Payoff,
} from "@/lib/payoff";

const EXTRA_MONTHLY = [5_000, 10_000, 20_000, 50_000];
const EXTRA_ONCE = [100_000, 500_000, 1_000_000];
const RATE_RISES = [0.5, 1, 2, 3];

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

export default async function PayoffPage() {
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
  payment,
  currency,
}: {
  loan: Loan;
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
