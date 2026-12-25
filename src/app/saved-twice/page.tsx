import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { MATCH_WITHIN_DAYS, findSavedTwice, type SavedTx } from "@/lib/saved-twice";

const full = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const month = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

// Read-only: this page never writes. It compares workspaces with each other,
// so there is no single-workspace view.
export default async function SavedTwicePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  // A failed read must not look like "nothing saved twice".
  if (workspaceRes.error) throw new Error(`Could not load charges: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));

  const transactions = await fetchAllRows<SavedTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, category, linked_tx_id")
      .in("workspace_id", workspaces.map((w) => w.id))
      .eq("tx_type", "expense")
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const s = findSavedTwice(transactions);
  const side = (t: SavedTx) => `${nameById.get(t.workspace_id) ?? "—"} · ${date(t.occurred_at)}`;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Saved twice</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          Charges that look like the same purchase saved in two workspaces: the same amount and shop, within{" "}
          {MATCH_WITHIN_DAYS} days. Each one is counted twice when the workspaces are added together. Nothing is changed
          here: to fix one, delete the copy that doesn&apos;t belong on Transactions.
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
          <StatCard
            label="Counted twice"
            value={s.total}
            currency={currency}
            sub={`${s.pairs.length} ${s.pairs.length === 1 ? "charge" : "charges"} in ${s.months.length} ${s.months.length === 1 ? "month" : "months"}`}
          />
          <div className="card-surface rounded-2xl p-5">
            <p className="text-xs text-ink-subtle mb-3">By month</p>
            {s.months.length === 0 && <p className="text-sm text-ink-subtle">None found.</p>}
            <ul className="text-sm space-y-1">
              {s.months.map((m) => (
                <li key={m.month} className="flex justify-between gap-4">
                  <span>
                    {month(m.month)}, {m.count} {m.count === 1 ? "charge" : "charges"}
                  </span>
                  <span className="whitespace-nowrap">
                    {full(m.total)} {currency}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Charges</h2>
          <Table
            head={["Charge", `Amount (${currency})`, "Saved in", "And in", "First category", "Second category"]}
            numeric={[1]}
            empty="No charge looks saved twice."
            rows={s.pairs.map((p) => {
              const name = p.first.description?.trim() || "No description";
              return {
                key: `${p.first.id}-${p.second.id}`,
                cells: [
                  name.length > 40 ? `${name.slice(0, 40)}…` : name,
                  full(p.amount),
                  side(p.first),
                  side(p.second),
                  p.first.category || "—",
                  p.second.category || "—",
                ],
              };
            })}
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
