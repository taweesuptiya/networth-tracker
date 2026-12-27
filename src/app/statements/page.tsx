import { redirect } from "next/navigation";
import { leftOver } from "@/lib/left-over";
import { createClient } from "@/lib/supabase/server";
import { StatementUploader } from "@/components/statement-uploader-dynamic";
import { PdfPasswordsManager } from "@/components/pdf-passwords-manager";
import {
  GmailImportPanel,
  type GoogleConnectionView,
  type StatementImportView,
} from "@/components/gmail-import-panel";
import { FirstRows } from "@/components/first-rows";
import { AppShell } from "@/components/app-shell";
import type { Rule } from "@/lib/tx-rules";
import { loadProjectionConfig } from "@/app/actions/projection";
import { categoriesByTxType } from "@/lib/projection";

// "Run now" on the Gmail panel can take a while (server action on this page).
export const maxDuration = 300;

export default async function StatementsPage({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string }>;
}) {
  const { gmail: gmailNotice } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspaces, error: workspacesError } = await supabase
    .from("workspaces")
    .select("id, name")
    .order("name");
  if (workspacesError) throw new Error(`Could not load your workspaces: ${workspacesError.message}`);

  const { data: pdfPasswords } = await supabase
    .from("pdf_passwords")
    .select("id, label, password")
    .order("created_at");

  // Only non-secret columns: the refresh token never leaves the server.
  const { data: googleConnections, error: googleConnectionsError } = await supabase
    .from("google_connections")
    .select("id, email, last_run_at, last_error")
    .order("created_at");
  if (googleConnectionsError) throw new Error(`Could not load your Gmail accounts: ${googleConnectionsError.message}`);

  const { data: statementImports, error: statementImportsError } = await supabase
    .from("statement_imports")
    .select("id, gmail_account, attachment_name, sender, received_at, status, detail")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (statementImportsError) throw new Error(`Could not load your statements: ${statementImportsError.message}`);

  const { data: accounts, error: accountsError } = await supabase
    .from("accounts")
    .select("id, name, type")
    .order("name");
  if (accountsError) throw new Error(`Could not load your accounts: ${accountsError.message}`);

  // Assets across all workspaces (for asset_buy dropdown — typically RMF/Stock are in Personal)
  const { data: assets, error: assetsError } = await supabase
    .from("assets")
    .select("id, name, type, workspace_id")
    .order("name");
  if (assetsError) throw new Error(`Could not load your holdings: ${assetsError.message}`);

  const { data: ruleRows, error: ruleRowsError } = await supabase
    .from("tx_rules")
    .select("*")
    .order("priority");
  if (ruleRowsError) throw new Error(`Could not load your rules: ${ruleRowsError.message}`);
  const rules: Rule[] = (ruleRows ?? []) as Rule[];
  const { data: aliasRows, error: aliasRowsError } = await supabase
    .from("category_aliases")
    .select("workspace_id, alias, category");
  if (aliasRowsError) throw new Error(`Could not load your categories: ${aliasRowsError.message}`);

  // Use the projection config's categories so dropdowns match the budget tracker
  const activeWorkspaceId = (workspaces ?? [])[0]?.id;
  const projectionConfig = activeWorkspaceId
    ? await loadProjectionConfig(activeWorkspaceId)
    : null;
  const categoriesByType = projectionConfig
    ? categoriesByTxType(projectionConfig)
    : {};

  // Daily job status. The 09:00 price job writes one net worth snapshot per
  // workspace each run, so the newest snapshot is its last successful run.
  // The 10:00 unlock job stamps last_run_at on each Gmail connection.
  const { data: lastSnap } = await supabase
    .from("networth_snapshots")
    .select("recorded_at")
    .order("recorded_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const priceJobLastRun = (lastSnap?.recorded_at as string | undefined) ?? null;
  const unlockJobLastRun =
    (googleConnections ?? [])
      .map((c) => c.last_run_at as string | null)
      .filter((d): d is string => !!d)
      .sort()
      .pop() ?? null;
  const jobs = [
    { label: "09:00 price refresh", at: priceJobLastRun },
    { label: "10:00 statement unlock", at: unlockJobLastRun },
  ].map((j) => {
    const hours = j.at ? (Date.now() - Date.parse(j.at)) / 3_600_000 : null;
    return {
      ...j,
      // A daily job that hasn't run for 36 hours has missed at least one run.
      late: hours == null || hours > 36,
      text: j.at
        ? new Date(j.at).toLocaleString("en-GB", {
            timeZone: "Asia/Bangkok",
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "never",
    };
  });

  const { data: recentTx, error: recentTxError } = await supabase
    .from("transactions")
    .select("id, occurred_at, description, amount, currency, direction, category, workspace_id")
    .order("occurred_at", { ascending: false })
    .limit(50);
  if (recentTxError) throw new Error(`Could not load your transactions: ${recentTxError.message}`);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-6 py-4">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold">Upload transactions</h1>
        </div>
      </header>

      <main className="flex-1 px-6 py-8 max-w-5xl w-full mx-auto">
        <section className="mb-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 px-5 py-3 text-xs">
          <h2 className="font-semibold mb-1">Daily jobs (Bangkok time)</h2>
          <ul className="space-y-0.5">
            {jobs.map((j) => (
              <li key={j.label} className={j.late ? "text-red-500" : "text-zinc-500"}>
                {j.label}: last ran {j.text}
                {j.late ? " (missed its last run)" : ""}
              </li>
            ))}
          </ul>
        </section>
        <GmailImportPanel
          connections={(googleConnections ?? []) as GoogleConnectionView[]}
          recent={((statementImports ?? []) as StatementImportView[]).slice(0, 15)}
          open={leftOver((statementImports ?? []) as StatementImportView[], new Date())}
          notice={gmailNotice ?? null}
        />
        <PdfPasswordsManager initial={pdfPasswords ?? []} />
        <StatementUploader
          workspaces={workspaces ?? []}
          savedPasswords={pdfPasswords ?? []}
          accounts={accounts ?? []}
          rules={rules}
          aliases={(aliasRows ?? []) as { workspace_id: string; alias: string; category: string }[]}
          categoriesByType={categoriesByType}
          assets={(assets ?? []).map((a) => ({
            id: a.id as string,
            name: a.name as string,
            type: a.type as string,
          }))}
        />

        <div className="mt-10">
          <h2 className="text-sm font-medium text-zinc-500 mb-3">Recent transactions</h2>
          <FirstRows kind="table" total={(recentTx ?? []).length}>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 dark:bg-zinc-900 text-left text-xs uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(recentTx ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-zinc-500">
                      No transactions yet. Upload a statement above.
                    </td>
                  </tr>
                ) : (
                  recentTx!.map((t) => (
                    <tr key={t.id} className="border-t border-zinc-200 dark:border-zinc-800">
                      <td className="px-4 py-3">{t.occurred_at}</td>
                      <td className="px-4 py-3">{t.description}</td>
                      <td className="px-4 py-3 text-zinc-500">{t.category ?? "—"}</td>
                      <td
                        className={`px-4 py-3 text-right ${
                          t.direction === "credit" ? "text-green-600" : "text-red-500"
                        }`}
                      >
                        {t.direction === "credit" ? "+" : "−"}
                        {Number(t.amount).toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
                        <span className="text-xs text-zinc-500">{t.currency}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          </FirstRows>
        </div>
      </main>
    </AppShell>
  );
}
