import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { LateMonthNote } from "@/components/late-month-note";
import { valueInBase, type AssetRow } from "@/lib/money";
import { loadRecords } from "@/lib/records-load";
import { lateChoice, settledDay } from "@/lib/late-month";
import { reviewYear, savingsFrom, summarizeSavings, type SavingsTx } from "@/lib/savings";
import { onlyRecord } from "@/lib/unsorted";

const full = (n: number | null) => {
  if (n == null) return "—";
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const percent = (n: number | null) => (n == null ? "—" : `${n.toFixed(0)}%`);
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

type Workspace = { id: string; name: string; base_currency: string; usd_to_thb: number | null };

// Read-only: this page never writes. Money moves between the workspaces all
// year, so only the household as a whole has a savings rate that means much.
export default async function SavingsPage({ searchParams }: { searchParams: Promise<{ late?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The household's day, not the server's: Bangkok is ahead of UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const year = reviewYear(today);

  const [workspaceRes, assetRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase.from("assets").select("id, workspace_id, units, price_per_unit, manual_value, currency").eq("type", "Cash"),
  ]);
  // A failed read must not look like "nothing saved".
  const failed = workspaceRes.error ?? assetRes.error;
  if (failed) throw new Error(`Could not load savings: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as Workspace[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const byId = new Map(workspaces.map((w) => [w.id, w]));

  const transactions = await fetchAllRows<SavingsTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, amount, direction, tx_type, category, principal_amount, target_workspace_id")
      .in("workspace_id", workspaces.map((w) => w.id))
      .gte("occurred_at", savingsFrom(today))
      .lte("occurred_at", today)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const cash = ((assetRes.data ?? []) as (AssetRow & { workspace_id: string })[])
    .filter((a) => byId.has(a.workspace_id))
    .reduce((sum, a) => sum + valueInBase(a, currency, Number(byId.get(a.workspace_id)?.usd_to_thb ?? 32.33)), 0);
  const countLate = (await searchParams).late === "1";
  const { leftOut } = settledDay(transactions.filter((t) => t.tx_type === "expense"), today);
  const leaveOut = countLate ? [] : leftOut;
  const s = summarizeSavings({ transactions, workspaces, cash, today, leaveOut, real: onlyRecord((await loadRecords()).transactions) });
  const gaps = s.months.filter((m) => m.missing.length > 0);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Savings {year}, household</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <LateMonthNote today={today} then={lateChoice(leftOut, countLate, (c) => (c ? "/savings?late=1" : "/savings"))} />
        <p className="text-sm text-ink-subtle mb-4">
          <Link href="/income" className="underline hover:text-ink">
            See where our income comes from
          </Link>
          {", "}
          <Link href="/household" className="underline hover:text-ink">
            who paid into the household
          </Link>
          {", "}
          <Link href="/reach" className="underline hover:text-ink">
            how much we could get at quickly
          </Link>{" or "}
          <Link href="/goals" className="underline hover:text-ink">
            plan your goals
          </Link>
        </p>
        {gaps.length > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            {gaps
              .map((m) => `${m.missing.join(" and ")} has no records for ${month(m.month)}${s.gaps.includes(m.month) ? ", so that month is left out of the totals" : ", so what was kept then looks higher or lower than it was"}`)
              .join(". ")}
            {". "}
            <Link href="/coverage" className="underline hover:text-ink">
              See which statements are missing
            </Link>
          </p>
        )}

        {s.unsortedSpending > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            {`${full(s.unsortedSpending)} ${currency} of the spending below has no category. If any of it is card bills, and the purchases on those cards are saved too, it is counted twice and you kept more than this page says.`}
          </p>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
          <StatCard label={`Kept in ${year}`} value={full(s.kept)} unit={currency} negative={s.kept < 0} sub={`Earned ${full(s.earned)}, spent ${full(s.spent)}`} />
          <StatCard label="Savings rate" value={percent(s.rate)} unit="" negative={(s.rate ?? 0) < 0} sub="Kept, as a share of what was earned" />
          <StatCard
            label="Kept after the loan"
            value={full(s.kept - s.loanPaidDown)}
            unit={currency}
            negative={s.kept - s.loanPaidDown < 0}
            sub={`${full(s.loanPaidDown)} of what was kept paid down the home loan`}
          />
          <StatCard
            label="Cash would last"
            value={s.coverMonths == null ? "—" : s.coverMonths.toFixed(1)}
            unit={s.coverMonths == null ? "" : "months"}
            negative={false}
            sub={
              s.outgoMonths === 0
                ? "No full month recorded yet"
                : `${full(s.cash)} in cash, ${full(s.outgoPerMonth)} going out a month${s.outgoLow ? `. Up to ${(Math.max(0, s.cash) / s.outgoLow).toFixed(1)} if the unconfirmed payments with no category are card bills counted twice` : ""}`
            }
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Month by month</h2>
          <Table
            head={["Month", `Earned (${currency})`, "Spent", "Kept", "Rate", "Loan paid down", "Kept after the loan"]}
            numeric={[1, 2, 3, 4, 5, 6]}
            empty={`No full month recorded in ${year} yet.`}
            rows={s.months.map((m) => ({
              key: m.month,
              cells: [
                leaveOut.includes(m.month) ? `${month(m.month)} (not all saved)` : s.gaps.includes(m.month) ? `${month(m.month)} (part missing, not counted)` : m.missing.length > 0 ? `${month(m.month)} (part missing)` : month(m.month),
                full(m.earned),
                full(m.spent),
                full(m.kept),
                leaveOut.includes(m.month) || s.gaps.includes(m.month) ? "—" : percent(m.rate),
                full(m.loanPaidDown),
                full(m.kept - m.loanPaidDown),
              ],
            }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            Full months only. Spending is after money paid back, and a loan payment counts only its interest. Money moved
            between workspaces, and money put into or taken out of investments, is neither earned nor spent. Going out a
            month is spending plus the loan paydown, averaged over the last {s.outgoMonths || 6} full months, without a newest month that looks unfinished.
          </p>
        </section>
      </main>
    </AppShell>
  );
}

function StatCard({
  label,
  value,
  unit,
  negative,
  sub,
}: {
  label: string;
  value: string;
  unit: string;
  negative: boolean;
  sub: string;
}) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p
        className={
          "metric text-2xl mt-3 whitespace-nowrap " + (negative ? "text-oxblood-bright" : "")
        }
      >
        {value} <span className="text-xs text-ink-subtle">{unit}</span>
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
