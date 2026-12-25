import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { PAID_BACK_WITHIN_DAYS, ROUNDED_UP_BY, WORK_CATEGORY, summarizeWorkCosts, type WorkTx } from "@/lib/work-costs";

const full = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 });
// Satang matter here: they show which receipt a claim covers.
const exact = (n: number) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const name = (t: WorkTx) => {
  const text = t.description?.trim() || "No description";
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
};

// Read-only: this page never writes. Costs and paybacks can sit in different
// workspaces, so they are always read together.
export default async function WorkCostsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, base_currency").order("name");
  // A failed read must not look like "nothing owed".
  if (workspaceRes.error) throw new Error(`Could not load work costs: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;

  const transactions = await fetchAllRows<WorkTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, tx_type")
      .in("workspace_id", workspaces.map((w) => w.id))
      .eq("category", WORK_CATEGORY)
      .in("tx_type", ["expense", "reimbursement"])
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const s = summarizeWorkCosts(transactions);
  const ahead = s.paidBack - s.cost;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Work costs</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          {`Everything filed under ${WORK_CATEGORY}: what you paid, and what came back. A cost counts as paid back when a payback of the same amount, or up to ${ROUNDED_UP_BY} ${currency} more, arrived within ${PAID_BACK_WITHIN_DAYS} days.`}
        </p>
        {ahead > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            {`${full(ahead)} ${currency} more came back than was spent. Either some costs are filed under another category, or some of this money is pay and should be income. Until it's sorted, your spending looks lower than it was.`}
          </p>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
          <StatCard label="Paid for work" value={s.cost} currency={currency} sub="All costs on record" />
          <StatCard label="Came back" value={s.paidBack} currency={currency} sub="All paybacks on record" />
          <StatCard
            label="Costs with no matching payback"
            value={s.openCostTotal}
            currency={currency}
            sub={`${s.openCosts.length} to check, listed below`}
          />
          <StatCard
            label="Paybacks with no matching cost"
            value={s.otherPaybackTotal}
            currency={currency}
            sub={`${s.otherPaybacks.length} to check, listed below`}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Costs with no matching payback</h2>
          <Table
            head={["Date", "Cost", `Amount (${currency})`]}
            numeric={[2]}
            empty="Every cost has a matching payback."
            rows={s.openCosts.map((t) => ({ key: t.id, cells: [date(t.occurred_at), name(t), exact(t.amount)] }))}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Paybacks with no matching cost</h2>
          <Table
            head={["Date", "Payback", `Amount (${currency})`, "May include"]}
            numeric={[2]}
            empty="Every payback has a matching cost."
            rows={s.otherPaybacks.map(({ payback, mayInclude }) => ({
              key: payback.id,
              cells: [
                date(payback.occurred_at),
                name(payback),
                exact(payback.amount),
                mayInclude.map((c) => `${name(c)}, ${exact(c.amount)}`).join("; ") || "—",
              ],
            }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            &ldquo;May include&rdquo; is a clue, not proof: an earlier cost ending in the same satang, as happens when one
            claim covers several receipts.
          </p>
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Paid back</h2>
          <Table
            head={["Date", "Cost", `Amount (${currency})`, "Came back", "From", "On"]}
            numeric={[2, 3]}
            empty="No cost has a matching payback yet."
            rows={s.matched.map(({ cost, payback }) => ({
              key: cost.id,
              cells: [
                date(cost.occurred_at),
                name(cost),
                exact(cost.amount),
                exact(payback.amount),
                name(payback),
                date(payback.occurred_at),
              ],
            }))}
          />
        </section>
      </main>
    </AppShell>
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
