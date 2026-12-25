import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { reviewYear, summarizeInvestments, type Holding, type HoldingSnapshot } from "@/lib/investments";
import { convertCurrency } from "@/lib/money";

const full = (n: number | null) => {
  if (n == null) return "—";
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const percent = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });

type Workspace = { id: string; name: string; base_currency: string; usd_to_thb: number | null };

// Read-only: this page never writes.
export default async function InvestmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The household's day, not the server's: Bangkok is ahead of UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const year = reviewYear(today);

  const [workspaceRes, assetRes, snapshots] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase
      .from("assets")
      .select("id, workspace_id, name, type, units, price_per_unit, manual_value, currency, cost_basis"),
    fetchAllRows<HoldingSnapshot & { id: string }>((from, to) =>
      supabase
        .from("monthly_asset_snapshots")
        .select("id, asset_id, month, units, price, value")
        .gte("month", `${year}-01-01`)
        .order("month")
        .order("id")
        .range(from, to)
    ),
  ]);
  // A failed read must not look like "no investments".
  const failed = workspaceRes.error ?? assetRes.error;
  if (failed) throw new Error(`Could not load investments: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as Workspace[];
  if (workspaces.length === 0) redirect("/");

  // No ?ws= (or an unknown one) means Household: every workspace together.
  const params = await searchParams;
  const active = workspaces.find((w) => w.id === params.ws);
  const viewName = active?.name ?? "Household";
  const inView = active ? [active] : workspaces;
  const currency = inView[0].base_currency;
  const byId = new Map(inView.map((w) => [w.id, w]));

  const s = summarizeInvestments({
    assets: ((assetRes.data ?? []) as Holding[]).filter((a) => byId.has(a.workspace_id)),
    snapshots,
    today,
    toBase: (amount, a) =>
      convertCurrency(amount, a.currency, currency, Number(byId.get(a.workspace_id)?.usd_to_thb ?? 32.33)),
  });
  const since = s.startMonth ? `since ${month(s.startMonth)}` : "";
  const hasForeign = (assetRes.data ?? []).some((a) => byId.has(a.workspace_id) && a.currency !== currency);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">Investments, {viewName.toLowerCase()}</h1>
          <nav
            aria-label="View"
            className="flex self-start md:self-auto rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5"
          >
            <ViewLink href="/investments" label="Household" active={!active} />
            {[...workspaces].reverse().map((w) => (
              <ViewLink key={w.id} href={`/investments?ws=${w.id}`} label={w.name} active={w.id === active?.id} />
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
          <StatCard
            label="Worth now"
            value={s.now}
            currency={currency}
            sub={s.startMonth ? `${full(s.start)} at the first ${year} record, ${month(s.startMonth)}` : "Nothing recorded"}
          />
          <StatCard
            label={`Bought, less sold, ${since}`}
            value={s.added - s.firstRecorded}
            currency={currency}
            sub={
              Math.round(s.firstRecorded) === 0
                ? "No holdings first recorded later"
                : `Plus ${full(s.firstRecorded)} in holdings first recorded after ${month(s.startMonth!)}`
            }
          />
          <StatCard label={`Price moves ${since}`} value={s.priceChange} currency={currency} sub="What prices alone did" />
          <StatCard
            label="Gain on what you paid"
            value={s.gain}
            currency={currency}
            sub={
              s.cost == null
                ? "No cost saved"
                : s.noCost.length > 0
                ? `Paid ${full(s.cost)}. Leaves out ${s.noCost.join(", ")}: no cost saved`
                : `Paid ${full(s.cost)}`
            }
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">What moved each holding {since}</h2>
          <Table
            head={[
              "Holding",
              "Workspace",
              `Start (${currency})`,
              "Added",
              "Price moves",
              "Worth now",
              "Unit price",
              "Paid",
              "Gain",
            ]}
            numeric={[2, 3, 4, 5, 6, 7, 8]}
            empty={`No funds or shares in ${viewName}.`}
            rows={s.holdings.map((h) => ({
              key: h.id,
              cells: [
                h.firstMonth === s.startMonth ? h.name : `${h.name} (from ${month(h.firstMonth)})`,
                byId.get(h.workspaceId)?.name ?? "—",
                full(h.start),
                full(h.added),
                full(h.priceChange),
                full(h.now),
                percent(h.priceReturn),
                full(h.cost),
                full(h.gain),
              ],
            }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            Biggest price move first. Start plus added plus price moves equals worth now. A holding marked
            &ldquo;from&rdquo; a month was first recorded then, so all of it counts as added, even if you owned it
            before. Units bought are counted at that month&apos;s recorded price, not the exact price paid.
            {hasForeign && " US dollar holdings use today's saved exchange rate throughout, so currency moves aren't shown."}
          </p>
        </section>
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
