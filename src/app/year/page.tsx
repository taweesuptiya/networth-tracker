import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { settledDay } from "@/lib/late-month";
import { loadSpendingDays } from "@/lib/late-month-load";
import { LateMonthNote } from "@/components/late-month-note";
import { StatCard, Table, ViewLink } from "@/components/page-parts";
import { aggregateMonthly, normalizeCategory, type CategoryAlias } from "@/lib/tx-rules";
import { summarizeYear, yearToShow } from "@/lib/year";

const full = (n: number) => {
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
const BIGGEST = 5;

type Tx = {
  id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: "credit" | "debit";
  tx_type: string;
  category: string | null;
  principal_amount: number | null;
  target_workspace_id: string | null;
};

// Read-only: this page never writes.
export default async function YearPage({ searchParams }: { searchParams: Promise<{ ws?: string; year?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  if (workspaceRes.error) throw new Error(`Could not load the year: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const params = await searchParams;
  const active =
    workspaces.find((w) => w.id === params.ws) ??
    workspaces.find((w) => w.name.toLowerCase() === "personal") ??
    workspaces[0];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const year = yearToShow(params.year, today);
  const over = Number(today.slice(0, 4)) > year;

  const [aliasRes, spendingDays, transactions] = await Promise.all([
    supabase.from("category_aliases").select("alias, category").eq("workspace_id", active.id),
    loadSpendingDays(supabase, [active.id], today),
    fetchAllRows<Tx>((from, to) =>
      supabase
        .from("transactions")
        .select("id, occurred_at, description, amount, direction, tx_type, category, principal_amount, target_workspace_id")
        .eq("workspace_id", active.id)
        .gte("occurred_at", `${year}-01-01`)
        .lte("occurred_at", `${year}-12-31`)
        .order("occurred_at")
        .order("id")
        .range(from, to)
    ),
  ]);
  if (aliasRes.error) throw new Error(`Could not load the year: ${aliasRes.error.message}`);
  const aliases = (aliasRes.data ?? []) as CategoryAlias[];
  const rows = transactions.map((t) => ({
    ...t,
    amount: Number(t.amount),
    principal_amount: t.principal_amount == null ? null : Number(t.principal_amount),
    category: normalizeCategory(t.category, aliases),
  }));
  const s = summarizeYear(aggregateMonthly(rows), rows, year, today, settledDay(spendingDays, today).leftOut);
  const spending = rows.filter((t) => t.tx_type === "expense" || (t.tx_type === "auto" && t.direction === "debit"));
  const nameless = spending.filter((t) => !t.category);
  const repaid = rows.filter((t) => t.tx_type === "reimbursement" && !t.category);
  const biggest = [...spending].sort((a, b) => b.amount - a.amount).slice(0, BIGGEST);
  const currency = active.base_currency;
  const link = "underline hover:text-ink";
  const flow: [string, number][] = [
    ["Earned", s.earned],
    ["Moved in, loans included", s.movedIn],
    ["Sold funds and shares", s.sold],
    ["Spent", -s.spent],
    ["Loans paid down", -s.loanPaid],
    ["Moved to your other workspace", -s.movedOut],
    ["Put into funds and shares", -s.bought],
    ["Sent to be invested elsewhere", -s.sentToInvest],
  ];

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">
          {year} in review, {active.name.toLowerCase()}
        </h1>
        <div className="flex flex-wrap gap-3 mt-4">
          <nav aria-label="View" className="flex rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
            {[...workspaces].reverse().map((w) => (
              <ViewLink key={w.id} href={`/year?ws=${w.id}&year=${year}`} label={w.name} active={w.id === active.id} />
            ))}
          </nav>
          <nav aria-label="Year" className="flex rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
            {[Number(today.slice(0, 4)), Number(today.slice(0, 4)) - 1].map((y) => (
              <ViewLink key={y} href={`/year?ws=${active.id}&year=${y}`} label={String(y)} active={y === year} />
            ))}
          </nav>
        </div>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-5xl w-full mx-auto">
        <LateMonthNote today={today} workspaceId={active.id} year={Number(year)} />
        {s.months.length === 0 ? (
          <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">Nothing is recorded for {year}.</p>
        ) : (
          <>
            <p className="text-sm text-ink-subtle mb-6">
              {`${over ? "" : "So far, with the year still running. "}From ${s.months.length} ${s.months.length === 1 ? "month" : "months"} of records, after money paid back. `}
              <Link href={`/review?ws=${active.id}`} className={link}>
                Month by month
              </Link>
            </p>
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
              <StatCard label="Earned" value={full(s.earned)} unit={currency} sub="Pay, interest and other income" />
              <StatCard
                label="Spent"
                value={full(s.spent)}
                unit={currency}
                sub={s.dearest ? `Most in ${month(s.dearest.month)}: ${full(s.dearest.spent)}` : "After money paid back"}
              />
              <StatCard
                label="Put into funds and shares"
                value={full(s.bought)}
                unit={currency}
                sub={
                  s.sold > 0
                    ? `And sold ${full(s.sold)}`
                    : s.earned > 0
                      ? `${((s.bought / s.earned) * 100).toFixed(0)}% of what you earned`
                      : "From saved orders"
                }
              />
            </section>

            <section className="card-surface rounded-2xl p-5 mb-6 text-sm">
              <h2 className="font-medium mb-2">{over ? "To settle" : "To settle before the year ends"}</h2>
              <ul className="list-disc pl-5 space-y-2">
                {nameless.length > 0 && (
                  <li>
                    {`${nameless.length} ${nameless.length === 1 ? "payment has" : "payments have"} no category, ${full(nameless.reduce((a, t) => a + t.amount, 0))} ${currency} in all. `}
                    <Link href="/unsorted" className={link}>
                      Sort them
                    </Link>
                  </li>
                )}
                {repaid.length > 0 && (
                  <li>
                    {`${full(repaid.reduce((a, t) => a + t.amount, 0))} ${currency} was paid back to you with no category. `}
                    <Link href="/unsorted" className={link}>
                      Say what it was for
                    </Link>
                  </li>
                )}
                {s.unsortedIn > 0 && (
                  <li>
                    {`${full(s.unsortedIn)} ${currency} came in without a reason saved, so it isn't counted here. `}
                    <Link href="/unsorted" className={link}>
                      Say what it was
                    </Link>
                  </li>
                )}
                {s.missing.length > 0 && (
                  <li>
                    {`Nothing is recorded for ${s.missing.map(month).join(", ")}. `}
                    <Link href="/coverage" className={link}>
                      See which statements are missing
                    </Link>
                  </li>
                )}
                {!over && (
                  <li>
                    {"Tax funds count for this year only if the order goes through by 31 December. "}
                    <Link href="/tax-funds" className={link}>
                      See what you bought
                    </Link>
                  </li>
                )}
                <li>
                  {"Set next year's budget from what you really spent. "}
                  <Link href={`/budget?ws=${active.id}`} className={link}>
                    Compare them
                  </Link>
                </li>
              </ul>
            </section>

            <section className="mb-6">
              <h2 className="display text-xl mb-3">What came in and where it went</h2>
              <Table
                head={["", `Amount (${currency})`]}
                numeric={[1]}
                empty=""
                rows={[...flow.filter(([, n]) => n !== 0), [s.left < 0 ? "Short" : "Left over", s.left] as [string, number]].map(
                  ([label, n]) => ({ key: label, cells: [label, full(n)] })
                )}
              />
              <p className="text-xs text-ink-subtle mt-2">
                {s.left < 0
                  ? "Short means more went out than came in, so it came from money you already had."
                  : "What's left should have stayed in your accounts."}
                {" Moves between your own accounts and card bills aren't listed, because the card purchases count instead."}
              </p>
            </section>

            <section className="mb-6">
              <h2 className="display text-xl mb-3">Spending by category</h2>
              <Table
                head={["Category", `Spent (${currency})`, "Share", "A month", "Most in one month"]}
                numeric={[1, 2, 3, 4]}
                empty="No spending recorded."
                rows={s.categories.map((c) => ({
                  key: c.category,
                  cells: [
                    c.category,
                    full(c.spent),
                    `${c.share.toFixed(0)}%`,
                    full(c.perMonth),
                    `${full(c.topAmount)} in ${month(c.topMonth).slice(0, 3)}`,
                  ],
                }))}
              />
              {s.fullMonths > 0 && s.fullMonths < s.months.length && (
                <p className="text-xs text-ink-subtle mt-2">
                  {`"A month" is the average of ${s.fullMonths} full ${s.fullMonths === 1 ? "month" : "months"}. ${s.months.length - s.fullMonths === 1 ? "A month" : "Months"} not finished or not all saved would make it look lower.`}
                </p>
              )}
            </section>

            <section className="mb-6">
              <h2 className="display text-xl mb-3">Biggest payments</h2>
              <ul className="card-surface rounded-2xl p-4 text-sm space-y-3">
                {biggest.map((t) => (
                  <li key={t.id} className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 break-words">
                      {t.description || "No description"}
                      <span className="block text-xs text-ink-subtle">
                        {`${Number(t.occurred_at.slice(8, 10))} ${month(t.occurred_at.slice(0, 7))}, ${t.category ?? "no category"}`}
                      </span>
                    </span>
                    <span className="font-mono whitespace-nowrap">{full(t.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </AppShell>
  );
}
