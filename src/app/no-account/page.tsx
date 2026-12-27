import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { PlaceRows } from "@/components/place-rows";
import { batchRows, unlockedBy, type Batch, type HomeAccount, type PlacedTx } from "@/lib/no-account";

const REASON: Record<Exclude<Batch["reason"], "bill-total" | null>, string> = {
  "same-name": "The same name was on this account before",
  named: "The account's name is in the description",
  "bank-move": "Money moved by bank transfer, or a card bill paid from the bank",
  "same-upload": "Saved in the same upload as rows from this account",
};
const monthName = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

// Where a group with no likely account came from.
const groupTitle = (b: Batch) => {
  if (!b.upload) return monthName(b.month!);
  const [from, to] = [day(b.rows[0].occurred_at), day(b.rows[b.rows.length - 1].occurred_at)];
  return `${b.rows.length} rows from one upload, ${from === to ? from : `${from} to ${to}`}`;
};

// Rows change only when a button is pressed, and only their account changes.
export default async function NoAccountPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [workspaceRes, accountRes] = await Promise.all([
    supabase.from("workspaces").select("id, name, base_currency").order("name"),
    supabase.from("accounts").select("id, name, type, workspace_id").order("name"),
  ]);
  const failed = workspaceRes.error ?? accountRes.error;
  if (failed) throw new Error(`Could not load accounts: ${failed.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const accounts = (accountRes.data ?? []) as HomeAccount[];

  const transactions = await fetchAllRows<PlacedTx>((from, to) =>
    supabase
      .from("transactions")
      .select("id, workspace_id, account_id, occurred_at, description, amount, tx_type, direction, created_at")
      .in("workspace_id", workspaces.map((w) => w.id))
      .order("occurred_at")
      .order("id")
      .range(from, to)
  );
  const batches = batchRows(transactions, accounts);
  const unlocked = unlockedBy(batches, transactions, accounts);
  const count = batches.reduce((s, b) => s + b.rows.length, 0);
  const nameOf = (id: string) => workspaces.find((w) => w.id === id)?.name ?? "";
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Rows with no account</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-3xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-4">
          {count > 0 &&
            `${count.toLocaleString("en-US")} rows were saved without saying which card or bank account they came from. `}
          Putting them in the right account shows which statements are really missing. Amounts and categories stay the same.{" "}
          <Link href="/coverage" className="underline hover:text-ink">
            See Missing statements
          </Link>
        </p>
        {unlocked > 0 && (
          <p className="text-sm mb-4">
            {`Start with the groups marked “Likely”. Once they are placed, ${unlocked} more ${unlocked === 1 ? "row gets" : "rows get"} a likely account too.`}
          </p>
        )}
        <PlaceRows
          currency={workspaces[0].base_currency}
          accounts={accounts.map((a) => ({ id: a.id, name: `${a.name} (${nameOf(a.workspace_id)})` }))}
          batches={batches.map((b) => ({
            key: b.key,
            accountId: b.accountId,
            title: b.accountId
              ? `Likely ${accountName(b.accountId)}, saved in ${nameOf(b.workspaceId)}`
              : `${groupTitle(b)}, saved in ${nameOf(b.workspaceId)}`,
            why: b.reason
              ? `${b.reason === "bill-total" ? `One upload. ${b.bill!.rows} of its rows add up to exactly ${b.bill!.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, the bill paid on ${day(b.bill!.paidOn)}` : REASON[b.reason]}. Untick any that don't belong.`
              : b.upload
                ? "Saved together, so most are likely from one card. Find a few in your card apps, untick any from another card, then choose the account."
                : "No clue in the description. Untick rows from other cards, then choose the account.",
            rows: b.rows.map((r) => ({
              id: r.id,
              text: `${day(r.occurred_at)}, ${r.description?.trim() || "No description"}`,
              amount: Number(r.amount),
            })),
          }))}
        />
      </main>
    </AppShell>
  );
}
