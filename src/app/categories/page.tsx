import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { CategoryJoinList } from "@/components/category-join-list";
import { categoryRows, JOIN_TYPES, type JoinAlias, type JoinTx } from "@/lib/category-join";

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ ws?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const [workspaceRes, aliasRes, budgetRes, transactions] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase.from("category_aliases").select("workspace_id, alias, category"),
    supabase.from("monthly_budgets").select("workspace_id, expense_lines").gte("month", `${today.slice(0, 7)}-01`),
    fetchAllRows<JoinTx>((from, to) =>
      supabase
        .from("transactions")
        .select("workspace_id, amount, tx_type, category")
        .in("tx_type", JOIN_TYPES)
        .not("category", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);
  const failed = workspaceRes.error ?? aliasRes.error ?? budgetRes.error;
  if (failed) throw new Error(`Could not load your categories: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const params = await searchParams;
  const active =
    workspaces.find((w) => w.id === params.ws) ?? workspaces.find((w) => w.name.toLowerCase() === "personal") ?? workspaces[0];

  const aliases = (aliasRes.data ?? []) as JoinAlias[];
  const budgetLabels = [
    ...new Set(
      ((budgetRes.data ?? []) as { workspace_id: string; expense_lines: { label: string }[] | null }[])
        .filter((b) => b.workspace_id === active.id)
        .flatMap((b) => (b.expense_lines ?? []).map((l) => l.label.trim()))
        .filter(Boolean)
    ),
  ];
  const rows = categoryRows({ workspaceId: active.id, transactions, aliases, budgetLabels });
  const names = [...new Set([...budgetLabels, ...rows.filter((r) => !r.into).map((r) => r.name)])].sort((a, b) =>
    a.localeCompare(b)
  );

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b flex flex-wrap items-end justify-between gap-3">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Categories</h1>
        <WorkspaceSwitcher workspaces={workspaces} activeId={active.id} />
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-4xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6">
          One category under two names splits your totals and misses its budget line. Moving one changes the rows saved in{" "}
          {active.name} and uses the new name for statements you upload later.{" "}
          <Link href="/accounts" className="underline hover:text-ink">
            See the names already saved
          </Link>
        </p>
        <CategoryJoinList key={active.id} workspaceId={active.id} rows={rows} names={names} currency={active.base_currency} />
      </main>
    </AppShell>
  );
}
