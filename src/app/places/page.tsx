import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { FirstRows } from "@/components/first-rows";
import { AppShell } from "@/components/app-shell";
import { summarizePlaces, type PlaceTx } from "@/lib/places";

const SHOWN = 50;
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

// Read-only: this page never writes. Both workspaces are read together, so a
// charge saved in each is counted once.
export default async function PlacesPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, base_currency").order("name");
  // A failed read must not look like "nothing spent".
  if (workspaceRes.error) throw new Error(`Could not load spending: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;

  // The household's day, not the server's: Bangkok is ahead of UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  const from12 = new Date(Date.UTC(y - 1, m - 1, d + 1)).toISOString().slice(0, 10);

  const all = await fetchAllRows<PlaceTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, category")
      .in("workspace_id", workspaces.map((w) => w.id))
      .eq("tx_type", "expense")
      // Money sent to the other workspace is spent there.
      .is("target_workspace_id", null)
      .gte("occurred_at", from12)
      .lte("occurred_at", today)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );

  const { category } = await searchParams;
  const byCategory = new Map<string, number>();
  for (const t of all) {
    const c = t.category?.trim();
    if (c) byCategory.set(c, (byCategory.get(c) ?? 0) + Number(t.amount));
  }
  const categories = [...byCategory].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const active = category && byCategory.has(category) ? category : null;
  const s = summarizePlaces(active ? all.filter((t) => t.category?.trim() === active) : all);
  const chip = (on: boolean) =>
    "rounded-full border px-3 py-1 text-xs whitespace-nowrap " + (on ? "bg-ink text-paper" : "text-ink-subtle");

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Places</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          {`Where the money went since ${date(from12)}, by shop or restaurant, both workspaces together. Names come from statements, so a place may still be split in two or share a row with a similar name. Money paid back isn't taken off.`}
        </p>

        <nav aria-label="Category" className="flex flex-wrap gap-2 mb-6">
          <Link href="/places" aria-current={active ? undefined : "page"} className={chip(!active)}>
            All
          </Link>
          {categories.map((c) => (
            <Link
              key={c}
              href={`/places?category=${encodeURIComponent(c)}`}
              aria-current={c === active ? "page" : undefined}
              className={chip(c === active)}
            >
              {c}
            </Link>
          ))}
        </nav>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard label={active ? `${active}, at places` : "Spent at places"} value={full(s.total)} unit={currency} sub={`${full(s.visits)} payments at ${full(s.places.length)} places`} />
          <StatCard label="Average payment" value={s.visits ? full(s.total / s.visits) : "—"} unit={s.visits ? currency : ""} sub={s.savedTwice ? `${s.savedTwice} saved in both workspaces, counted once` : "Each payment counted once"} />
          <StatCard label="Not at a place" value={full(s.notPlaces.total)} unit={currency} sub={`${full(s.notPlaces.count)} payments to people, transfers, loans and bills`} />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">{s.places.length > SHOWN ? `Top ${SHOWN}` : "All places"}</h2>
          <FirstRows kind="table" total={Math.min(s.places.length, SHOWN)}>
          <div className="card-surface rounded-2xl overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="border-b text-xs text-ink-subtle">
                  {["Place", "Mostly filed under", "Payments", `Total (${currency})`, "Average", "Last"].map((h, i) => (
                    <th key={h} className={`px-3 py-3 font-medium ${i >= 2 && i <= 4 ? "text-right" : "text-left"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.places.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-ink-subtle">
                      No spending at places in this period.
                    </td>
                  </tr>
                )}
                {s.places.slice(0, SHOWN).map((p) => (
                  <tr key={p.key} className="border-b last:border-b-0">
                    <td className="px-3 py-3">{p.name.length > 40 ? `${p.name.slice(0, 40)}…` : p.name}</td>
                    <td className="px-3 py-3">{p.category ?? "—"}</td>
                    <td className="px-3 py-3 text-right">{full(p.visits)}</td>
                    <td className="px-3 py-3 text-right">{full(p.total)}</td>
                    <td className="px-3 py-3 text-right">{full(p.average)}</td>
                    <td className="px-3 py-3">{date(p.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </FirstRows>
        </section>
      </main>
    </AppShell>
  );
}

function StatCard({ label, value, unit, sub }: { label: string; value: string; unit: string; sub: string }) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p className="metric text-2xl mt-3 whitespace-nowrap">
        {value} <span className="text-xs text-ink-subtle">{unit}</span>
      </p>
      <p className="text-xs text-ink-subtle mt-3">{sub}</p>
    </div>
  );
}
