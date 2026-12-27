import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { AddPension } from "@/components/add-pension";
import { BalanceList } from "@/components/balance-list";
import { StatCard } from "@/components/page-parts";
import { missingPension, movedSince, needsUnits, toCheck, worth, type HandAsset, type MoveTx } from "@/lib/balances";
import { valueInBase } from "@/lib/money";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const ago = (days: number | null) =>
  days == null ? "never checked" : days === 0 ? "checked today" : `checked ${days} ${days === 1 ? "day" : "days"} ago`;

// Values change only when a button is pressed.
export default async function BalancesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, assetRes, accountRes, planRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase
      .from("assets")
      .select("id, workspace_id, name, type, symbol, price_source, units, price_per_unit, manual_value, currency, updated_at")
      .order("name"),
    supabase.from("accounts").select("id").eq("type", "savings"),
    supabase.from("projections").select("workspace_id, config"),
  ]);
  const failed = workspaceRes.error ?? assetRes.error ?? accountRes.error ?? planRes.error;
  if (failed) throw new Error(`Could not load balances: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string; usd_to_thb: number }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

  // The day a value was saved, by the Bangkok calendar.
  const assets = ((assetRes.data ?? []) as HandAsset[])
    .filter((a) => byId.has(a.workspace_id))
    .map((a) => ({
      ...a,
      updated_at: a.updated_at
        ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(a.updated_at))
        : null,
    }));
  const cashDates = assets.filter((a) => a.type === "Cash" && a.updated_at).map((a) => a.updated_at!).sort();
  const savingsIds = (accountRes.data ?? []).map((a) => a.id as string);
  const moves =
    cashDates.length === 0 || savingsIds.length === 0
      ? []
      : await fetchAllRows<MoveTx & { id: string }>((from, to) =>
          supabase
            .from("transactions")
            .select("id, workspace_id, occurred_at, amount, direction")
            .in("account_id", savingsIds)
            .gt("occurred_at", cashDates[0])
            .order("occurred_at")
            .order("id")
            .range(from, to)
        );

  const pension = missingPension(planRes.data ?? [], assets);
  const rows = toCheck(assets, today);
  const inBase = (a: HandAsset) => valueInBase(a, currency, Number(byId.get(a.workspace_id)!.usd_to_thb ?? 32.33));
  const byHand = rows.reduce((s, a) => s + inBase(a), 0);
  const all = assets.reduce((s, a) => s + inBase(a), 0);
  const due = rows.filter((a) => a.due).length;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Check your balances</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-3xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6">
          These values are typed in by hand, so they only change when you change them. Check savings every two weeks, a
          home once a year, and the rest each month. Other prices update by themselves.{" "}
          <Link href="/health" className="underline hover:text-ink">
            See Data health
          </Link>
        </p>
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-8">
          <StatCard label="To check now" value={String(due)} unit={due === 1 ? "value" : "values"} sub={`Of ${rows.length} typed in by hand`} />
          <StatCard
            label="Typed in by hand"
            value={full(byHand)}
            unit={currency}
            sub={all > 0 ? `${Math.round((byHand / all) * 100)}% of everything you own` : "No assets saved yet"}
          />
        </section>
        <AddPension
          ask={pension && byId.has(pension.workspaceId) ? { ...pension, owner: byId.get(pension.workspaceId)!.name } : null}
        />
        <BalanceList
          rows={rows.map((a) => {
            const value = worth(a);
            const moved = movedSince(a, assets, moves);
            const next = moved == null ? null : Math.round((value + moved) * 100) / 100;
            return {
              id: a.id,
              name: a.name,
              owner: byId.get(a.workspace_id)!.name,
              value,
              currency: a.currency,
              checked: ago(a.age),
              due: a.due,
              askUnits: needsUnits(a),
              guess:
                next == null || next < 0 || next === value
                  ? null
                  : {
                      value: next,
                      text: `Your statements show ${moved! < 0 ? "" : "+"}${full(moved!)} since then, which would make it about ${full(next)}. Check your bank app before using it.`,
                    },
            };
          })}
        />
      </main>
    </AppShell>
  );
}
