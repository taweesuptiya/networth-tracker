import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { AppShell } from "@/components/app-shell";
import { loadEolConfig } from "@/app/actions/eol";
import { EolClient } from "@/components/eol-client";
import { owedNow } from "@/lib/eol-projection";
import { valueInBase, type AssetRow } from "@/lib/money";

export default async function EolPage({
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
    .select("id, name, base_currency, usd_to_thb")
    .order("name");
  if (workspacesError) throw new Error(`Could not load your workspaces: ${workspacesError.message}`);
  if (!workspaces || workspaces.length === 0) redirect("/");

  const params = await searchParams;
  const defaultId =
    workspaces.find((w) => w.name.toLowerCase() === "personal")?.id ?? workspaces[0].id;
  const activeId = params.ws ?? defaultId;
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];

  const [config, assetRes, debtRes] = await Promise.all([
    loadEolConfig(active.id),
    supabase.from("assets").select("units, price_per_unit, manual_value, currency").eq("workspace_id", active.id),
    supabase
      .from("debts")
      .select("debt_type, balance, interest_rate, monthly_payment")
      .eq("workspace_id", active.id)
      .eq("is_active", true),
  ]);
  if (assetRes.error) throw new Error(`Could not load what you own: ${assetRes.error.message}`);
  if (debtRes.error) throw new Error(`Could not load what you owe: ${debtRes.error.message}`);
  const usdToThb = Number(active.usd_to_thb ?? 32.33);
  const worthNow = ((assetRes.data ?? []) as AssetRow[]).reduce(
    (s, a) => s + valueInBase(a, active.base_currency, usdToThb),
    0
  );

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="flex items-center justify-between border-b px-4 md:px-6 py-4">
        <div className="flex items-center gap-4">
          <h1 className="display text-lg">EOL Projection</h1>
          <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
        </div>
        <Link href="/what-if" className="text-sm underline text-ink-subtle hover:text-ink ml-auto mr-4">
          What if?
        </Link>
        <div className="text-xs text-zinc-500">Age {new Date().getFullYear() - config.birthYear}</div>
      </header>
      <main className="flex-1 overflow-auto px-4 md:px-6 py-6">
        <EolClient
          workspaceId={active.id}
          initialConfig={config}
          currency={active.base_currency}
          usdToThb={usdToThb}
          worthNow={worthNow}
          owed={owedNow(debtRes.data ?? [])}
          today={new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date())}
        />
      </main>
    </AppShell>
  );
}
