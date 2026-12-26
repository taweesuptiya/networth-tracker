import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { BigCostsPlan } from "@/components/big-costs-plan";
import { ViewLink } from "@/components/page-parts";
import { DEFAULT_SIZE, SIZES, findBigCosts, yearBefore, type CostTx } from "@/lib/big-costs";
import { findSavedTwice, type SavedTx } from "@/lib/saved-twice";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

// Nothing is saved unless a goal is made from the plan.
export default async function BigCostsPage({ searchParams }: { searchParams: Promise<{ size?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, accountRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase.from("assets").select("id, name, workspace_id, type").eq("type", "Cash").order("name"),
  ]);
  const failed = workspaceRes.error ?? accountRes.error;
  if (failed) throw new Error(`Could not load costs: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const asked = Number((await searchParams).size);
  const size = SIZES.includes(asked) ? asked : DEFAULT_SIZE;
  const transactions = await fetchAllRows<CostTx & SavedTx & { tx_type: string }>((from, to) =>
    supabase
      .from("transactions")
      .select(
        "id, workspace_id, occurred_at, description, amount, direction, tx_type, category, principal_amount, target_workspace_id, linked_tx_id"
      )
      .in("workspace_id", workspaces.map((w) => w.id))
      .gte("occurred_at", yearBefore(today))
      .lte("occurred_at", today)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const twice = findSavedTwice(transactions.filter((t) => t.tx_type === "expense"));
  const s = findBigCosts({ transactions, skip: new Set(twice.pairs.map((p) => p.second.id)), size, today });
  const nextYear = Number(today.slice(0, 4)) + 1;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Big costs</h1>
        <nav aria-label="Smallest payment to include" className="flex flex-wrap gap-2 mt-3">
          {SIZES.map((n) => (
            <ViewLink key={n} href={`/big-costs?size=${n}`} label={`${full(n)} and up`} active={n === size} />
          ))}
        </nav>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          {`Payments of ${full(size)} ${currency} or more since ${date(s.from)}, in both workspaces. Set the same amount aside every month and they stop being a surprise. Housing, loan payments and work costs are left out. `}
          <Link href="/spending" className="underline hover:text-ink">
            Back to Spending
          </Link>
        </p>
        {s.noCategory.count > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm">
            {`${s.noCategory.count} more big ${s.noCategory.count === 1 ? "payment has" : "payments have"} no category (${full(s.noCategory.total)} ${currency}), so ${s.noCategory.count === 1 ? "it isn't" : "they aren't"} counted here. Some may be card bills. `}
            <Link href="/unsorted" className="underline hover:text-ink">
              Sort them
            </Link>
          </p>
        )}
        {s.costs.length === 0 ? (
          <p className="card-surface rounded-2xl p-5 text-sm text-ink-subtle">No payments this big in the past year.</p>
        ) : (
          <BigCostsPlan
            key={size}
            costs={s.costs.map((c) => ({
              id: c.id,
              date: date(c.date),
              description: c.description,
              category: c.category,
              amount: c.amount,
              workspace: nameById.get(c.workspaceId) ?? "—",
            }))}
            months={s.months}
            currency={currency}
            accounts={((accountRes.data ?? []) as { id: string; name: string; workspace_id: string }[])
              .filter((a) => nameById.has(a.workspace_id))
              .map((a) => ({ id: a.id, label: `${a.name} (${nameById.get(a.workspace_id)})` }))}
            goalName={`Big costs ${nextYear}`}
            goalMonth={`${nextYear}-12`}
            goalsHref="/goals"
          />
        )}
      </main>
    </AppShell>
  );
}
