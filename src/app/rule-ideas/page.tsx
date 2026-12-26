import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { RuleIdeasList } from "@/components/rule-ideas-list";
import { findRuleIdeas, type FiledTx } from "@/lib/rule-ideas";
import { classify, type CategoryAlias, type Rule } from "@/lib/tx-rules";
import { SORT_TYPES, filingError } from "@/lib/unsorted";

const kind = (t: string) =>
  Object.values(SORT_TYPES)
    .flat()
    .find((x) => x.value === t)?.label ?? "Something else";
const date = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

// Rules are added only when a button is pressed. Saved rows never change here.
export default async function RuleIdeasPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, ruleRes, aliasRes, accountRes] = await Promise.all([
    supabase.from("workspaces").select("id, name").order("name"),
    supabase.from("tx_rules").select("*").eq("enabled", true),
    supabase.from("category_aliases").select("workspace_id, alias, category"),
    supabase.from("accounts").select("id, type"),
  ]);
  const failed = workspaceRes.error ?? ruleRes.error ?? aliasRes.error ?? accountRes.error;
  if (failed) throw new Error(`Could not load your rules: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string }[];
  if (workspaces.length === 0) redirect("/");
  const rules = (ruleRes.data ?? []) as Rule[];
  const aliases = (aliasRes.data ?? []) as (CategoryAlias & { workspace_id: string })[];
  const typeOf = new Map((accountRes.data ?? []).map((a) => [a.id as string, a.type as "savings" | "credit_card" | "cash"]));

  const transactions = await fetchAllRows<FiledTx & { account_id: string | null }>((from, to) =>
    supabase
      .from("transactions")
      .select(
        "id, workspace_id, account_id, occurred_at, description, amount, direction, tx_type, category, linked_tx_id, target_workspace_id, principal_amount"
      )
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const accountOf = new Map(transactions.map((t) => [t.id, t.account_id]));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

  // Ask the import code itself what it would do with each payment today.
  const ideas = findRuleIdeas(transactions, today, (t) => {
    const type = typeOf.get(accountOf.get(t.id) ?? "");
    const own = rules
      .filter((r) => r.workspace_id === t.workspace_id)
      // With no account on the row, any rule might have applied to it.
      .map((r) => (type ? r : { ...r, applies_to_account_type: "all" as const }));
    const [res] = classify(
      [{ date: t.occurred_at, description: t.description ?? "", amount: Number(t.amount), currency: "", direction: t.direction }],
      own,
      type ?? "savings",
      { aliases: aliases.filter((a) => a.workspace_id === t.workspace_id) }
    );
    const rule = own.find((r) => r.id === res.matched_rule_id);
    return rule ? { tx_type: res.tx_type, category: res.category ?? null, priority: rule.priority } : null;
  }).filter((i) => !filingError(i.direction, i.txType, i.category));
  const nameOf = (id: string) => workspaces.find((w) => w.id === id)?.name ?? "";

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Rules to add</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-3xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          Names you always file the same way, that your rules don&apos;t file that way yet. A rule sorts them for you on
          the next upload; rows already saved stay as they are.{" "}
          <Link href="/accounts" className="underline hover:text-ink">
            See all your rules
          </Link>
        </p>
        <RuleIdeasList
          ideas={ideas.map((i) => ({
            key: i.key,
            workspaceId: i.workspaceId,
            pattern: i.pattern,
            direction: i.direction,
            txType: i.txType,
            category: i.category,
            priority: i.priority,
            files: `File as ${kind(i.txType)}, ${i.category}`,
            why: `${nameOf(i.workspaceId)}: filed this way all ${i.times} times, last on ${date(i.lastDate)}`,
            instead: i.now
              ? `Today your rules would file some or all of these as ${kind(i.now.tx_type)}${i.now.category ? `, ${i.now.category}` : ""}.`
              : null,
          }))}
        />
      </main>
    </AppShell>
  );
}
