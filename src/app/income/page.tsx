import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { RefileList, type RefileItem } from "@/components/refile-list";
import { ASK_FROM, NO_CATEGORY, summarizeIncome, type Doubt, type IncomeTx } from "@/lib/income";
import { splitPay } from "@/lib/work-costs";
import { pensionSign } from "@/lib/balances";

const full = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const show = (n: number) => (n === 0 ? "—" : full(n));
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const name = (t: IncomeTx) => {
  const text = t.description?.trim() || "No description";
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
};

function ask({ tx, why }: Doubt): Pick<RefileItem, "hint" | "suggest" | "choices" | "other"> {
  const other = { label: "Still income: name the source", txType: "income" };
  if (why === "refund")
    return {
      hint: "This came from the tax office, so it looks like a tax refund. It stays in income, under its own name.",
      suggest: true,
      choices: [{ label: "Tax refund", to: { tx_type: "income", category: "Tax refund" } }],
      other,
    };
  if (why === "claim")
    return {
      hint: "This came from an insurer. If it covered something you paid for, it isn't income.",
      choices: [{ label: "Insurance paid me back", to: { tx_type: "reimbursement", category: "Insurance" } }],
      other,
    };
  if (why === "payback")
    return {
      hint: `You mostly spend on ${tx.category?.trim()}, so this may be money paid back to you.`,
      choices: [{ label: "Paid back to me", to: { tx_type: "reimbursement", category: tx.category?.trim() ?? "" } }],
      other,
    };
  return {
    hint: "Its category doesn't say where the money came from. Type the source if it's income, or what it was for if someone paid you back.",
    choices: [{ label: "My own money, moved", to: { tx_type: "transfer_in", category: "Transfer" } }],
    other: {
      label: "Source, or what it was for",
      answers: [
        { label: "It's income", txType: "income" },
        { label: "Paid back to me", txType: "reimbursement" },
      ],
    },
  };
}

// Rows change only when a button is pressed.
export default async function IncomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  // A failed read must not look like "no income".
  if (workspaceRes.error) throw new Error(`Could not load income: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const workspaceName = new Map(workspaces.map((w) => [w.id, w.name]));

  const transactions = await fetchAllRows<IncomeTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, direction, tx_type, category")
      .in("workspace_id", workspaces.map((w) => w.id))
      .in("tx_type", ["income", "auto", "expense", "reimbursement"])
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const s = summarizeIncome(transactions, today);
  const { pay, claims } = splitPay(transactions, s.first);
  const total = (list: IncomeTx[]) => full(list.reduce((sum, t) => sum + Number(t.amount), 0));
  const spentOn = new Map<string, number>();
  for (const t of transactions) {
    const category = t.category?.trim();
    if (t.tx_type === "expense" && category) spentOn.set(category, (spentOn.get(category) ?? 0) + 1);
  }
  const categories = [
    ...new Set([
      ...s.sources.map((x) => x.name).filter((c) => c !== NO_CATEGORY),
      ...[...spentOn].sort((a, b) => b[1] - a[1]).map(([category]) => category),
    ]),
  ];
  const top = s.sources[0];
  const c = s.change;
  // Only worded differently when these load, so a failed read changes nothing else.
  const [planRes, assetRes] = await Promise.all([
    supabase.from("projections").select("workspace_id, config"),
    supabase.from("assets").select("workspace_id, type, name"),
  ]);
  const fund = planRes.error || assetRes.error ? null : pensionSign(planRes.data ?? [], assetRes.data ?? [], s);

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Income</h1>
      </header>

      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          {`Money counted as income since ${monthName(s.first)}, in ${workspaces.map((w) => w.name).join(" and ")} together. Moves between your own accounts and money paid back to you are left out.`}
        </p>

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
          <StatCard label="Income, last 12 months" value={s.total} currency={currency} sub="This month so far included" />
          {c ? (
            <StatCard
              label="Usual monthly pay now"
              value={c.now}
              currency={currency}
              sub={`${full(Math.abs(c.now - c.before))} ${c.now < c.before ? "less" : "more"} than before ${monthName(c.since)}`}
            />
          ) : (
            <StatCard
              label="Biggest source"
              value={top?.total ?? null}
              currency={currency}
              sub={top ? `${top.name}, ${top.share.toFixed(0)}% of all income` : "No income saved yet"}
            />
          )}
          <StatCard
            label="Income with no category"
            value={s.unsorted?.total ?? 0}
            currency={currency}
            sub={s.unsorted ? `${s.unsorted.payments} payments` : "Every payment has one"}
          />
          <StatCard
            label="May not be income"
            value={s.doubts.reduce((sum, d) => sum + Number(d.tx.amount), 0)}
            currency={currency}
            sub={s.doubts.length > 0 ? `${s.doubts.length} to check, listed below` : "Nothing to check"}
          />
        </section>

        {(c || s.unsorted || pay.length + claims.length > 0) && (
          <ul className="card-surface rounded-2xl p-4 mb-6 text-sm space-y-2">
            {c && (
              <li>
                {`Pay went from about ${full(c.before)} to ${full(c.now)} a month in ${monthName(c.since)}. ${fund ? `The drop is the same as your plan puts into a provident fund, so it is probably money saved, not lower pay. The fund isn't in your net worth yet. ` : "If that will last, your plan should use it. "}`}
                <Link href={fund ? "/balances" : "/plan-restart"} className="underline">
                  {fund ? "Add its balance" : "Restart the plan with it"}
                </Link>
              </li>
            )}
            {s.unsorted && (
              <li>
                {`${full(s.unsorted.total)} ${currency} came in with no category, so its source is unknown. `}
                <Link href="/unsorted" className="underline">
                  Sort it
                </Link>
              </li>
            )}
            {pay.length + claims.length > 0 && (
              <li>
                {pay.length > 0 &&
                  `${total(pay)} ${currency} is named bonus or salary but counts as money paid back, so it's missing here. `}
                {claims.length > 0 &&
                  `${pay.length > 0 ? "Another " : ""}${total(claims)} ${currency} ${pay.length > 0 ? "has the same kind of name" : "is named bonus or salary"} but matches a work cost, so it may be a claim paid back. `}
                <Link href="/work-costs" className="underline">
                  Check {pay.length + claims.length === 1 ? "that" : "those"} {pay.length + claims.length === 1 ? "payment" : "payments"}
                </Link>
              </li>
            )}
          </ul>
        )}

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Where it comes from</h2>
          <Table
            head={["Source", `Total (${currency})`, "Share", "Payments", "Latest"]}
            numeric={[1, 2, 3]}
            empty="No income saved in the last 12 months."
            rows={s.sources.map((x) => ({
              key: x.name,
              cells: [x.name, full(x.total), `${x.share.toFixed(1)}%`, String(x.payments), date(x.last)],
            }))}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-1">Is this really income?</h2>
          <p className="text-xs text-ink-subtle mb-3">
            {`Payments of ${ASK_FROM} ${currency} or more that count as income but may be a refund or money paid back. You can undo a change until you leave the page.`}
          </p>
          <RefileList
            id="income"
            currency={currency}
            categories={categories}
            empty="Nothing here looks out of place."
            items={s.doubts.map((d) => ({
              key: d.tx.id,
              title: name(d.tx),
              detail: `${date(d.tx.occurred_at)}, ${workspaceName.get(d.tx.workspace_id) ?? "—"}, filed as ${d.tx.category?.trim()}`,
              amount: full(Number(d.tx.amount)),
              rows: [{ id: d.tx.id, was: { tx_type: d.tx.tx_type, category: d.tx.category } }],
              ...ask(d),
            }))}
          />
        </section>

        <section className="mb-6">
          <h2 className="display text-xl mb-3">Month by month</h2>
          <Table
            head={["Month", "Pay", "Other", NO_CATEGORY, `Total (${currency})`]}
            numeric={[1, 2, 3, 4]}
            empty=""
            rows={s.months.map((m) => ({
              key: m.month,
              cells: [monthName(m.month), show(m.pay), show(m.other), show(m.unsorted), show(m.total)],
            }))}
          />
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
