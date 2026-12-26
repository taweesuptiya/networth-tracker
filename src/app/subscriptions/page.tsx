import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { CancelPlanner } from "@/components/cancel-planner";
import { RefileList } from "@/components/refile-list";
import {
  REPEAT_WITHIN_DAYS,
  WINDOW_MONTHS,
  manageLink,
  serviceName,
  summarizeSubscriptions,
  yearStart,
  type SubscriptionTx,
} from "@/lib/subscriptions";

const full = (n: number | null) => (n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 }));
const date = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const STATUS = { repeating: "Repeating", quiet: "No recent charge", once: "Charged in one month" };

type FiledTx = SubscriptionTx & { category: string };

// Rows change only when a button is pressed.
export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, accountRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase.from("accounts").select("id, workspace_id"),
  ]);
  // A failed read must not look like "no subscriptions".
  const failed = workspaceRes.error ?? accountRes.error;
  if (failed) throw new Error(`Could not load subscriptions: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");

  // No ?ws= (or an unknown one) means Household: every workspace together.
  const params = await searchParams;
  const active = workspaces.find((w) => w.id === params.ws);
  const viewName = active?.name ?? "Household";
  const inView = active ? [active] : workspaces;
  const ids = inView.map((w) => w.id);
  const currency = inView[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));
  // The household's day, not the server's: Bangkok is ahead of UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

  const [transactions, used, recorded] = await Promise.all([
    fetchAllRows<FiledTx>((from, to) =>
      supabase
        .from("transactions")
        .select("id, workspace_id, account_id, occurred_at, description, amount, tx_type, category")
        .in("workspace_id", ids)
        .in("category", ["Subscription", "Subscriptions"])
        .in("tx_type", ["expense", "reimbursement"])
        .gte("occurred_at", yearStart(today))
        .lte("occurred_at", today)
        .order("occurred_at")
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<{ id: string; category: string }>((from, to) =>
      supabase
        .from("transactions")
        .select("id, category")
        .in("workspace_id", ids)
        .eq("tx_type", "expense")
        .not("category", "is", null)
        .order("id")
        .range(from, to)
    ),
    Promise.all(
      [
        ...(accountRes.data ?? [])
          .filter((a) => ids.includes(a.workspace_id as string))
          .map((a) => ({ workspace: a.workspace_id as string, account: a.id as string | null })),
        ...ids.map((id) => ({ workspace: id, account: null })), // rows with no account
      ].map(async ({ workspace, account }) => {
        const rows = supabase.from("transactions").select("occurred_at").eq("workspace_id", workspace);
        const { data, error } = await (account ? rows.eq("account_id", account) : rows.is("account_id", null))
          .lte("occurred_at", today)
          .order("occurred_at", { ascending: false })
          .limit(1);
        if (error) throw new Error(`Could not load subscriptions: ${error.message}`);
        return [account ?? workspace, data?.[0] ? String(data[0].occurred_at) : today] as const;
      })
    ),
  ]);
  const s = summarizeSubscriptions({ transactions, today, recordedTo: new Map(recorded) });
  const categories = [...new Set(used.map((r) => r.category.trim()))].filter((c) => c && !/^subscriptions?$/i.test(c)).sort();
  const stopped = s.services.filter((x) => x.status !== "repeating");
  const paying = s.services.filter((x) => x.status === "repeating" && (x.perMonth ?? 0) > 0);
  const repeatTotal = s.repeats.reduce((sum, r) => sum + r.amount, 0);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">Subscriptions, {viewName.toLowerCase()}</h1>
          <nav
            aria-label="View"
            className="flex self-start md:self-auto rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5"
          >
            <ViewLink href="/subscriptions" label="Household" active={!active} />
            {[...workspaces].reverse().map((w) => (
              <ViewLink key={w.id} href={`/subscriptions?ws=${w.id}`} label={w.name} active={w.id === active?.id} />
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard label="Last 12 months" value={s.lastYear} currency={currency} sub={`Since ${date(s.from)}, after refunds`} />
          <StatCard
            label="Repeating, average a month"
            value={s.perMonth}
            currency={currency}
            sub={`${s.repeating} ${s.repeating === 1 ? "service" : "services"}, over the last ${WINDOW_MONTHS} full months`}
          />
          <StatCard
            label="Possible repeat charges"
            value={repeatTotal}
            currency={currency}
            sub={`${s.repeats.length} to check, listed below`}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Services</h2>
          <Table
            head={["Service", "Status", `Last 12 months (${currency})`, "Average a month", "Months charged", "Last charge", "Amount"]}
            numeric={[2, 3, 4, 6]}
            empty={`No subscriptions recorded for ${viewName}.`}
            rows={s.services.map((x) => ({
              key: x.service,
              cells: [
                x.service,
                STATUS[x.status],
                full(x.lastYear),
                full(x.perMonth),
                String(x.monthsCharged),
                date(x.lastDate),
                full(x.lastAmount),
              ],
            }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            Built from transactions in the Subscription category, so a service filed elsewhere is missing. Apple bills
            apps, storage and one-off purchases under one name. &ldquo;No recent charge&rdquo; allows for cards whose
            newest statement isn&apos;t in yet.
          </p>
        </section>

        {paying.length > 0 && (
          <section className="mb-6">
            <h2 className="display text-xl mb-3">What could you stop?</h2>
            <CancelPlanner
              key={viewName}
              currency={currency}
              services={paying.map((x) => ({ service: x.service, perMonth: x.perMonth!, manage: manageLink(x.service) }))}
            />
          </section>
        )}

        <section className="mb-6">
          <h2 className="display text-xl mb-1">Is this a subscription?</h2>
          <p className="text-xs text-ink-subtle mb-3">
            These haven&apos;t repeated lately. If one was a single purchase, move its charges from the last 12 months to
            another category. Yearly plans can stay.
          </p>
          <RefileList
            key={viewName}
            id="services"
            currency={currency}
            categories={categories}
            empty="Every service here is repeating."
            items={stopped.map((x) => {
              const rows = transactions.filter((t) => serviceName(t.description) === x.service);
              return {
                key: x.service,
                title: x.service,
                detail: `${rows.length} ${rows.length === 1 ? "charge" : "charges"}, the last on ${date(x.lastDate)}`,
                amount: full(x.lastYear),
                rows: rows.map((t) => ({ id: t.id, was: { tx_type: t.tx_type, category: t.category } })),
                choices: [],
                other: { label: "Not a subscription: new category" },
              };
            })}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-1">Charges to check</h2>
          <p className="text-xs text-ink-subtle mb-3">
            The same service and amount twice within {REPEAT_WITHIN_DAYS} days. It can be two real purchases, a double
            charge, or one charge saved in both workspaces. If it was charged twice, ask the service or your bank for a
            refund.{" "}
            {s.repeats.some((r) => r.workspaces[0] !== r.workspaces[1]) && (
              <Link href="/saved-twice" className="underline hover:text-ink">
                Fix the ones saved in both workspaces
              </Link>
            )}
          </p>
          <Table
            head={["Service", `Amount (${currency})`, "First", "Again", "Saved in"]}
            numeric={[1]}
            empty="None found."
            rows={s.repeats.map((r, i) => ({
              key: `${r.service}-${r.second}-${i}`,
              cells: [
                r.service,
                full(r.amount),
                date(r.first),
                date(r.second),
                Array.from(new Set(r.workspaces.map((w) => nameById.get(w) ?? "—"))).join(" and "),
              ],
            }))}
          />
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
