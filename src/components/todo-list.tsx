import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loadRecords } from "@/lib/records-load";
import { summarizeCoverage, type CoverageAccount } from "@/lib/coverage";
import { missingPension, pensionSign, toCheck } from "@/lib/balances";
import { cashDate, expectedEvents, monthEnd, nextMonth, project, usualSpending } from "@/lib/cash-ahead";
import { summarizeIncome } from "@/lib/income";
import { valueInBase } from "@/lib/money";
import { leftOver, type ImportFile } from "@/lib/left-over";
import { maybeLoans } from "@/lib/owed";
import { parsePerson } from "@/lib/people";
import { ruleOutcome } from "@/lib/rule-check";
import { findRuleIdeas } from "@/lib/rule-ideas";
import type { CategoryAlias, Rule } from "@/lib/tx-rules";
import { buildQuestions } from "@/lib/review-queue";
import { ASIDE_CATEGORY, findSavedTwice } from "@/lib/saved-twice";
import { buildTodos, timeLeft, type Todo } from "@/lib/todo";
import { daysToYearEnd, yearEndText } from "@/lib/brief";
import { loadTaxFunds } from "@/lib/tax-funds-load";
import { filingError, summarizeUnsorted } from "@/lib/unsorted";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

async function findTodos(): Promise<{ todos: Todo[]; currency: string }> {
  const { today, workspaces, accounts, assets, transactions, bills } = await loadRecords();
  const supabase = await createClient();
  const taxDays = daysToYearEnd(today); // December only
  const taxYear = Number(today.slice(0, 4));
  const [ruleRes, aliasRes, fileRes, planRes, tax] = await Promise.all([
    supabase.from("tx_rules").select("*").eq("enabled", true),
    supabase.from("category_aliases").select("workspace_id, alias, category"),
    supabase.from("statement_imports").select("status, detail, received_at").eq("status", "saved").limit(1000),
    supabase.from("projections").select("workspace_id, config"),
    taxDays == null ? null : loadTaxFunds(supabase, taxYear),
  ]);
  const failed = ruleRes.error ?? aliasRes.error ?? fileRes.error ?? planRes.error;
  if (failed) throw new Error(failed.message);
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
    accounts: accounts as CoverageAccount[],
    workspaces,
    transactions,
    today,
  });
  const sum = (list: { amount: number }[]) => list.reduce((s, t) => s + Number(t.amount), 0);
  const currency = workspaces[0]?.base_currency ?? "";
  const rate = new Map(workspaces.map((w) => [w.id, Number(w.usd_to_thb ?? 32.33)]));
  // Ones that go against a rule of yours are a choice, not a chore.
  const rules = findRuleIdeas(
    transactions,
    today,
    ruleOutcome(
      (ruleRes.data ?? []) as Rule[],
      (aliasRes.data ?? []) as (CategoryAlias & { workspace_id: string })[],
      accounts
    )
  ).filter((i) => !i.now && !filingError(i.direction, i.txType, i.category));
  const income = summarizeIncome(transactions, today);
  const doubts = income.doubts;
  const pension = missingPension(planRes.data ?? [], assets);
  const until = monthEnd(nextMonth(today.slice(0, 7)));
  const cash = assets
    .filter((a) => a.type === "Cash")
    .map((a) => ({ value: valueInBase(a, currency, rate.get(a.workspace_id)!), savedOn: a.updated_at }));
  const asOf = cashDate(cash, today);
  const cashAhead = project({
    cash: cash.reduce((s, a) => s + a.value, 0),
    today,
    asOf,
    until,
    events: expectedEvents({ transactions, bills, today, asOf, until }),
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
      noAccount: {
        rows: transactions.filter((t) => !t.account_id).length,
        months: coverage.maybeSaved.empty + coverage.maybeSaved.billOnly,
      },
      statements: {
        cardMonths: coverage.billOnly - coverage.maybeSaved.billOnly,
        quietMonths: coverage.empty - coverage.maybeSaved.empty,
      },
      leftOver: files ? files.waiting + files.refused : 0,
      pension: pension && { monthly: pension.monthly, sign: pensionSign(planRes.data ?? [], assets, income) },
      oldValues: toCheck(assets, today)
        .filter((a) => a.due)
        .map((a) => a.name),
      loans: { payments: loans.length, total: sum(loans) },
      income: { payments: doubts.length, total: sum(doubts.map((d) => d.tx)) },
      rules: rules.length,
      taxFunds:
        taxDays == null || !tax
          ? null
          : {
              year: taxYear,
              daysLeft: taxDays,
              deadline: yearEndText(taxDays),
              groups: tax.groups.map((g) => ({ name: g.group === "esg" ? "Thai ESG" : "RMF", bought: g.named + g.maybe, guessed: g.maybe, limit: g.limit })),
              unnamed: tax.unexplained,
            },
      cashOut: !cashAhead.belowZero
        ? null
        : {
            date: new Date(`${cashAhead.belowZero}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
            from:
              asOf < today
                ? new Date(`${asOf}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
                : null,
            days: Math.round((Date.parse(cashAhead.belowZero) - Date.parse(today)) / 86_400_000),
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
// `limit` shows only the first few, with a link to the rest on Records.
export async function TodoList({ limit }: { limit?: number }) {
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
  const { currency } = found;
  const todos = found.todos.slice(0, limit);
  return (
    <Frame>
      {todos.length === 0 && <p className="text-sm text-ink-subtle">Nothing to fix. Your records are complete.</p>}
      <ol>
        {todos.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t first:border-t-0 py-3">
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-sm font-medium">
                {t.title}
                {t.days != null && <span className="text-oxblood-bright">{` · ${timeLeft(t.days)}`}</span>}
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
      {found.todos.length > todos.length && (
        <p className="text-sm border-t pt-3">
          <Link href="/records" className="underline text-ink-subtle hover:text-ink">
            {found.todos.length - todos.length} more on Records
          </Link>
        </p>
      )}
    </Frame>
  );
}
