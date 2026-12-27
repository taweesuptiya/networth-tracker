import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { summarizeCoverage, type CoverageAccount, type CoverageRow, type CoverageTx } from "@/lib/coverage";

const full = (n: number) => n.toLocaleString("en-US");
const month = (ym: string, style: "short" | "long") =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: style, year: "2-digit", timeZone: "UTC" });

// Read-only: this page never writes. Statements for one account can be saved
// in either workspace, so all workspaces are read together.
export default async function CoveragePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, accountRes] = await Promise.all([
    supabase.from("workspaces").select("id, name").order("name"),
    supabase.from("accounts").select("id, name, type, workspace_id").order("name"),
  ]);
  // A failed read must not look like "nothing missing".
  const failed = workspaceRes.error ?? accountRes.error;
  if (failed) throw new Error(`Could not load accounts: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string }[];
  if (workspaces.length === 0) redirect("/");

  const transactions = await fetchAllRows<CoverageTx & { id: string }>((from, to) =>
    supabase
      .from("transactions")
      .select("id, account_id, workspace_id, occurred_at, tx_type")
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  // The household's day, not the server's: Bangkok is ahead of UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const s = summarizeCoverage({
    accounts: (accountRes.data ?? []) as CoverageAccount[],
    workspaces,
    transactions,
    today,
  });

  const gaps = s.accounts
    .map((r) => ({
      key: r.key,
      name: r.name,
      cells: r.cells.filter((c) => c.state === "empty" || c.state === "bill-only"),
    }))
    .map((g) => ({
      ...g,
      months: g.cells.filter((c) => !c.maybeSaved).map((c) => c.month),
      check: g.cells.filter((c) => c.maybeSaved).map((c) => c.month),
    }))
    .filter((g) => g.cells.length > 0);

  const row = (r: CoverageRow) => (
    <tr key={r.key} className="border-b last:border-b-0">
      <td className="px-3 py-3">{r.name}</td>
      {r.cells.map((c) => (
        <td
          key={c.month}
          className={
            "px-3 py-3 text-right " +
            (c.state === "empty" || c.state === "bill-only" ? "text-oxblood-bright" : c.state === "outside" ? "text-ink-subtle" : "")
          }
        >
          {c.state === "empty" ? "None" : c.state === "bill-only" ? "Bill only" : c.state === "outside" ? "—" : full(c.count)}
        </td>
      ))}
      <td className="px-3 py-3 text-right">{r.last ? month(r.last, "short") : "Never"}</td>
    </tr>
  );

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Missing statements</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          How many transactions each account has saved, month by month. &ldquo;None&rdquo; means nothing is saved between
          two months that have records: the account wasn&apos;t used, or its statement is missing.
        </p>
        {s.noAccountCount > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            {`${full(s.noAccountCount)} transactions here were saved without an account. ${s.maybeSaved.empty + s.maybeSaved.billOnly > 0 ? `They may fill ${full(s.maybeSaved.empty + s.maybeSaved.billOnly)} of the ${full(s.empty + s.billOnly)} gaps below, so` : "They may belong to a month marked None, so"} put them in their accounts before uploading a statement, or charges could be saved twice. `}
            <Link href="/no-account" className="underline hover:text-ink">
              Put them in their accounts
            </Link>
          </p>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard label="Months with nothing saved" value={s.empty} sub="Between two months that have records" />
          <StatCard label="Card bills without purchases" value={s.billOnly} sub="A bill was paid, but no purchase is saved that month" />
          <StatCard label="Saved without an account" value={s.noAccountCount} sub="Transactions in the months shown" />
        </section>

        {gaps.length > 0 && (
          <section className="mb-6">
            <h2 className="display text-xl mb-1">Statements to look for</h2>
            <p className="text-xs text-ink-subtle mb-3">
              Skip a month if you didn&apos;t use the account.{" "}
              <Link href="/statements" className="underline hover:text-ink">
                Upload a statement
              </Link>
            </p>
            <ul className="card-surface rounded-2xl px-4">
              {gaps.map((g) => (
                <li key={g.key} className="border-t first:border-t-0 py-3 text-sm">
                  <span className="font-medium">{g.name}:</span> {g.months.map((m) => month(m, "short")).join(", ")}
                  {g.check.length > 0 && (
                    <span className="block text-xs text-ink-subtle mt-1">
                      {`Place the rows with no account first, these may be saved: ${g.check.map((m) => month(m, "short")).join(", ")}`}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mb-6">
          <h2 className="display text-xl mb-3">
            {month(s.months[0], "long")} to {month(s.months[s.months.length - 1], "long")}
          </h2>
          <div className="card-surface rounded-2xl overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="border-b text-xs text-ink-subtle">
                  <th className="px-3 py-3 font-medium text-left">Account</th>
                  {s.months.map((m) => (
                    <th key={m} className="px-3 py-3 font-medium text-right">
                      {month(m, "short")}
                    </th>
                  ))}
                  <th className="px-3 py-3 font-medium text-right">Last record</th>
                </tr>
              </thead>
              <tbody>
                {s.accounts.length + s.noAccount.length === 0 && (
                  <tr>
                    <td colSpan={s.months.length + 2} className="px-3 py-6 text-ink-subtle">
                      No accounts yet.
                    </td>
                  </tr>
                )}
                {s.accounts.map(row)}
                {s.noAccount.map(row)}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-subtle mt-2">
            A dash is a month before the first record or after the last one. A bill is often paid the month after the
            purchases, so check the month before a &ldquo;Bill only&rdquo; one too.
          </p>
        </section>
      </main>
    </AppShell>
  );
}

function StatCard({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p className="metric text-2xl mt-3 whitespace-nowrap">{full(value)}</p>
      <p className="text-xs text-ink-subtle mt-3">{sub}</p>
    </div>
  );
}
