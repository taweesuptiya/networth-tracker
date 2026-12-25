import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { summarizeUnsorted, type Clue, type UnsortedTx } from "@/lib/unsorted";

const full = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const COUNTED_AS: Record<string, string> = {
  expense: "Spending",
  auto: "Not decided",
  income: "Income",
  reimbursement: "Payback",
};
const clueText = (clue: Clue) => {
  if (clue?.kind === "card-bill") return `Card bill: the card shows it paid on ${date(clue.paidOn)}`;
  if (clue?.kind === "maybe-card-bill") return "Maybe a card bill: worded like earlier ones";
  if (clue?.kind === "same-as-before")
    return `${clue.category}: same wording and amount ${clue.times === 1 ? "once" : `${clue.times} times`} before`;
  return "—";
};

// Read-only: this page never writes. Clues draw on every workspace, because a
// bill is often paid from one and the card kept in the other.
export default async function UnsortedPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  // A failed read must not look like "nothing to sort".
  if (workspaceRes.error) throw new Error(`Could not load transactions: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));

  const transactions = await fetchAllRows<UnsortedTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, direction, tx_type, category")
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const s = summarizeUnsorted(transactions);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Unsorted</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          Transactions with no category that still count in your totals, largest first. To sort one, find it on
          Transactions and set its type and category.
        </p>
        {s.cardBills.count + s.maybeCardBills.count > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            Paying a card bill isn&apos;t spending: the purchases on the card are. If those purchases are saved too, the
            bills below are counted twice. If a card&apos;s purchases were never uploaded, its bill is the only record of
            them, so upload the statement before changing it.
          </p>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
          <StatCard label="Spending with no category" value={s.spending} currency={currency} sub="All years on record" />
          <StatCard label="Money in with no category" value={s.moneyIn} currency={currency} sub="Income and paybacks" />
          <StatCard
            label="Card bills counted as spending"
            value={s.cardBills.total}
            currency={currency}
            sub={`${s.cardBills.count} confirmed by the card's own statement`}
          />
          <StatCard
            label="Maybe card bills"
            value={s.maybeCardBills.total}
            currency={currency}
            sub={`${s.maybeCardBills.count} to check, not confirmed`}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">To sort</h2>
          <Table
            head={["Date", "Description", "Workspace", "Counted as", `Amount (${currency})`, "What it looks like"]}
            numeric={[4]}
            empty="Everything has a category."
            rows={s.rows.map(({ tx, clue }) => {
              const name = tx.description?.trim() || "No description";
              return {
                key: tx.id,
                cells: [
                  date(tx.occurred_at),
                  name.length > 40 ? `${name.slice(0, 40)}…` : name,
                  nameById.get(tx.workspace_id) ?? "—",
                  COUNTED_AS[tx.tx_type] ?? tx.tx_type,
                  full(tx.amount),
                  clueText(clue),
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
