import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import { BillList, type BillCard } from "@/components/bill-actions";
import { StatCard } from "@/components/page-parts";
import { listBills, type Bill, type BillDebt, type BillPayment, type LoanPayment } from "@/lib/bills";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const inDays = (n: number) =>
  n === 0 ? "due today" : n > 0 ? `due in ${n} ${n === 1 ? "day" : "days"}` : `was due ${-n} ${n === -1 ? "day" : "days"} ago`;

function toCard(b: Bill, owner: string, currency: string, today: string): BillCard {
  const title = b.names.join(" and ");
  const base = { key: b.key, ids: b.ids, title, owner, amount: full(b.due) };
  const stale = b.overstated > 0;
  const full0 = (paidOn: string) => ({ label: "Paid in full", stillOwed: 0, paidOn });
  if (b.status === "paid")
    return {
      ...base,
      status: b.paidOn ? `paid on ${date(b.paidOn)}` : "paid",
      alert: false,
      text: stale
        ? `A payment of ${full(b.paid)} covers this bill, but it still counts as a debt. Mark it paid to correct your net worth.`
        : "Nothing to do.",
      choices: stale && b.paidOn ? [full0(b.paidOn)] : [],
    };
  if (b.status === "part" && b.isCard)
    return {
      ...base,
      status: `${inDays(b.days)}, ${full(b.paid)} paid on ${date(b.paidOn!)}`,
      alert: true,
      text: `${full(b.left)} ${currency} less was paid than the ${b.names.length > 1 ? "bills" : "bill"} came to. Check the card's app: points or a refund may have covered it, or it may still be owed.`,
      choices: [{ label: `${full(b.left)} still owed`, stillOwed: b.left, paidOn: b.paidOn! }, full0(b.paidOn!)],
    };
  return {
    ...base,
    status: `${inDays(b.days)}, ${date(b.dueDate)}`,
    alert: b.days <= 3,
    text: b.once
      ? "Owed to a person. After you pay it, record it on Lent and borrowed."
      : !b.isCard
      ? b.days < 0
        ? "No payment is saved since this was due. Check that it went out."
        : "Loan payments update here once the bank's receipt is saved."
      : b.days < 0
        ? "No payment is saved for this bill. If you paid it, mark it paid. If not, pay it soon to avoid interest."
        : "No payment is saved yet. Mark it paid once you've paid it in your bank app.",
    choices: b.isCard ? [full0(today)] : [],
  };
}

// The buttons update saved balances only. No money moves from here.
export default async function BillsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, debtRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase
      .from("debts")
      .select(
        "id, workspace_id, name, lender, debt_type, account_ref, balance, balance_as_of, next_due_date, next_due_amount"
      )
      .eq("is_active", true)
      .order("name"),
  ]);
  // A failed read must not look like "no bills".
  const failed = workspaceRes.error ?? debtRes.error;
  if (failed) throw new Error(`Could not load bills: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const debts = (debtRes.data ?? []) as BillDebt[];
  const since = debts.map((d) => d.balance_as_of).filter((d): d is string => !!d).sort()[0] ?? "2000-01-01";

  const [paymentRes, loanRes] = await Promise.all([
    // Few enough for one read: card payments and transfers since the oldest saved balance.
    supabase
      .from("transactions")
      .select("workspace_id, occurred_at, description, amount, direction, tx_type, category")
      .in("tx_type", ["cc_payment", "transfer"])
      .eq("direction", "debit")
      .gte("occurred_at", since)
      .order("occurred_at", { ascending: false })
      .limit(1000),
    supabase.from("debt_payments").select("debt_id, paid_on, total_paid").gte("paid_on", since),
  ]);
  const failedPayments = paymentRes.error ?? loanRes.error;
  if (failedPayments) throw new Error(`Could not load bills: ${failedPayments.message}`);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const bills = listBills({
    debts,
    payments: (paymentRes.data ?? []) as BillPayment[],
    loanPayments: (loanRes.data ?? []) as LoanPayment[],
    today,
  });
  const currency = workspaces[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));
  const open = bills.filter((b) => b.status !== "paid");
  const sum = (list: Bill[], pick: (b: Bill) => number) => list.reduce((s, b) => s + pick(b), 0);
  const overstated = sum(bills, (b) => b.overstated);
  const next = open.filter((b) => b.days >= 0).sort((a, b) => a.days - b.days)[0];

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Bills due</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm mb-4">
          <Link href="/cash-ahead" className="underline text-ink-subtle hover:text-ink">
            Will my cash cover these?
          </Link>
        </p>
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          Card and loan bills, checked against the payments saved since each balance. Marking a bill paid corrects the
          balance saved here. It doesn&apos;t send any money.{" "}
          <Link href="/debt" className="underline hover:text-ink">
            See Debt &amp; Equity
          </Link>
          {open.some((b) => b.once) && (
            <>
              {" "}
              <Link href="/owed" className="underline hover:text-ink">
                Record a payment to a person
              </Link>
            </>
          )}
        </p>
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
          <StatCard
            label="Left to pay"
            value={full(sum(open, (b) => b.left))}
            unit={currency}
            sub={`${open.length} ${open.length === 1 ? "bill" : "bills"} not settled here`}
          />
          <StatCard
            label="Next due"
            value={next ? full(next.left) : "—"}
            unit={next ? currency : ""}
            sub={next ? `${next.names.join(" and ")}, ${date(next.dueDate)}` : "Nothing coming up"}
          />
          <StatCard
            label="Paid but still counted as debt"
            value={full(overstated)}
            unit={currency}
            sub={overstated > 0 ? "Your net worth shows this much too low" : "Balances match the payments"}
          />
        </section>
        <section className="mb-6">
          <h2 className="display text-xl mb-3">Bills</h2>
          <BillList
            bills={bills.map((b) => toCard(b, nameById.get(b.workspaceId) ?? "—", currency, today))}
            currency={currency}
          />
        </section>
      </main>
    </AppShell>
  );
}
