import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { StatCard, Table, ViewLink } from "@/components/page-parts";
import { BOOKING_DAYS, MAX_DAYS, addDays, parseTrip, suggestTrips, summarizeTrip, type TripTx } from "@/lib/trip";

const PAYMENTS_SHOWN = 30;
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string, year = true) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm";
const button = "px-3 py-1.5 rounded-lg text-sm bg-ink text-paper";

// Read-only: the forms here only change the address, never the data.
export default async function TripPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; b?: string | string[]; plan?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, base_currency").order("name");
  if (workspaceRes.error) throw new Error(`Could not load trips: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;

  const params = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const read = (start: string, end: string) =>
    fetchAllRows<TripTx>((from, to) =>
      supabase
        .from("transactions")
        .select("id, workspace_id, occurred_at, description, amount, direction, tx_type, category, target_workspace_id")
        .in("workspace_id", workspaces.map((w) => w.id))
        .in("tx_type", ["expense", "reimbursement", "auto"])
        .gte("occurred_at", start)
        .lte("occurred_at", end)
        .order("occurred_at")
        .order("id")
        .range(from, to)
    );
  const recent = await read(addDays(today, -730), today);
  const found = suggestTrips(recent);
  const asked = parseTrip(params.from, params.to);
  const badDates = !asked && (params.from || params.to);
  const trip = asked ?? found[0] ?? null;
  const chosen = [params.b ?? []].flat();
  const s = trip
    ? summarizeTrip({
        transactions: trip.from < addDays(today, -540) ? await read(addDays(trip.from, -BOOKING_DAYS), trip.to) : recent,
        ...trip,
        chosen,
      })
    : null;
  const plan = Math.min(MAX_DAYS, Math.max(0, Math.floor(Number(params.plan) || 0)));

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Trip cost</h1>
        {found.length > 0 && (
          <nav aria-label="Trips found" className="flex flex-wrap gap-2 mt-3">
            {found.slice(0, 6).map((t) => (
              <ViewLink
                key={t.from}
                href={`/trip?from=${t.from}&to=${t.to}`}
                label={`${date(t.from, false)} to ${date(t.to)}`}
                active={t.from === trip?.from && t.to === trip?.to}
              />
            ))}
          </nav>
        )}
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4 max-w-3xl">
          Everything the household spent between two dates. Trips above were found from payments abroad; change the dates
          if you left earlier or came back later. Housing and work costs are left out.{" "}
          <Link href="/spending" className="underline hover:text-ink">
            Back to Spending
          </Link>
        </p>
        <form className="flex flex-wrap items-end gap-3 mb-6">
          <label className="text-xs text-ink-subtle">
            First day
            <input type="date" name="from" required defaultValue={trip?.from} max={today} className={`${field} block mt-1`} />
          </label>
          <label className="text-xs text-ink-subtle">
            Last day
            <input type="date" name="to" required defaultValue={trip?.to} max={today} className={`${field} block mt-1`} />
          </label>
          <button className={button}>Show trip</button>
        </form>
        {badDates && (
          <p role="alert" className="card-surface rounded-2xl p-4 mb-6 text-sm">
            Those dates can&apos;t be used. Choose a last day on or after the first, at most {MAX_DAYS} days.
          </p>
        )}
        {!s && !badDates && (
          <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">
            No trips abroad were found. Choose the dates of one to see what it cost.
          </p>
        )}

        {s && trip && (
          <>
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
              <StatCard
                label="Trip total"
                value={full(s.total)}
                unit={currency}
                sub={`${full(s.spent)} on the trip and ${full(s.booked)} booked before`}
              />
              <StatCard
                label="A day on the trip"
                value={full(s.perDay)}
                unit={currency}
                sub={
                  s.usualPerDay == null
                    ? "Travel left out"
                    : `Travel left out. ${full(s.usualPerDay)} on a usual day before it, not counting rows with no category`
                }
              />
              <StatCard
                label="Paid back during the trip"
                value={full(s.paidBack)}
                unit={currency}
                sub="Not taken off, as it may be for something else"
              />
            </section>

            <form className="mb-6">
              <input type="hidden" name="from" value={trip.from} />
              <input type="hidden" name="to" value={trip.to} />
              <section className="mb-6">
                <h2 className="display text-xl mb-1">Booked before the trip</h2>
                <p className="text-xs text-ink-subtle mb-3">
                  Travel payments from the {BOOKING_DAYS} days before. Tick the ones for this trip, then add them.
                </p>
                <Table
                  head={["For this trip", "Date", "Payment", `Amount (${currency})`]}
                  numeric={[3]}
                  empty="No travel payments in that time."
                  rows={s.bookings.map((p) => ({
                    key: p.id,
                    cells: [
                      <input
                        key="tick"
                        type="checkbox"
                        name="b"
                        value={p.id}
                        defaultChecked={p.chosen}
                        aria-label={`${p.description} on ${date(p.date)} is for this trip`}
                        className="h-4 w-4"
                      />,
                      date(p.date),
                      p.description.slice(0, 50),
                      full(p.amount),
                    ],
                  }))}
                />
              </section>
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-xs text-ink-subtle">
                  Plan another trip like it, days
                  <input
                    type="number"
                    name="plan"
                    min={1}
                    max={MAX_DAYS}
                    defaultValue={plan || s.days}
                    className={`${field} block mt-1 w-28`}
                  />
                </label>
                <button className={button}>Update total and plan</button>
              </div>
              {plan > 0 && (
                <p className="card-surface rounded-2xl p-4 mt-4 text-sm">
                  {`A trip of ${plan} ${plan === 1 ? "day" : "days"} at this pace costs about ${full((s.spent / s.days) * plan + s.booked)} ${currency}: ${full((s.spent / s.days) * plan)} while you're there and ${full(s.booked)} in the bookings you ticked. Prices and exchange rates will differ.`}
                </p>
              )}
            </form>

            <section className="mb-6">
              <h2 className="display text-xl mb-3">By category, during the trip</h2>
              <Table
                head={["Category", "Payments", `Amount (${currency})`]}
                numeric={[1, 2]}
                empty="Nothing was spent on these dates."
                rows={s.categories.map((c) => ({
                  key: c.category,
                  cells: [c.category, String(c.payments), full(c.amount)],
                }))}
              />
            </section>

            <section className="mb-6">
              <h2 className="display text-xl mb-3">Payments during the trip</h2>
              <Table
                head={["Date", "Payment", "Category", `Amount (${currency})`]}
                numeric={[3]}
                empty="Nothing was spent on these dates."
                rows={s.payments.slice(0, PAYMENTS_SHOWN).map((p) => ({
                  key: p.id,
                  cells: [date(p.date), p.description.slice(0, 50), p.category, full(p.amount)],
                }))}
              />
              <p className="text-xs text-ink-subtle mt-2">
                {s.payments.length > PAYMENTS_SHOWN && `Showing the ${PAYMENTS_SHOWN} largest of ${s.payments.length}. `}
                Payments at home on these dates, such as subscriptions, count too. Cards can post a payment a few days
                late.
              </p>
            </section>
          </>
        )}
      </main>
    </AppShell>
  );
}
