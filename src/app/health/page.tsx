import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import {
  LIMITS,
  runHealthChecks,
  type HealthAccount,
  type HealthAsset,
  type HealthCheck,
  type HealthConnection,
  type HealthImport,
  type HealthSnapshot,
  type HealthTx,
} from "@/lib/health";

// Read-only: this page never writes. It shows how fresh and complete the
// tracker's data is, across every workspace.
export default async function HealthPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [wsRes, assetRes, accountRes, connRes, importRes] = await Promise.all([
    supabase.from("workspaces").select("id, name").order("name"),
    supabase.from("assets").select("id, workspace_id, name, price_source, updated_at"),
    supabase.from("accounts").select("id, workspace_id, name").order("name"),
    // Only non-secret columns: the refresh token never leaves the server.
    supabase.from("google_connections").select("email, last_run_at, last_error"),
    supabase
      .from("statement_imports")
      .select("status, attachment_name, created_at")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  // A failed read must not look like healthy data.
  const failed = wsRes.error ?? assetRes.error ?? accountRes.error ?? connRes.error ?? importRes.error;
  if (failed) throw new Error(`Could not load data health: ${failed.message}`);

  const workspaces = wsRes.data ?? [];
  if (workspaces.length === 0) redirect("/");

  const [transactions, prices, snapshots] = await Promise.all([
    fetchAllRows<HealthTx & { id: string }>((from, to) =>
      supabase
        .from("transactions")
        .select("id, workspace_id, account_id, occurred_at, amount, direction, tx_type, category, needs_review")
        .order("occurred_at")
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<{ id: string; asset_id: string; recorded_at: string }>((from, to) =>
      supabase
        .from("price_history")
        .select("id, asset_id, recorded_at")
        .order("recorded_at")
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<HealthSnapshot & { id: string }>((from, to) =>
      supabase
        .from("networth_snapshots")
        .select("id, workspace_id, recorded_at")
        .order("recorded_at")
        .order("id")
        .range(from, to)
    ),
  ]);

  const lastPriceAt: Record<string, string> = {};
  for (const p of prices) {
    const prev = lastPriceAt[p.asset_id];
    if (!prev || p.recorded_at > prev) lastPriceAt[p.asset_id] = p.recorded_at;
  }

  const now = new Date();
  // Dates in the tracker are Bangkok dates.
  const today = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

  const checks = runHealthChecks(
    {
      today,
      workspaces,
      assets: (assetRes.data ?? []) as HealthAsset[],
      lastPriceAt,
      accounts: (accountRes.data ?? []) as HealthAccount[],
      transactions: transactions.map((t) => ({ ...t, amount: Number(t.amount) })),
      connections: (connRes.data ?? []) as HealthConnection[],
      imports: (importRes.data ?? []) as HealthImport[],
      snapshots,
    },
    now.toISOString()
  );
  const counts = {
    ok: checks.filter((c) => c.status === "ok").length,
    warn: checks.filter((c) => c.status === "warn").length,
    bad: checks.filter((c) => c.status === "bad").length,
  };

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Data health</h1>
        <p className="text-sm text-ink-subtle mt-3">
          {counts.ok} fine, {counts.warn} to look at, {counts.bad} broken. Checked {today}, all
          workspaces.
        </p>
        <p className="text-sm mt-2">
          <Link href="/balances" className="underline text-ink-subtle hover:text-ink">
            Check the balances you type in by hand
          </Link>
        </p>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-5xl w-full mx-auto">
        <section className="grid grid-cols-1 gap-4">
          {checks.map((c) => (
            <CheckCard key={c.id} check={c} />
          ))}
        </section>
        <p className="text-xs text-ink-subtle mt-6">
          Limits: prices older than {LIMITS.priceWarn} days, typed-in values older than{" "}
          {LIMITS.manualWarn} days, accounts quiet for {LIMITS.accountWarn} days, statement import not
          run for {LIMITS.importBadHours} hours, duplicates in the last {LIMITS.duplicateWindow} days.
        </p>
      </main>
    </AppShell>
  );
}

const LABEL: Record<HealthCheck["status"], string> = { ok: "Fine", warn: "Look at", bad: "Broken" };
const DOT: Record<HealthCheck["status"], string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-600",
};

function CheckCard({ check }: { check: HealthCheck }) {
  return (
    <div className="card-surface rounded-2xl p-5" data-check={check.id} data-status={check.status}>
      <div className="flex items-center gap-3">
        <span className={`h-2.5 w-2.5 rounded-full ${DOT[check.status]}`} aria-hidden="true" />
        <h2 className="font-medium">{check.title}</h2>
        {check.id === "categories" && check.status !== "ok" && (
          <Link href="/questions" className="ml-auto text-sm underline hover:text-ink">
            Answer them
          </Link>
        )}
        <span className="ml-auto text-xs text-ink-subtle">{LABEL[check.status]}</span>
      </div>
      <p className="text-sm text-ink-subtle mt-2">{check.summary}</p>
      {check.items.length > 0 && (
        <ul className="mt-3 text-sm list-disc pl-5 space-y-1">
          {check.items.map((i, idx) => (
            <li key={idx}>{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
