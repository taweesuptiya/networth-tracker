import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { UnsortedList, type SortRow } from "@/components/unsorted-list";
import { lookUpReason, summarizeUnsorted, type Clue, type UnsortedRow, type UnsortedTx } from "@/lib/unsorted";

const full = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const COUNTED_AS: Record<string, string> = {
  expense: "Spending",
  auto: "Not decided",
  income: "Income",
  reimbursement: "Payback",
};
// Why a row is suggested the way it is, and what to do about it.
const whyText = ({ tx, clue, advice }: UnsortedRow, cardName: string) => {
  switch (clue?.kind) {
    case "card-bill":
      return advice?.do === "file"
        ? `This is a card bill: ${cardName} shows it paid on ${date(clue.paidOn)}, and its purchases are saved. Filing it as a card bill stops them counting twice.`
        : `Leave this one for now. It's a card bill, paid on ${date(clue.paidOn)}, but ${clue.saved > 0 ? `only ${full(clue.saved)} of its ${full(tx.amount)}` : "none of it"} is saved as purchases on ${cardName}. Upload that card's statement first, or this spending drops out of your totals.`;
    case "maybe-card-bill":
      return "Check this one first. It's worded like card bills you paid before. If it is one, file it as a card bill only once that card's statement is uploaded.";
    case "same-as-before":
      return `You filed the same wording and amount as ${clue.category} ${clue.times === 1 ? "once" : `${clue.times} times`} before.`;
    case "payback":
      return `Probably money paid back: it matches ${clue.paidFor.slice(0, 40)} on ${date(clue.paidOn)}.`;
    case "same-code":
      return `A guess: ${clue.times} of ${clue.of} payments with this bank code were ${clue.category}. Check it before you accept.`;
    default:
      return tx.direction === "debit"
        ? "No earlier payment matches this. Look it up in your bank app, then choose a category."
        : "No earlier payment matches this. If a person paid you back, choose Paid back to me, so it lowers spending instead of adding income.";
  }
};

// Nothing is saved until a button is pressed. Clues draw on every workspace,
// because a bill is often paid from one and the card kept in the other.
export default async function UnsortedPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  // A failed read must not look like "nothing to sort".
  if (workspaceRes.error) throw new Error(`Could not load transactions: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));

  const transactions = await fetchAllRows<UnsortedTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, direction, tx_type, category, account_id")
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const accountRes = await supabase.from("accounts").select("id, name");
  if (accountRes.error) throw new Error(`Could not load transactions: ${accountRes.error.message}`);
  const accountName = new Map((accountRes.data ?? []).map((a) => [a.id as string, a.name as string]));

  const s = summarizeUnsorted(transactions);
  // Categories already used in each workspace, most used first.
  const used = new Map<string, Map<string, number>>();
  for (const t of transactions) {
    const c = t.category?.trim();
    if (!c) continue;
    const m = used.get(t.workspace_id) ?? new Map<string, number>();
    used.set(t.workspace_id, m.set(c, (m.get(c) ?? 0) + 1));
  }
  const accountLabel = (id: string) => accountName.get(id) ?? "another card";
  const rows: SortRow[] = s.rows.map((r) => {
    const { tx, clue, advice } = r;
    const isBill = clue?.kind === "card-bill" || clue?.kind === "maybe-card-bill";
    const card = clue?.kind === "card-bill" && clue.accountId ? accountName.get(clue.accountId) : null;
    return {
      id: tx.id,
      date: date(tx.occurred_at),
      name: tx.description?.trim() || "No description",
      workspace: nameById.get(tx.workspace_id) ?? "—",
      countedAs: (COUNTED_AS[tx.tx_type] ?? tx.tx_type).toLowerCase(),
      direction: tx.direction,
      amount: full(tx.amount),
      value: Number(tx.amount),
      startType: tx.tx_type === "auto" ? (tx.direction === "debit" ? "expense" : "income") : tx.tx_type,
      categories: [...(used.get(tx.workspace_id) ?? [])].sort((a, b) => b[1] - a[1]).map(([c]) => c),
      suggestion:
        advice?.do === "file" ? { txType: advice.txType, category: advice.category, sure: advice.sure } : null,
      wait: advice?.do === "wait",
      why: lookUpReason(r, accountLabel) ?? whyText(r, card ?? "that card"),
      link: isBill && advice?.do === "wait" ? { href: "/coverage", label: "See which statements are missing" } : null,
    };
  });

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Unsorted</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          Transactions with no category that still count in your totals, largest first. Each one says what it probably is
          and what to do. Nothing changes until you press a button, and you can undo it.{" "}
          <Link href="/questions" className="underline hover:text-ink">
            Answer flagged rows one at a time
          </Link>
        </p>
        {s.cardBills.count + s.maybeCardBills.count > 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            Paying a card bill isn&apos;t spending: the purchases on the card are. But if those purchases were never
            uploaded, the bill is the only record of them, so upload the statement before you refile it.
          </p>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
          <StatCard label="Spending with no category" value={s.spending} currency={currency} sub="All years on record" />
          <StatCard label="Money in with no category" value={s.moneyIn} currency={currency} sub="Income and paybacks" />
          <StatCard
            label="Card bills counted as spending"
            value={s.cardBills.total}
            currency={currency}
            sub={`${s.cardBills.count} confirmed by the card's payment record`}
          />
          <StatCard
            label="Maybe card bills"
            value={s.maybeCardBills.total}
            currency={currency}
            sub={`${s.maybeCardBills.count} to check, not confirmed`}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">To sort</h2>
          <UnsortedList rows={rows} currency={currency} />
        </section>
      </main>
    </AppShell>
  );
}

function StatCard({
  label,
  value,
  currency,
  sub,
}: {
  label: string;
  value: number | null;
  currency: string;
  sub: string;
}) {
  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-xs text-ink-subtle">{label}</p>
      <p
        className={
          "metric text-2xl mt-3 whitespace-nowrap " + (value != null && value < 0 ? "text-oxblood-bright" : "")
        }
      >
        {full(value)} <span className="text-xs text-ink-subtle">{currency}</span>
      </p>
      <p className="text-xs text-ink-subtle mt-3">{sub}</p>
    </div>
  );
}
