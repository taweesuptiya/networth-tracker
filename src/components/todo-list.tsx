import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { listBills, type BillDebt, type LoanPayment } from "@/lib/bills";
import { summarizeCoverage, type CoverageAccount } from "@/lib/coverage";
import { LIMITS, daysBetween } from "@/lib/health";
import { buildQuestions, type FlaggedTx } from "@/lib/review-queue";
import { ASIDE_CATEGORY, findSavedTwice, type SavedTx } from "@/lib/saved-twice";
import { buildTodos, type Todo } from "@/lib/todo";
import { summarizeUnsorted, type UnsortedTx } from "@/lib/unsorted";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
type Row = FlaggedTx & UnsortedTx & SavedTx & { account_id: string | null };
type HeldAsset = { name: string; workspace_id: string; price_source: string | null; updated_at: string | null };

async function findTodos(): Promise<{ todos: Todo[]; currency: string }> {
  const supabase = await createClient();
  const [workspaceRes, accountRes, debtRes, paymentRes, assetRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase.from("accounts").select("id, name, type, workspace_id").order("name"),
    supabase
      .from("debts")
      .select("id, workspace_id, name, lender, debt_type, account_ref, balance, balance_as_of, next_due_date, next_due_amount")
      .eq("is_active", true)
      .order("name"),
    supabase.from("debt_payments").select("debt_id, paid_on, total_paid").order("paid_on", { ascending: false }).limit(200),
    supabase.from("assets").select("name, workspace_id, price_source, updated_at").order("name"),
  ]);
  const failed = workspaceRes.error ?? accountRes.error ?? debtRes.error ?? paymentRes.error ?? assetRes.error;
  if (failed) throw new Error(failed.message);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  const transactions = await fetchAllRows<Row>((from, to) =>
    supabase
      .from("transactions")
      .select(
        "id, workspace_id, occurred_at, description, amount, direction, tx_type, category, account_id, needs_review, review_reason, linked_tx_id"
      )
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

  const unsorted = summarizeUnsorted(transactions).rows;
  const advice = new Map(unsorted.map((r) => [r.tx.id, r.advice]));
  // Rows told to wait need a statement first, so they aren't something to answer now.
  const questions = buildQuestions(transactions, (id) => advice.get(id) ?? null).filter((q) => !q.wait);
  const flagged = new Set(transactions.filter((t) => t.needs_review).map((t) => t.id));
  const toSort = unsorted.filter((r) => !flagged.has(r.tx.id) && r.advice?.do !== "wait");
  const twice = findSavedTwice(
    transactions.filter((t) => t.tx_type === "expense" || (t.tx_type === "transfer" && t.category === ASIDE_CATEGORY))
  );
  const coverage = summarizeCoverage({
    accounts: (accountRes.data ?? []) as CoverageAccount[],
    workspaces,
    transactions,
    today,
  });
  const bills = listBills({
    debts: (debtRes.data ?? []) as BillDebt[],
    payments: transactions,
    loanPayments: (paymentRes.data ?? []) as LoanPayment[],
    today,
  });
  const sum = (list: { amount: number }[]) => list.reduce((s, t) => s + Number(t.amount), 0);
  return {
    currency: workspaces[0]?.base_currency ?? "",
    todos: buildTodos({
      bills: bills.map((b) => ({ name: b.names.join(" and "), days: b.days, left: b.left, overstated: b.overstated })),
      review: {
        questions: questions.length,
        rows: questions.reduce((s, q) => s + q.rows.length, 0),
        total: questions.reduce((s, q) => s + q.total, 0),
      },
      twice: { charges: twice.pairs.length, total: twice.total },
      unsorted: { rows: toSort.length, total: sum(toSort.map((r) => r.tx)) },
      statements: { cardMonths: coverage.billOnly, quietMonths: coverage.empty },
      oldValues: ((assetRes.data ?? []) as HeldAsset[])
        .filter(
          (a) =>
            (!a.price_source || a.price_source === "manual") &&
            (!a.updated_at || daysBetween(a.updated_at, today) > LIMITS.manualWarn)
        )
        .map((a) => a.name),
    }),
  };
}

const Frame = ({ children }: { children: React.ReactNode }) => (
  <section className="card-surface rounded-2xl p-5 mb-6" aria-label="What to fix next">
    <h2 className="display italic text-xl leading-none mb-3">What to fix next</h2>
    {children}
  </section>
);

export const TodoListLoading = () => (
  <Frame>
    <p className="text-sm text-ink-subtle">Checking your records…</p>
  </Frame>
);

// Covers every workspace. A failed read says so, and leaves the dashboard working.
export async function TodoList() {
  let found: Awaited<ReturnType<typeof findTodos>>;
  try {
    found = await findTodos();
  } catch {
    return (
      <Frame>
        <p className="text-sm text-ink-subtle">Couldn&apos;t check your records. Refresh to try again.</p>
      </Frame>
    );
  }
  const { todos, currency } = found;
  return (
    <Frame>
      {todos.length === 0 && <p className="text-sm text-ink-subtle">Nothing to fix. Your records are complete.</p>}
      <ol>
        {todos.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t first:border-t-0 py-3">
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-sm font-medium">
                {t.title}
                {t.urgent && <span className="text-oxblood-bright"> · first</span>}
              </p>
              <p className="text-xs text-ink-subtle mt-1">{t.why}</p>
            </div>
            {t.amount != null && (
              <p className="text-sm whitespace-nowrap">
                {full(t.amount)} <span className="text-xs text-ink-subtle">{currency}</span>
              </p>
            )}
            <Link
              href={t.href}
              className="px-3 py-1.5 rounded-lg text-sm border border-zinc-300 dark:border-zinc-700 hover:text-ink whitespace-nowrap"
            >
              {t.action}
            </Link>
          </li>
        ))}
      </ol>
    </Frame>
  );
}
