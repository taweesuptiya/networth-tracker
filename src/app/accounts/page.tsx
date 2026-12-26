import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { AccountsManager } from "@/components/accounts-manager";
import { RulesManager } from "@/components/rules-manager";
import { AiInstructionsManager } from "@/components/ai-instructions";
import type { Account } from "@/components/accounts-manager";
import type { Rule } from "@/lib/tx-rules";

export default async function AccountsPage({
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
    .select("id, name, ai_categorization_instructions")
    .order("name");
  if (workspacesError) throw new Error(`Could not load your workspaces: ${workspacesError.message}`);
  if (!workspaces || workspaces.length === 0) redirect("/");

  const params = await searchParams;
  const defaultId =
    workspaces.find((w) => w.name.toLowerCase() === "personal")?.id ?? workspaces[0].id;
  const activeId = params.ws ?? defaultId;
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];

  const { data: accountRows, error: accountRowsError } = await supabase
    .from("accounts")
    .select("id, name, type, last4, notes")
    .eq("workspace_id", active.id)
    .order("name");
  if (accountRowsError) throw new Error(`Could not load your accounts: ${accountRowsError.message}`);
  const accounts: Account[] = accountRows ?? [];

  const { data: ruleRows, error: ruleRowsError } = await supabase
    .from("tx_rules")
    .select("*")
    .eq("workspace_id", active.id)
    .order("priority");
  if (ruleRowsError) throw new Error(`Could not load your rules: ${ruleRowsError.message}`);
  const rules: Rule[] = (ruleRows ?? []) as Rule[];

  const { data: aliasRows, error: aliasRowsError } = await supabase
    .from("category_aliases")
    .select("id, alias, category")
    .eq("workspace_id", active.id)
    .order("alias");
  if (aliasRowsError) throw new Error(`Could not load your categories: ${aliasRowsError.message}`);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-6 py-4">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold">Accounts & rules</h1>
          <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
        </div>
      </header>
      <main className="flex-1 px-6 py-8 max-w-5xl w-full mx-auto">
        <p className="mb-4 text-sm">
          <Link href="/coverage" className="underline">
            See which months have no statement saved
          </Link>
          {" · "}
          <Link href="/rule-ideas" className="underline">
            See rules worth adding
          </Link>
        </p>
        <AccountsManager workspaceId={active.id} accounts={accounts} />
        <AiInstructionsManager
          workspaceId={active.id}
          initial={(active as { ai_categorization_instructions?: string }).ai_categorization_instructions ?? ""}
        />
        <RulesManager
          workspaceId={active.id}
          rules={rules}
          workspaces={workspaces.map((w) => ({ id: w.id as string, name: w.name as string }))}
          aliases={(aliasRows ?? []) as { id: string; alias: string; category: string }[]}
        />
      </main>
    </AppShell>
  );
}
