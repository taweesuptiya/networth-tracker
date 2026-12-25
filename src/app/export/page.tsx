import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { listExportFiles } from "@/lib/export-csv";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

type Row = { id: string; workspace_id: string; occurred_at: string; amount: number; direction: string };

// Read-only: this page never writes. The files come from /api/export/transactions.
export default async function ExportPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  // A failed read must not look like "nothing to download".
  if (workspaceRes.error) throw new Error(`Could not load transactions: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");

  const rows = await fetchAllRows<Row>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, amount, direction")
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const files = listExportFiles(rows);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Export</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6">
          Download a year of transactions as a CSV file for Excel or Google Sheets. Money in and money out include
          transfers and card payments, so they are not the same as income and spending.
        </p>

        {workspaces.map((w) => {
          const own = files.filter((f) => f.workspaceId === w.id);
          return (
            <section key={w.id} className="mb-6">
              <h2 className="display text-xl mb-3">{w.name}</h2>
              <div className="card-surface rounded-2xl overflow-x-auto">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead>
                    <tr className="border-b text-xs text-ink-subtle">
                      <th className="px-3 py-3 font-medium text-left">Year</th>
                      <th className="px-3 py-3 font-medium text-right">Transactions</th>
                      <th className="px-3 py-3 font-medium text-right">Money in ({w.base_currency})</th>
                      <th className="px-3 py-3 font-medium text-right">Money out ({w.base_currency})</th>
                      <th className="px-3 py-3 font-medium text-right">File</th>
                    </tr>
                  </thead>
                  <tbody>
                    {own.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-ink-subtle">
                          No transactions yet.
                        </td>
                      </tr>
                    )}
                    {own.map((f) => (
                      <tr key={f.year} className="border-b last:border-b-0">
                        <td className="px-3 py-3">{f.year}</td>
                        <td className="px-3 py-3 text-right">{full(f.count)}</td>
                        <td className="px-3 py-3 text-right">{full(f.moneyIn)}</td>
                        <td className="px-3 py-3 text-right">{full(f.moneyOut)}</td>
                        <td className="px-3 py-3 text-right">
                          {/* A plain link: next/link would try to open the file as a page. */}
                          <a
                            href={`/api/export/transactions?ws=${w.id}&year=${f.year}`}
                            download
                            aria-label={`Download ${w.name} ${f.year} as CSV`}
                            className="underline"
                          >
                            Download CSV
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </main>
    </AppShell>
  );
}
