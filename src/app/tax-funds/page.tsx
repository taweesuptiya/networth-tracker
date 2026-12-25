import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import { summarizeTaxFunds, type FundHolding, type Purchase, type TaxGroup } from "@/lib/tax-funds";

const LABEL: Record<TaxGroup, string> = { esg: "Thai ESG", retirement: "RMF" };

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export default async function TaxFundsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The tax year follows the calendar in Bangkok.
  // January opens on the year just finished; either year is a click away.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const thisYear = Number(today.slice(0, 4));
  const years = [thisYear, thisYear - 1];
  const asked = Number((await searchParams).year);
  const year = years.includes(asked) ? asked : today.slice(5, 7) === "01" ? thisYear - 1 : thisYear;

  const [purchaseRes, assetRes, monthRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, occurred_at, amount, description")
      .eq("tx_type", "asset_buy")
      .gte("occurred_at", `${year}-01-01`)
      .lte("occurred_at", `${year}-12-31`),
    supabase.from("assets").select("id, name, cost_basis").eq("type", "Fund"),
    supabase
      .from("monthly_asset_snapshots")
      .select("asset_id, month")
      .gte("month", `${year}-01-01`)
      .order("month", { ascending: true }),
  ]);
  // A failed read must not look like "nothing bought".
  const failed = purchaseRes.error ?? assetRes.error ?? monthRes.error;
  if (failed) throw new Error(`Could not load fund orders: ${failed.message}`);

  const firstMonth = new Map<string, string>();
  for (const m of monthRes.data ?? []) {
    if (!firstMonth.has(m.asset_id)) firstMonth.set(m.asset_id, m.month.slice(0, 7));
  }
  const s = summarizeTaxFunds({
    purchases: (purchaseRes.data ?? []) as Purchase[],
    holdings: (assetRes.data ?? []).map((a) => ({
      ...a,
      firstMonth: firstMonth.get(a.id) ?? null,
    })) as FundHolding[],
    year,
    firstSavedMonth: monthRes.data?.[0]?.month.slice(0, 7) ?? null,
  });
  const hasLimits = s.groups.every((g) => g.limit != null);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Tax funds {year}</h1>
        <nav aria-label="Year" className="flex gap-2 mt-4">
          {years.map((y) => (
            <Link
              key={y}
              href={`/tax-funds?year=${y}`}
              aria-current={y === year ? "page" : undefined}
              className={
                "px-3 py-1 text-xs rounded-md border transition-colors " +
                (y === year ? "bg-ink text-paper" : "text-ink-subtle hover:text-ink")
              }
            >
              {y}
            </Link>
          ))}
        </nav>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          Thai ESG and RMF orders saved in {year}, next to the yearly deduction limits. A record of
          what was bought, not advice on what to buy.{" "}
          <Link href="/projection" className="underline hover:text-ink">
            Back to Projection
          </Link>
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-3">
          {s.groups.map((g) => (
            <StatCard
              key={g.group}
              label={`${LABEL[g.group]} bought in ${year}`}
              value={full(g.named + g.maybe)}
              unit="THB"
              sub={[
                g.maybe > 0 ? `${full(g.named)} named, ${full(g.maybe)} likely` : null,
                g.limit == null ? null : `${full(g.left ?? 0)} below the ${full(g.limit)} limit`,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </section>
        <div className="text-xs text-ink-subtle mb-6 max-w-3xl space-y-1">
          {hasLimits ? (
            <>
              <p>
                Each limit is also held to 30% of your taxable income, which this app doesn&apos;t
                know. Whichever is lower applies.
              </p>
              <p>
                The RMF limit is shared with your provident fund, pension insurance and similar
                savings. Those aren&apos;t counted here, so the real room is smaller.
              </p>
              <p>
                Orders must go through by 31 December {year}, and fund houses often close earlier. Check
                the cut-off and the rules with yours.
              </p>
            </>
          ) : (
            <p>The limits for {year} haven&apos;t been added to this page yet.</p>
          )}
        </div>

        {s.unnamedTotal > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            {full(s.unnamedTotal)} THB of orders don&apos;t say which fund they bought.{" "}
            {s.likely.map((l) => `${full(l.amount)} likely went to ${l.name}, which first appears in ${year}. `)}
            {s.unexplained > 0 &&
              `${full(s.unexplained)} could be anything, so it isn't counted above.`}
          </p>
        )}

        <h2 className="display text-xl mb-3">Fund orders in {year}</h2>
        <Table
          head={["Date", "Order", "Counts as", "Amount (THB)"]}
          numeric={[3]}
          empty={`No fund orders saved in ${year}.`}
          rows={s.rows.map((r) => ({
            key: r.id,
            cells: [
              day(r.occurred_at),
              r.description ?? "—",
              r.group ? LABEL[r.group] : "Not named",
              full(r.amount),
            ],
          }))}
        />
      </main>
    </AppShell>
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
