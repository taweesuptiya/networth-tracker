import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { StatCard } from "@/components/page-parts";
import { listBills, type BillDebt, type BillPayment } from "@/lib/bills";
import { valueInBase, type AssetRow } from "@/lib/money";
import { undatedDebt } from "@/lib/owed";
import { coverFrom, groupBySpeed, guessedLine, readAmount, type Speed } from "@/lib/reach";
import { loadRecords } from "@/lib/records-load";
import { savingsFrom, summarizeSavings, type SavingsTx } from "@/lib/savings";
import { onlyRecord } from "@/lib/unsorted";

const full = (n: number | null) => {
  if (n == null) return "—";
  const text = n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return text === "-0" ? "0" : text;
};
const lasts = (amount: number, perMonth: number) => {
  if (perMonth <= 0) return "No full month of spending recorded yet";
  const months = Math.max(0, amount) / perMonth;
  return months >= 24
    ? `About ${(months / 12).toFixed(1)} years of what you spend now`
    : `About ${months.toFixed(1)} months of what you spend now`;
};

const TIERS: Record<Speed, { title: string; about: string }> = {
  now: { title: "Today", about: "Money in the bank." },
  days: { title: "Within days", about: "Shares and ordinary funds. The price is whatever it is on the day you sell." },
  locked: {
    title: "Tax funds",
    about: "RMF, SSF, Thai ESG and provident funds. Selling before the holding rules allow can mean giving back tax you saved.",
  },
  slow: { title: "Months", about: "Property and other things that need a buyer, after any loan against them." },
  owed: { title: "Depends on someone else", about: "Money people owe you." },
};

type Workspace = { id: string; name: string; base_currency: string; usd_to_thb: number | null };
type Asset = AssetRow & { id: string; workspace_id: string; name: string; type: string };
type Debt = BillDebt & { secured_asset_id: string | null };

// Read-only: this page never writes.
export default async function ReachPage({ searchParams }: { searchParams: Promise<{ need?: string | string[] }> }) {
  const asked = (await searchParams).need;
  const typed = (Array.isArray(asked) ? asked[0] : asked)?.slice(0, 20) ?? "";
  const need = readAmount(typed);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const [workspaceRes, assetRes, debtRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase.from("assets").select("id, workspace_id, name, type, units, price_per_unit, manual_value, currency"),
    supabase.from("debts").select("id, workspace_id, name, lender, debt_type, account_ref, balance, balance_as_of, next_due_date, next_due_amount, secured_asset_id").eq("is_active", true),
  ]);
  // A failed read must not look like "nothing to reach".
  const failed = workspaceRes.error ?? assetRes.error ?? debtRes.error;
  if (failed) throw new Error(`Could not load your holdings: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as Workspace[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const debts = ((debtRes.data ?? []) as Debt[]).filter((d) => byId.has(d.workspace_id));

  const transactions = await fetchAllRows<SavingsTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, amount, direction, tx_type, category, principal_amount, target_workspace_id")
      .in("workspace_id", workspaces.map((w) => w.id))
      .gte("occurred_at", savingsFrom(today))
      .lte("occurred_at", today)
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const tiers = groupBySpeed(
    ((assetRes.data ?? []) as Asset[])
      .filter((a) => byId.has(a.workspace_id))
      .map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        value: valueInBase(a, currency, Number(byId.get(a.workspace_id)?.usd_to_thb ?? 32.33)),
        loan: debts.filter((d) => d.secured_asset_id === a.id).reduce((s, d) => s + Number(d.balance), 0),
        typed: a.manual_value != null,
      }))
  );
  const ownerOf = new Map(((assetRes.data ?? []) as Asset[]).map((a) => [a.id, byId.get(a.workspace_id)?.name ?? ""]));
  const total = (speed: Speed) => tiers.find((t) => t.speed === speed)?.total ?? 0;
  const cash = total("now");
  const guess = guessedLine(tiers);
  const unsure = guess ? guess.value - guess.loan : 0;
  const quick = cash + total("days") - unsure;
  // Card bills already paid still count in a balance saved before the payment.
  const undated = undatedDebt(debts);
  const cardDebts = debts.filter((d) => d.debt_type === "credit_card");
  const since = cardDebts.map((d) => d.balance_as_of).filter((d): d is string => !!d).sort()[0] ?? "2000-01-01";
  const paymentRes = await supabase
    .from("transactions")
    .select("workspace_id, occurred_at, description, amount, direction, tx_type, category")
    .in("tx_type", ["cc_payment", "transfer"])
    .eq("direction", "debit")
    .gte("occurred_at", since)
    .order("occurred_at", { ascending: false })
    .limit(1000);
  if (paymentRes.error) throw new Error(`Could not load card payments: ${paymentRes.error.message}`);
  const paidAlready = listBills({
    debts: cardDebts,
    payments: (paymentRes.data ?? []) as BillPayment[],
    loanPayments: [],
    today,
  }).reduce((s, b) => s + b.overstated, 0);
  const cards = cardDebts.reduce((s, d) => s + Number(d.balance), 0) - paidAlready;
  const { outgoPerMonth, outgoUnsorted, outgoLow } = summarizeSavings({ transactions, workspaces, cash, today, real: onlyRecord((await loadRecords()).transactions) });
  const plan = need == null ? null : coverFrom(tiers, need);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Money within reach</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          {`What ${workspaces.map((w) => w.name).join(" and ")} own together, by how fast it could become cash.`}
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5 mb-6">
          <StatCard label="Cash today" value={full(cash)} unit={currency} sub={lasts(cash, outgoPerMonth)} />
          <StatCard
            label="Cash after card balances"
            value={full(cash - cards)}
            unit={currency}
            negative={cash - cards < 0}
            sub={cards > 0 ? `${full(cards)} is owed on cards` : "Nothing is owed on cards"}
          />
          <StatCard
            label="Cash plus what sells in days"
            value={full(quick)}
            unit={currency}
            sub={`${lasts(quick, outgoPerMonth)}${guess ? `. Leaves out ${full(unsure)} saved as one line` : ""}`}
          />
        </section>

        {(guess || outgoUnsorted > 0 || paidAlready >= 1) && (
          <ul className="card-surface rounded-2xl p-4 mb-6 text-sm space-y-2">
            {guess && (
              <li>
                {`${guess.name} is saved as one typed line of ${full(guess.value)} ${currency}, so nobody can tell how fast it sells. It is left out above. If all of it sells within days, ${full(quick + unsure)} is within reach. `}
                <Link href="/balances" className="underline">
                  Check that balance
                </Link>
              </li>
            )}
            {undated >= 1 && (
              <li>
                {`You also owe people ${full(undated)} ${currency} with no date to pay it back. It isn't taken off here. `}
                <Link href="/owed" className="underline">
                  See what you owe
                </Link>
              </li>
            )}
            {paidAlready >= 1 && (
              <li>
                {`${full(paidAlready)} ${currency} of card debt looks paid already, so it is left out here. `}
                <Link href="/bills" className="underline">
                  Mark it as paid
                </Link>
              </li>
            )}
            {outgoUnsorted > 0 && (
              <li>
                {`Spending of about ${full(outgoPerMonth)} ${currency} a month may be too high: some payments have no category and could be card bills.${outgoLow == null ? "" : ` Without the unconfirmed ones it is ${full(outgoLow)}.`} `}
                <Link href="/unsorted" className="underline">
                  Sort them
                </Link>
              </li>
            )}
          </ul>
        )}

        <section className="card-surface rounded-2xl p-5 mb-6">
          <h2 className="display text-xl mb-3">If you needed money quickly</h2>
          <form className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-ink-subtle">
              {`Amount (${currency})`}
              <input
                name="need"
                inputMode="numeric"
                defaultValue={typed}
                placeholder="500,000"
                className="block mt-1 w-44 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 py-1.5 text-sm text-ink"
              />
            </label>
            <button className="px-3 py-1.5 rounded-lg text-sm bg-ink text-paper">Show where from</button>
          </form>
          <div aria-live="polite" className="text-sm mt-4">
            {typed && need == null && <p>Enter an amount above zero, such as 500,000.</p>}
            {plan && (
              <ul className="space-y-1">
                <li>{`From cash: ${full(plan.cash)} ${currency}, leaving ${full(cash - plan.cash)}.`}</li>
                {plan.sell > 0 && <li>{`From shares and ordinary funds: ${full(plan.sell)} ${currency}, within days.`}</li>}
                {plan.guess > 0 && guess && (
                  <li>{`From ${guess.name}: ${full(plan.guess)} ${currency}, only if it can be sold that fast.`}</li>
                )}
                {plan.short > 0 && (
                  <li className="text-oxblood-bright">{`Not covered: ${full(plan.short)} ${currency}. Anything else you own is in tax funds, property or owed to you.`}</li>
                )}
              </ul>
            )}
          </div>
        </section>

        {tiers
          .filter((t) => t.holdings.length > 0)
          .map((t) => (
            <section key={t.speed} className="mb-6">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="display text-xl">{TIERS[t.speed].title}</h2>
                <p className="metric text-lg whitespace-nowrap">
                  {full(t.total)} <span className="text-xs text-ink-subtle">{currency}</span>
                </p>
              </div>
              <p className="text-xs text-ink-subtle mt-1 mb-3 max-w-3xl">{TIERS[t.speed].about}</p>
              <ul className="card-surface rounded-2xl px-4 text-sm">
                {t.holdings.map((h) => (
                  <li key={h.id} className="flex justify-between gap-4 py-3 border-b last:border-b-0">
                    <span className="min-w-0 break-words">
                      {h.name} <span className="text-xs text-ink-subtle">{ownerOf.get(h.id)}</span>
                      {h.loan > 0 && (
                        <span className="block text-xs text-ink-subtle">{`Worth ${full(h.value)}, less a loan of ${full(h.loan)}`}</span>
                      )}
                    </span>
                    <span className="whitespace-nowrap">{full(h.value - h.loan)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </main>
    </AppShell>
  );
}
