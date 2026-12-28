import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { OwedLists } from "@/components/owed-lists";
import { StatCard } from "@/components/page-parts";
import { rawValue, valueInBase } from "@/lib/money";
import { isOwedToYou, maybeLoans, type Due, type OwedAsset, type OwedTx } from "@/lib/owed";
import { parsePerson } from "@/lib/people";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const personName = (d: string | null) =>
  (parsePerson(d)?.words ?? []).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
type Loan = { id: string; workspace_id: string; name: string; balance: number; balance_as_of: string | null } & Due;

// The buttons update saved records only. No money moves from here.
export default async function OwedPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, assetRes, debtRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase
      .from("assets")
      .select("id, workspace_id, name, type, units, price_per_unit, manual_value, currency, updated_at")
      .eq("type", "Other")
      .order("name"),
    supabase
      .from("debts")
      .select("id, workspace_id, name, balance, balance_as_of, next_due_date, next_due_amount")
      .eq("is_active", true)
      .in("debt_type", ["personal_loan", "other"])
      .order("name"),
  ]);
  const failed = workspaceRes.error ?? assetRes.error ?? debtRes.error;
  if (failed) throw new Error(`Could not load loans: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string; usd_to_thb: number }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const byId = new Map(workspaces.map((w) => [w.id, w]));

  const transactions = await fetchAllRows<OwedTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, direction, tx_type, category, linked_tx_id, target_workspace_id")
      .in("workspace_id", workspaces.map((w) => w.id))
      .eq("direction", "credit")
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const owed = ((assetRes.data ?? []) as (OwedAsset & { updated_at: string | null })[]).filter(
    (a) => byId.has(a.workspace_id) && isOwedToYou(a) && rawValue(a) > 0
  );
  const debts = ((debtRes.data ?? []) as Loan[]).filter((d) => byId.has(d.workspace_id));
  const inBase = (a: OwedAsset) => valueInBase(a, currency, Number(byId.get(a.workspace_id)!.usd_to_thb ?? 32.33));
  const oweTotal = debts.reduce((s, d) => s + Number(d.balance), 0);
  const owedTotal = owed.reduce((s, a) => s + inBase(a), 0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const ask = maybeLoans(transactions, (d) => parsePerson(d) != null);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Lent and borrowed</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-3xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6">
          Loans between you and other people, in both workspaces. Saving here updates your records only; it moves no money.{" "}
          <Link href="/debt" className="underline hover:text-ink">
            See all debts
          </Link>
        </p>
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-8">
          <StatCard
            label="You owe"
            value={full(oweTotal)}
            unit={currency}
            sub={ask.length > 0 ? `Not counting ${ask.length} ${ask.length === 1 ? "payment" : "payments"} to check below` : "Bank loans and cards aren't counted here"}
          />
          <StatCard label="Owed to you" value={full(owedTotal)} unit={currency} sub="Part of your net worth" />
        </section>
        <OwedLists
          currency={currency}
          today={today}
          ask={ask.map((t) => ({
            id: t.id,
            amount: full(Number(t.amount)),
            detail: `${date(t.occurred_at)}, ${byId.get(t.workspace_id)!.name}: ${t.description ?? "no description"}`,
            person: personName(t.description),
            canRepay: owed
              .filter((a) => a.currency === currency && rawValue(a) >= Number(t.amount))
              .map((a) => ({ id: a.id, label: a.name })),
          }))}
          owe={debts.map((d) => ({
            id: d.id,
            kind: "debt" as const,
            name: d.name,
            owner: byId.get(d.workspace_id)!.name,
            left: full(Number(d.balance)),
            detail: d.balance_as_of ? `since ${date(d.balance_as_of)}` : "no date saved",
            plan: {
              balance: Number(d.balance),
              saved: d.next_due_date
                ? `You plan to pay ${full(Number(d.next_due_amount ?? 0))} ${currency} back on ${date(d.next_due_date)}${d.next_due_date < today ? ", which has passed" : ""}.`
                : null,
            },
          }))}
          owed={owed
            .filter((a) => a.currency === currency)
            .map((a) => ({
              id: a.id,
              kind: "asset" as const,
              name: a.name,
              owner: byId.get(a.workspace_id)!.name,
              left: full(rawValue(a)),
              detail: a.updated_at ? `last updated ${date(a.updated_at)}` : "no date saved",
            }))}
        />
      </main>
    </AppShell>
  );
}
