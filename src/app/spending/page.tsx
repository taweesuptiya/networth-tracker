import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { FirstRows } from "@/components/first-rows";
import { AppShell } from "@/components/app-shell";
import { LateMonthNote } from "@/components/late-month-note";
import { LOOK_BACK_MONTHS, MOST_LEFT_OUT, settledDay } from "@/lib/late-month";
import { LARGE_PAYMENT, fullMonths, lateStarts, summarizeSpending, type Period, type SpendTx } from "@/lib/spending";
import { normalizeCategory, type CategoryAlias } from "@/lib/tx-rules";

const PERIODS = [1, 3, 6];
const LARGE_SHOWN = 30;

const full = (n: number) => {
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const signed = (n: number) => (Math.round(n) > 0 ? `+${full(n)}` : full(n));

const date = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const longMonth = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
const range = (p: Period) =>
  p.months.length === 1 ? month(p.months[0]) : `${month(p.months[0])} to ${month(p.months[p.months.length - 1])}`;

// Read-only: this page never writes.
export default async function SpendingPage({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; months?: string; late?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const months = PERIODS.find((p) => String(p) === params.months) ?? 3;
  // The household's day, not the server's: Bangkok is ahead of UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

  const [workspaceRes, aliasRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase.from("category_aliases").select("workspace_id, alias, category"),
  ]);
  // A failed read must not look like "no spending".
  const failed = workspaceRes.error ?? aliasRes.error;
  if (failed) throw new Error(`Could not load spending: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");

  // No ?ws= (or an unknown one) means Household: every workspace together.
  const active = workspaces.find((w) => w.id === params.ws);
  const inView = active ? [active] : workspaces;
  const viewName = active?.name ?? "Household";
  const currency = inView[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));

  const transactions = await fetchAllRows<SpendTx>((from, to) =>
    supabase
      .from("transactions")
      .select(
        "id, workspace_id, occurred_at, description, amount, direction, tx_type, category, principal_amount, target_workspace_id"
      )
      .in("workspace_id", inView.map((w) => w.id))
      .in("tx_type", ["expense", "reimbursement", "auto"])
      .gte("occurred_at", fullMonths(today, Math.max(2 * months, LOOK_BACK_MONTHS) + MOST_LEFT_OUT).start)
      .lte("occurred_at", fullMonths(today, months).end)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );

  // A month whose statements aren't in yet would look like a drop, so the
  // comparison ends before it unless asked to count it.
  const countLate = params.late === "1";
  const settled = settledDay(transactions.filter((t) => t.tx_type === "expense"), today);
  const s = summarizeSpending({
    transactions,
    aliases: (aliasRes.data ?? []) as (CategoryAlias & { workspace_id: string })[],
    today: countLate ? today : settled.day,
    months,
    household: !active,
    normalize: normalizeCategory,
  });
  const firstDates = await Promise.all(
    inView.map(async (w) => {
      const { data, error } = await supabase
        .from("transactions")
        .select("occurred_at")
        .eq("workspace_id", w.id)
        .order("occurred_at")
        .limit(1);
      if (error) throw new Error(`Could not load spending: ${error.message}`);
      return { name: w.name, first: data?.[0] ? String(data[0].occurred_at) : null };
    })
  );
  const late = lateStarts(firstDates, s.previous.start);
  const change = s.nowPerMonth - s.beforePerMonth;
  const link = (ws: string | undefined, m: number, counted = countLate) =>
    `/spending?${new URLSearchParams({ ...(ws ? { ws } : {}), months: String(m), ...(counted ? { late: "1" } : {}) })}`;
  const lateNames = [...settled.leftOut].reverse().map(longMonth).join(" and ");
  const them = settled.leftOut.length > 1 ? "them" : "it";

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">Spending, {viewName.toLowerCase()}</h1>
          <div className="flex flex-wrap gap-2">
            <nav aria-label="View" className="flex rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
              <ViewLink href={link(undefined, months)} label="Household" active={!active} />
              {[...workspaces].reverse().map((w) => (
                <ViewLink key={w.id} href={link(w.id, months)} label={w.name} active={w.id === active?.id} />
              ))}
            </nav>
            <nav aria-label="Period" className="flex rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
              {PERIODS.map((p) => (
                <ViewLink
                  key={p}
                  href={link(active?.id, p)}
                  label={p === 1 ? "1 month" : `${p} months`}
                  active={p === months}
                />
              ))}
            </nav>
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <LateMonthNote
          today={today}
          workspaceId={active?.id}
          then={
            countLate
              ? { text: "It is counted here, so spending looks lower than it was.", href: link(active?.id, months, false), label: `Leave ${them} out` }
              : { text: `So this page leaves ${lateNames} out.`, href: link(active?.id, months, true), label: `Count ${them} anyway` }
          }
        />
        <p className="text-sm text-ink-subtle mb-4">
          {range(s.current)} compared with {range(s.previous)}. Full months only, after money paid back.
          {!active && " Money sent from one workspace to the other is counted once, where it was spent."}{" "}
          <Link href="/trip" className="underline hover:text-ink">
            See what a trip cost
          </Link>{" or "}
          <Link href="/big-costs" className="underline hover:text-ink">
            plan for big costs
          </Link>{" "}
          <Link href="/categories" className="underline hover:text-ink">
            Tidy your categories
          </Link>
        </p>
        {s.emptyMonths.length > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            No spending is recorded for {s.emptyMonths.map(month).join(", ")}, so the averages here are too low for
            that period.
          </p>
        )}

        {late.length > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            {late.map((w) => `${w.name} records start on ${date(w.first)}`).join(". ")}. Spending before that is
            missing here, so don&apos;t read this comparison as a real rise.
          </p>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard
            label="Average a month"
            value={full(s.nowPerMonth)}
            currency={currency}
            sub={`${full(s.beforePerMonth)} in the period before`}
          />
          <StatCard
            label="Change a month"
            value={signed(change)}
            currency={currency}
            sub={
              s.beforePerMonth > 0
                ? `${signed((change / s.beforePerMonth) * 100)}% against the period before`
                : "Nothing to compare with"
            }
          />
          <StatCard
            label={`Payments over ${full(LARGE_PAYMENT)}`}
            value={full(s.largeTotal)}
            currency={currency}
            sub={`${s.large.length} ${s.large.length === 1 ? "payment" : "payments"} in ${range(s.current)}`}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">By category, average a month</h2>
          <Table
            head={["Category", `${range(s.current)} (${currency})`, range(s.previous), "Change"]}
            numeric={[1, 2, 3]}
            empty={`No spending recorded for ${viewName}.`}
            rows={s.categories.map((c) => ({
              key: c.category,
              cells: [c.category, full(c.now), full(c.before), signed(c.change)],
            }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            Biggest change first. A category below zero had more paid back than spent.
          </p>
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-1">Payments over {full(LARGE_PAYMENT)}</h2>
          <p className="text-xs text-ink-subtle mb-3">
            Housing, the mortgage and business spending are left out. Money friends paid back is not taken off here.
            {s.large.length > 0 &&
              ` Keeping each of these to ${full(LARGE_PAYMENT)} would have saved ${full(s.overLimit)} ${currency}, or about ${full(s.overLimitPerYear)} a year at this pace.`}
          </p>
          <Table
            head={["Date", "Payment", "Category", "Workspace", `Amount (${currency})`]}
            numeric={[4]}
            empty="No payments this large."
            rows={s.large.slice(0, LARGE_SHOWN).map((p) => ({
              key: p.id,
              cells: [
                date(p.date),
                p.description.length > 60 ? `${p.description.slice(0, 60)}…` : p.description,
                p.category,
                nameById.get(p.workspaceId) ?? "—",
                full(p.amount),
              ],
            }))}
          />
          {s.large.length > LARGE_SHOWN && (
            <p className="text-xs text-ink-subtle mt-2">
              This list holds the {LARGE_SHOWN} largest of {s.large.length}.
            </p>
          )}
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
  value: string;
  currency: string;
  sub: string;
}) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p className="metric text-2xl mt-3 whitespace-nowrap">
        {value} <span className="text-xs text-ink-subtle">{currency}</span>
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
    <FirstRows kind="table" total={rows.length}>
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
                  className={`px-3 py-3 ${align(i)}`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </FirstRows>
  );
}
