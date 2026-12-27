import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { StatCard, Table, ViewLink } from "@/components/page-parts";
import { convertCurrency } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { typedByHand, worthChanges, type ChangeKind, type MonthValue, type OwnedAsset } from "@/lib/worth-change";

const plain = (n: number) => {
  const text = Math.round(n).toLocaleString("en-US");
  return text === "-0" ? "0" : text;
};
const signed = (n: number) => (Math.round(n) > 0 ? `+${plain(n)}` : plain(n));
const monthName = (ym: string, year = true) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

const REASON: Record<ChangeKind, string> = {
  price: "Price moved",
  bought: "Bought or sold",
  cash: "Cash went up or down",
  edited: "Value typed in",
  new: "First recorded this month",
  gone: "No longer recorded",
};

type Asset = OwnedAsset & { workspace_id: string; currency: string };
type Workspace = { id: string; name: string; base_currency: string; usd_to_thb: number | null };

// Read-only: this page never writes.
export default async function WhyChangedPage({ searchParams }: { searchParams: Promise<{ ws?: string; month?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, assetRes, values] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase.from("assets").select("id, workspace_id, name, type, currency"),
    fetchAllRows<MonthValue & { id: string }>((from, to) =>
      supabase
        .from("monthly_asset_snapshots")
        .select("id, asset_id, month, units, price, value")
        .order("month")
        .order("id")
        .range(from, to)
    ),
  ]);
  const failed = workspaceRes.error ?? assetRes.error;
  if (failed) throw new Error(`Could not load your monthly values: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as Workspace[];
  if (workspaces.length === 0) redirect("/");

  const params = await searchParams;
  const active =
    workspaces.find((w) => w.id === params.ws) ??
    workspaces.find((w) => w.name.toLowerCase() === "personal") ??
    workspaces[0];
  const currency = active.base_currency;
  const assets = ((assetRes.data ?? []) as Asset[]).filter((a) => a.workspace_id === active.id);
  const byId = new Map(assets.map((a) => [a.id, a]));
  const own = values
    .filter((v) => byId.has(v.asset_id))
    .map((v) => ({
      ...v,
      value: Number(v.value),
      units: v.units == null ? null : Number(v.units),
      price: v.price == null ? null : Number(v.price),
    }));
  const rate = Number(active.usd_to_thb ?? 32.33);
  const list = worthChanges(assets, own, (n, id) => convertCurrency(n, byId.get(id)!.currency, currency, rate));
  const shown = list.find((m) => m.month === params.month) ?? list[0];
  const typed = typedByHand(assets, own, ["Fund", "Stock"]);
  const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date()).slice(0, 7);
  const link = (month?: string) => `/why-changed?ws=${active.id}${month ? `&month=${month}` : ""}`;
  const hasForeign = assets.some((a) => a.currency !== currency);
  const total = shown ? shown.end - shown.start : 0;
  // Money put in, wherever it came from: purchases and holdings recorded for the first time.
  const putIn = shown ? shown.totals.bought + shown.totals.new + shown.totals.gone : 0;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">Why it changed, {active.name.toLowerCase()}</h1>
          <nav aria-label="View" className="flex self-start md:self-auto rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
            {[...workspaces].reverse().map((w) => (
              <ViewLink key={w.id} href={`/why-changed?ws=${w.id}`} label={w.name} active={w.id === active.id} />
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        {!shown ? (
          <p className="card-surface rounded-2xl p-5 text-sm">
            {own.length === 0
              ? `Nothing is recorded in ${active.name} yet.`
              : `Only ${monthName(own[0].month.slice(0, 7))} is recorded in ${active.name}. This page needs two months to compare, so it starts working next month.`}
          </p>
        ) : (
          <>
            <section className="mb-6">
              <h2 className="display text-xl mb-1">
                {monthName(shown.month)}
                {shown.month === thisMonth ? " so far" : ""}: {signed(total)} {currency}
              </h2>
              <p className="text-sm text-ink-subtle">
                From {plain(shown.start)} at the end of {monthName(shown.from)} to {plain(shown.end)}.
              </p>
            </section>

            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
              <StatCard label="Prices" value={signed(shown.totals.price)} unit={currency} sub="What the market did to units you already had" negative={shown.totals.price < -0.5} />
              <StatCard label="Holdings bought, less sold" value={signed(putIn)} unit={currency} sub="Includes any recorded for the first or last time" negative={putIn < -0.5} />
              <StatCard label="Cash" value={signed(shown.totals.cash)} unit={currency} sub="Moves only when you update the saved balance" negative={shown.totals.cash < -0.5} />
              <StatCard label="Values typed in" value={signed(shown.totals.edited)} unit={currency} sub="Things with no units and price to follow" negative={shown.totals.edited < -0.5} />
            </section>

            <section className="mb-6">
              <h2 className="display text-xl mb-3">What moved in {monthName(shown.month, false)}</h2>
              <Table
                head={["What", "Why", `Change (${currency})`]}
                numeric={[2]}
                empty="Nothing moved this month."
                rows={shown.changes.map((c) => ({ key: `${c.id}-${c.kind}`, cells: [c.name, REASON[c.kind], signed(c.amount)] }))}
              />
              <p className="text-xs text-ink-subtle mt-2">
                Units you buy are counted at the month&apos;s last recorded price, not the exact price you paid. A holding
                recorded for the first time may be one you already owned. Loans aren&apos;t included here.
                {hasForeign && " US dollar holdings use today's saved exchange rate throughout, so currency moves aren't shown."}
              </p>
            </section>

            {typed.length > 0 && (
              <section className="card-surface rounded-2xl p-5 mb-6 text-sm">
                <h2 className="font-medium mb-1">Price moves can&apos;t be followed for {typed.length === 1 ? "one holding" : `${typed.length} holdings`}</h2>
                <p className="text-ink-subtle">
                  {typed.join(", ")}: only a value is saved. Add the units and fund code with Edit on the{" "}
                  <Link href={`/?ws=${active.id}`} className="underline">
                    dashboard
                  </Link>
                  , and the price updates each day.
                </p>
              </section>
            )}

            <section className="mb-6">
              <h2 className="display text-xl mb-3">Month by month</h2>
              <Table
                head={["Month", "Prices", "Bought, less sold", "Cash", "Typed in", "Change", "Worth at the end"]}
                numeric={[1, 2, 3, 4, 5, 6]}
                empty=""
                rows={list.map((m) => ({
                  key: m.month,
                  cells: [
                    m.month === shown.month ? (
                      <strong key="m">{monthName(m.month)}</strong>
                    ) : (
                      <Link key="m" href={link(m.month)} className="underline">
                        {monthName(m.month)}
                      </Link>
                    ),
                    signed(m.totals.price),
                    signed(m.totals.bought + m.totals.new + m.totals.gone),
                    signed(m.totals.cash),
                    signed(m.totals.edited),
                    signed(m.end - m.start),
                    plain(m.end),
                  ],
                }))}
              />
              <p className="text-xs text-ink-subtle mt-2">Choose a month to see what moved in it.</p>
            </section>
          </>
        )}
      </main>
    </AppShell>
  );
}
