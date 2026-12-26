import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app-shell";
import { dueState } from "@/lib/debt-due";
import { LoanCharts } from "@/components/loan-charts";
import {
  debtKind,
  summarizeDebt,
  type Debt,
  type DebtAsset,
  type DebtPayment,
  type DebtWorkspace,
} from "@/lib/debt";

const full = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 });

const date = (iso: string | null) =>
  iso
    ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—";

function nextDue(d: Debt, today: string): string {
  const state = dueState(d, today);
  if (state === "none") return "—";
  if (state === "paid") return "Paid";
  const amount = d.next_due_amount == null ? "" : ` · ${full(Number(d.next_due_amount))}`;
  return `${date(d.next_due_date)}${amount}${state === "late" ? " · date passed" : ""}`;
}

export default async function DebtPage({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, assetRes, debtRes, paymentRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency, usd_to_thb").order("name"),
    supabase
      .from("assets")
      .select("id, workspace_id, units, price_per_unit, manual_value, currency, updated_at"),
    supabase
      .from("debts")
      .select(
        "id, workspace_id, name, debt_type, interest_rate, balance, balance_as_of, next_due_date, next_due_amount, secured_asset_id, is_active"
      )
      .order("balance", { ascending: false }),
    supabase
      .from("debt_payments")
      .select("id, debt_id, paid_on, total_paid, principal, interest, balance_after, split_source")
      .order("paid_on", { ascending: false }),
  ]);
  // A failed read must not look like "no debts".
  const failed = workspaceRes.error ?? assetRes.error ?? debtRes.error ?? paymentRes.error;
  if (failed) throw new Error(`Could not load debts: ${failed.message}`);

  const workspaces = (workspaceRes.data ?? []) as DebtWorkspace[];
  if (workspaces.length === 0) redirect("/");

  // No ?ws= (or an unknown one) means Household: every workspace together.
  const params = await searchParams;
  const active = workspaces.find((w) => w.id === params.ws);
  const viewName = active?.name ?? "Household";
  const inView = active ? [active] : workspaces;
  const currency = inView[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));

  const s = summarizeDebt({
    workspaces: inView,
    assets: (assetRes.data ?? []) as DebtAsset[],
    debts: (debtRes.data ?? []) as Debt[],
    payments: (paymentRes.data ?? []) as DebtPayment[],
    year: new Date().getUTCFullYear(),
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const hasHomeLoan = s.loanTotal > 0 || s.loanPayments.length > 0;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <h1 className="display text-4xl md:text-5xl leading-[1.05]">
            Debt &amp; Equity, {viewName.toLowerCase()}
          </h1>
          <nav
            aria-label="View"
            className="flex self-start md:self-auto rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5"
          >
            <ViewLink href="/debt" label="Household" active={!active} />
            {[...workspaces].reverse().map((w) => (
              <ViewLink
                key={w.id}
                href={`/debt?ws=${w.id}`}
                label={w.name}
                active={w.id === active?.id}
              />
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <section
          className={
            "grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6 " + (hasHomeLoan ? "xl:grid-cols-4" : "")
          }
        >
          <StatCard
            label="Net worth after debts"
            value={s.netWorth}
            currency={currency}
            sub={`Assets ${full(s.assetsTotal)} less debts ${full(s.debtsTotal)}`}
          />
          <StatCard
            label="Debts"
            value={s.debtsTotal}
            currency={currency}
            sub={
              hasHomeLoan
                ? `Home loan ${full(s.loanTotal)} · Cards ${full(s.cardTotal)}`
                : `Cards ${full(s.cardTotal)}`
            }
          />
          {hasHomeLoan && (
            <>
              <StatCard
                label="Home equity, condo value less loan"
                value={s.homeEquity}
                currency={currency}
                sub={`Condo ${full(s.condo)} · Loan ${full(s.loanTotal)}`}
              />
              <StatCard
                label="Home loan paid off this year"
                value={s.principalYtd}
                currency={currency}
                sub={`Interest paid this year ${full(s.interestYtd)}`}
              />
            </>
          )}
        </section>

        {s.homeEquity != null && s.homeEquity < 0 && (
          <p className="card-surface rounded-2xl p-4 mb-6 text-sm text-ink-subtle">
            The condo is saved at {full(s.condo)} {currency}, last set {date(s.condoSetOn)}, but
            the home loan still owes {full(s.loanTotal)} {currency}. That is why home equity is
            below zero. Updating the condo&apos;s value on the Marriage dashboard corrects it.
          </p>
        )}

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Debts</h2>
          <Table
            head={["Debt", "Owner", "Kind", `Owed (${currency})`, "As of", "Rate", "Next due"]}
            numeric={[3, 5]}
            empty={`No debts recorded for ${viewName}.`}
            rows={s.debts.map((d) => ({
              key: d.id,
              cells: [
                d.name,
                nameById.get(d.workspace_id) ?? "—",
                debtKind(d.debt_type),
                full(Number(d.balance)),
                date(d.balance_as_of),
                d.interest_rate == null ? "—" : `${Number(d.interest_rate).toFixed(2)}%`,
                nextDue(d, today),
              ],
            }))}
          />
          <p className="text-xs text-ink-subtle mt-2">
            A card&apos;s balance is its latest statement total until that statement is seen as
            paid. Later spending counts once the next statement arrives.{" "}
            <Link href="/bills" className="underline hover:text-ink">
              See bills due and mark them paid
            </Link>{" "}
            <Link href="/owed" className="underline hover:text-ink">
              See money lent and borrowed
            </Link>
          </p>
        </section>

        {s.loanPayments.length > 0 && <LoanCharts payments={s.loanPayments} />}

        <section className="mb-6">
          <h2 className="display text-xl mb-1">Home loan payments</h2>
          <p className="text-xs text-ink-subtle mb-3">
            Each payment&apos;s principal lowers the loan and adds the same amount to your equity.
            Equity here is the condo&apos;s saved value less the loan left.{" "}
            {hasHomeLoan && (
              <Link href="/payoff" className="underline hover:text-ink">
                See when the loan ends
              </Link>
            )}
          </p>
          <Table
            head={[
              "Paid",
              `Paid (${currency})`,
              "Principal",
              "Interest",
              "Loan left",
              "Equity after",
              "Split from",
            ]}
            numeric={[1, 2, 3, 4, 5]}
            empty={`No home loan in ${viewName}.`}
            rows={[...s.loanPayments].reverse().map((p) => ({
              key: p.id,
              cells: [
                date(p.paidOn),
                full(p.paid),
                full(p.principal),
                full(p.interest),
                full(p.loanLeft),
                full(p.equityAfter),
                p.estimated ? "Estimate" : "Bank receipt",
              ],
            }))}
          />
        </section>
      </main>
    </AppShell>
  );
}

function ViewLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        "px-3 py-1 text-xs rounded-md transition-colors " +
        (active ? "bg-ink text-paper" : "text-ink-subtle hover:text-ink")
      }
    >
      {label}
    </Link>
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

function Table({
  head,
  numeric,
  rows,
  empty,
}: {
  head: string[];
  numeric: number[];
  rows: { key: string; cells: string[] }[];
  empty: string;
}) {
  const align = (i: number) => (numeric.includes(i) ? "text-right" : "text-left");
  return (
    <div className="card-surface rounded-2xl overflow-x-auto">
      <table className="w-full text-sm whitespace-nowrap">
        <thead>
          <tr className="border-b text-xs text-ink-subtle">
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-3 font-medium ${align(i)}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="px-3 py-6 text-ink-subtle">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.key} className="border-b last:border-b-0">
              {r.cells.map((c, i) => (
                <td
                  key={i}
                  className={`px-3 py-3 ${align(i)} ${
                    numeric.includes(i) && c.startsWith("-") ? "text-oxblood-bright" : ""
                  }`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
