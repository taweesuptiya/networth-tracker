import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { TransactionsBrowser, type Tx, type AccountRef } from "@/components/transactions-browser";
import { QuickAddButton } from "@/components/quick-add-button";
import { loadProjectionConfig } from "@/app/actions/projection";
import { categoriesByTxType } from "@/lib/projection";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspaces, error: workspacesError } = await supabase
    .from("workspaces")
    .select("id, name, base_currency")
    .order("name");
  if (workspacesError) throw new Error(`Could not load your workspaces: ${workspacesError.message}`);
  if (!workspaces || workspaces.length === 0) redirect("/");

  const params = await searchParams;
  const defaultId =
    workspaces.find((w) => w.name.toLowerCase() === "personal")?.id ?? workspaces[0].id;
  const activeId = params.ws ?? defaultId;
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];

  // Paged: a single request stops at 1000 rows, whatever .limit() says.
  const txData = await fetchAllRows(
    (from, to) =>
      supabase
        .from("transactions")
        .select("id, occurred_at, description, amount, currency, direction, tx_type, category, account_id, needs_review, review_reason, principal_amount, target_workspace_id")
        .eq("workspace_id", active.id)
        .order("occurred_at", { ascending: false })
        .order("id")
        .range(from, to)
  );
  const txs: Tx[] = (txData ?? []).map((t) => ({
    ...t,
    occurred_at: String(t.occurred_at),
    amount: Number(t.amount),
    principal_amount: t.principal_amount == null ? null : Number(t.principal_amount),
  })) as Tx[];

  // Load all accounts across workspaces so the name lookup works for any
  // account_id, including cross-workspace transfer_in rows and statements
  // uploaded to this workspace but linked to an account in another workspace.
  const { data: accountRows, error: accountRowsError } = await supabase
    .from("accounts")
    .select("id, name, type, workspace_id")
    .order("name");
  if (accountRowsError) throw new Error(`Could not load your accounts: ${accountRowsError.message}`);
  const accounts: AccountRef[] = accountRows ?? [];

  const projectionConfig = await loadProjectionConfig(active.id);
  const categoriesByType = categoriesByTxType(projectionConfig);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="flex flex-wrap items-center justify-between gap-y-3 border-b border-zinc-200 dark:border-zinc-800 px-6 py-4">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold">Transactions</h1>
          <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
        </div>
        <div className="flex items-center gap-3">
          <Link href="/places" className="text-xs underline">
            By place
          </Link>
          <span className="text-xs text-zinc-500">{txs.length} total</span>
          <QuickAddButton workspaceId={active.id} currency={active.base_currency ?? "THB"} />
        </div>
      </header>
      <main className="flex-1 px-6 py-8 max-w-6xl w-full mx-auto">
        <Suspense fallback={<div className="text-sm text-zinc-500">Loading transactions…</div>}>
          <TransactionsBrowser
            txs={txs}
            accounts={accounts}
            categoriesByType={categoriesByType}
            workspaceId={active.id}
          />
        </Suspense>
      </main>
    </AppShell>
  );
}
