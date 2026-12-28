import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { LateMonthNote } from "@/components/late-month-note";
import { settledDay } from "@/lib/late-month";
import { loadSpendingDays } from "@/lib/late-month-load";
import { StatCard, Table, ViewLink } from "@/components/page-parts";
import { NO_NAME, reviewYear, sharedWorkspace, summarizeHousehold, type HouseholdTx } from "@/lib/household";

const full = (n: number) => {
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

// Read-only: this page never writes.
export default async function HouseholdPage({ searchParams }: { searchParams: Promise<{ ws?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, targetRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase.from("transactions").select("target_workspace_id").not("target_workspace_id", "is", null),
  ]);
  // A failed read must not look like "nobody paid in".
  const failed = workspaceRes.error ?? targetRes.error;
  if (failed) throw new Error(`Could not load household money: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");

  const params = await searchParams;
  const shared = sharedWorkspace(
    (targetRes.data ?? []).map((r) => r.target_workspace_id as string | null),
    workspaces.map((w) => w.id)
  );
  const active = workspaces.find((w) => w.id === params.ws) ?? workspaces.find((w) => w.id === shared)!;
  const others = workspaces.filter((w) => w.id !== active.id);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const year = reviewYear(today);

  const transactions = await fetchAllRows<HouseholdTx>((from, to) =>
    supabase
      .from("transactions")
      .select(
        "id, workspace_id, occurred_at, amount, direction, tx_type, category, linked_tx_id, target_workspace_id"
      )
      .eq("workspace_id", active.id)
      .gte("occurred_at", `${year}-01-01`)
      .lte("occurred_at", `${year}-12-31`)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const { leftOut } = settledDay(await loadSpendingDays(supabase, [active.id], today), today);
  const s = summarizeHousehold({
    transactions,
    leaveOut: leftOut,
    otherName: others.length === 1 ? `You, from ${others[0].name}` : "You, from your other workspaces",
    today,
  });
  const currency = active.base_currency;
  const recorded = s.months.filter((m) => !m.empty).length;
  const gap = s.settled.months > 0 ? -s.settled.left / s.settled.months : 0;
  const overFull = `${s.settled.months} full ${s.settled.months === 1 ? "month" : "months"}`;
  const nameless = s.sources.find((x) => x.name === NO_NAME);
  const empty = s.months.filter((m) => m.empty).map((m) => month(m.month));

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Household money {year}</h1>
        {workspaces.length > 1 && (
          <nav aria-label="Workspace" className="flex gap-2 mt-3">
            {workspaces.map((w) => (
              <ViewLink key={w.id} href={`/household?ws=${w.id}`} label={w.name} active={w.id === active.id} />
            ))}
          </nav>
        )}
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <LateMonthNote today={today} workspaceId={active.id} />
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          Who paid into {active.name} in {year}, and whether it covered the costs there. Money sent back is taken off,
          and loan payments count in full.{" "}
          <Link href="/savings" className="underline hover:text-ink">
            See Savings
          </Link>
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard
            label="Paid in"
            value={full(s.paidIn)}
            unit={currency}
            sub={`Plus ${full(s.other)} in refunds, interest and other money`}
          />
          <StatCard
            label="Costs"
            value={full(s.costs)}
            unit={currency}
            sub={
              s.noCategoryCosts > 0 ? `${full(s.noCategoryCosts)} of it has no category` : "After money paid back"
            }
          />
          <StatCard
            label={s.left < 0 ? "Short" : "Left over"}
            value={full(Math.abs(s.left))}
            unit={currency}
            negative={s.left < 0}
            sub={
              s.settled.months > 0 && s.settled.months < recorded
                ? `${s.settled.left < 0 ? "Short" : "Left over"} ${full(Math.abs(s.settled.left))} over ${overFull}. The rest is from ${recorded - s.settled.months === 1 ? "a month" : "months"} not finished or not all saved`
                : `Over ${recorded} ${recorded === 1 ? "month" : "months"} with records`
            }
          />
        </section>

        <section className="card-surface rounded-2xl p-5 mb-6 text-sm">
          <h2 className="font-medium mb-2">What to do next</h2>
          <ul className="list-disc pl-5 space-y-2">
            {recorded === 0 ? (
              <li>Nothing is recorded in {active.name} for {year} yet, so there is nothing to compare.</li>
            ) : s.settled.months === 0 ? (
              <li>No full month is saved for {year} yet, so it is too early to say if you pay in enough.</li>
            ) : gap > 0 ? (
              <li>
                {`Paying in about ${full(Math.ceil(gap / 100) * 100)} ${currency} more a month between you would have covered the costs, over ${overFull}.`}
                {s.settled.noCategoryCosts >= -s.settled.left &&
                  ` Sort the costs with no category first: ${full(s.settled.noCategoryCosts)} of them is in those months, and if ${full(-s.settled.left)} turns out to be card bills counted twice, you already pay in enough.`}
              </li>
            ) : (
              <li>{`What was paid in covered the costs, over ${overFull}.`}</li>
            )}
            {nameless && (
              <li>
                {nameless.payments} {nameless.payments === 1 ? "payment has" : "payments have"} no name (
                {full(nameless.paidIn)} {currency}).{" "}
                {s.likely.map((l) => `${l.payments} of them match what ${l.name} usually sends. `)}
                <Link href="/unsorted" className="underline">
                  Name them on Unsorted
                </Link>
              </li>
            )}
            {s.noCategoryCosts > 0 && (
              <li>
                Sort the {full(s.noCategoryCosts)} {currency} of costs with no category. Some look like card bills, so
                read the advice there first.{" "}
                <Link href="/unsorted" className="underline">
                  Open Unsorted
                </Link>
              </li>
            )}
            {empty.length > 0 && (
              <li>
                Nothing is recorded for {empty.join(", ")}, so the totals miss {empty.length === 1 ? "it" : "them"}.{" "}
                <Link href="/coverage" className="underline">
                  See which statements are missing
                </Link>
              </li>
            )}
          </ul>
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Who paid in</h2>
          <Table
            head={["From", "Payments", `Paid in (${currency})`, "Sent back", "Net", "Share"]}
            numeric={[1, 2, 3, 4, 5]}
            empty="Nothing was paid in."
            rows={s.sources.map((x) => ({
              key: x.name,
              cells: [
                x.name,
                String(x.payments),
                full(x.paidIn),
                x.sentBack > 0 ? full(x.sentBack) : "—",
                full(x.net),
                `${x.share.toFixed(0)}%`,
              ],
            }))}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Month by month</h2>
          <Table
            head={["Month", `Paid in (${currency})`, "Other money in", "Costs", "Left over"]}
            numeric={[1, 2, 3, 4]}
            empty="No months yet."
            rows={s.months.map((m) => ({
              key: m.month,
              cells: m.empty
                ? [`${month(m.month)} (no records)`, "—", "—", "—", "—"]
                : [month(m.month), full(m.paidIn), full(m.other), full(m.costs), full(m.left)],
            }))}
          />
          {s.cardBills > 0 && (
            <p className="text-xs text-ink-subtle mt-2">
              {`Card bills of ${full(s.cardBills)} ${currency} are left out of costs, because the purchases on those cards count instead. If a card's purchases were never uploaded, costs here are too low.`}
            </p>
          )}
        </section>
      </main>
    </AppShell>
  );
}
