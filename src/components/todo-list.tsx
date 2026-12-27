import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { listBills, type BillDebt, type LoanPayment } from "@/lib/bills";
import { summarizeCoverage, type CoverageAccount } from "@/lib/coverage";
import { toCheck, type HandAsset } from "@/lib/balances";
import { expectedEvents, monthEnd, nextMonth, project, usualSpending } from "@/lib/cash-ahead";
import { summarizeIncome } from "@/lib/income";
import { valueInBase } from "@/lib/money";
import { leftOver, type ImportFile } from "@/lib/left-over";
import { maybeLoans } from "@/lib/owed";
import { parsePerson } from "@/lib/people";
import { ruleOutcome } from "@/lib/rule-check";
import { findRuleIdeas, type FiledTx } from "@/lib/rule-ideas";
import type { CategoryAlias, Rule } from "@/lib/tx-rules";
import { buildQuestions, type FlaggedTx } from "@/lib/review-queue";
import { ASIDE_CATEGORY, findSavedTwice, type SavedTx } from "@/lib/saved-twice";
import { buildTodos, type Todo } from "@/lib/todo";
import { filingError, summarizeUnsorted, type UnsortedTx } from "@/lib/unsorted";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
type Row = FlaggedTx & UnsortedTx & SavedTx & FiledTx & { account_id: string | null };
const bangkok = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(d);

async function findTodos(): Promise<{ todos: Todo[]; currency: string }> {
  const supabase = await createClient();
  const [workspaceRes, accountRes, debtRes, paymentRes, assetRes, ruleRes, aliasRes, fileRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase.from("accounts").select("id, name, type, workspace_id").order("name"),
    supabase
      .from("debts")
      .select("id, workspace_id, name, lender, debt_type, account_ref, balance, balance_as_of, next_due_date, next_due_amount")
      .eq("is_active", true)
      .order("name"),
    supabase.from("debt_payments").select("debt_id, paid_on, total_paid").order("paid_on", { ascending: false }).limit(200),
    supabase
      .from("assets")
      .select("id, workspace_id, name, type, price_source, units, price_per_unit, manual_value, currency, updated_at")
      .order("name"),
    supabase.from("tx_rules").select("*").eq("enabled", true),
    supabase.from("category_aliases").select("workspace_id, alias, category"),
    supabase.from("statement_imports").select("status, detail, received_at").eq("status", "saved").limit(1000),
  ]);
  const failed = workspaceRes.error ?? accountRes.error ?? debtRes.error ?? paymentRes.error ?? assetRes.error ?? ruleRes.error ?? aliasRes.error ?? fileRes.error;
  if (failed) throw new Error(failed.message);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string; usd_to_thb: number }[];
  const transactions = await fetchAllRows<Row>((from, to) =>
    supabase
      .from("transactions")
      .select(
        "id, workspace_id, occurred_at, description, amount, direction, tx_type, category, account_id, needs_review, review_reason, linked_tx_id, target_workspace_id, principal_amount"
      )
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const today = bangkok(new Date());
  const files = leftOver((fileRes.data ?? []) as ImportFile[], new Date());

  const unsorted = summarizeUnsorted(transactions).rows;
  const advice = new Map(unsorted.map((r) => [r.tx.id, r.advice]));
  // Rows told to wait need a statement first, so they aren't something to answer now.
  const questions = buildQuestions(transactions, (id) => advice.get(id) ?? null).filter((q) => !q.wait);
  const loans = maybeLoans(transactions, (d) => parsePerson(d) != null);
  const asked = new Set(loans.map((t) => t.id));
  const flagged = new Set(transactions.filter((t) => t.needs_review).map((t) => t.id));
  const toSort = unsorted.filter((r) => !flagged.has(r.tx.id) && !asked.has(r.tx.id) && r.advice?.do !== "wait");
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
  const currency = workspaces[0]?.base_currency ?? "";
  const rate = new Map(workspaces.map((w) => [w.id, Number(w.usd_to_thb ?? 32.33)]));
  const assets = ((assetRes.data ?? []) as HandAsset[])
    .filter((a) => rate.has(a.workspace_id))
    .map((a) => ({ ...a, updated_at: a.updated_at && bangkok(new Date(a.updated_at)) }));
  // Ones that go against a rule of yours are a choice, not a chore.
  const rules = findRuleIdeas(
    transactions,
    today,
    ruleOutcome(
      (ruleRes.data ?? []) as Rule[],
      (aliasRes.data ?? []) as (CategoryAlias & { workspace_id: string })[],
      accountRes.data ?? []
    )
  ).filter((i) => !i.now && !filingError(i.direction, i.txType, i.category));
  const doubts = summarizeIncome(transactions, today).doubts;
  const until = monthEnd(nextMonth(today.slice(0, 7)));
  const cashAhead = project({
    cash: assets.filter((a) => a.type === "Cash").reduce((s, a) => s + valueInBase(a, currency, rate.get(a.workspace_id)!), 0),
    today,
    until,
    events: expectedEvents({ transactions, bills, today, until }),
    spendPerMonth: Math.round(usualSpending(transactions, today)),
  });
  return {
    currency,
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
      leftOver: files ? files.waiting + files.refused : 0,
      oldValues: toCheck(assets, today)
        .filter((a) => a.due)
        .map((a) => a.name),
      loans: { payments: loans.length, total: sum(loans) },
      income: { payments: doubts.length, total: sum(doubts.map((d) => d.tx)) },
      rules: rules.length,
      cashOut: !cashAhead.belowZero
        ? null
        : {
            date: new Date(`${cashAhead.belowZero}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
            short: -cashAhead.lowest.balance,
          },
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
