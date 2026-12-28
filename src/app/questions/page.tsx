import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { AppShell } from "@/components/app-shell";
import { ReviewQueue, type QueueItem } from "@/components/review-queue";
import { buildQuestions, type FlaggedTx, type Question } from "@/lib/review-queue";
import { lookUpReason, summarizeUnsorted, type UnsortedTx } from "@/lib/unsorted";

const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const date = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const COUNTED_AS: Record<string, string> = {
  expense: "spending",
  auto: "not decided",
  income: "income",
  reimbursement: "money paid back",
  transfer: "a move out, not spending",
  transfer_in: "a move in, not income",
  cc_payment: "a card bill",
  cc_payment_received: "a card payment received",
  asset_buy: "an investment bought",
  asset_sell: "an investment sold",
};

function why(q: Question): string {
  if (q.linked) return "This is matched to a row in your other workspace, so only the flag can be cleared here.";
  if (q.wait)
    return "This looks like a card bill whose purchases aren't saved. Leave it until that card's statement is uploaded, or the spending drops out of your totals.";
  if (q.suggestion?.sameAmount)
    return `Probably ${q.suggestion.category}: ${q.suggestion.sameAmount} earlier payments of the same amount were filed that way.`;
  if (q.suggestion) return `A guess: ${q.suggestion.category}, from similar payments. Check it before you accept.`;
  return "";
}

// Nothing is saved until a button is pressed.
export default async function ReviewQueuePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const workspaceRes = await supabase.from("workspaces").select("id, name, base_currency").order("name");
  // A failed read must not look like "nothing to review".
  if (workspaceRes.error) throw new Error(`Could not load the review queue: ${workspaceRes.error.message}`);
  const workspaces = (workspaceRes.data ?? []) as { id: string; name: string; base_currency: string }[];
  if (workspaces.length === 0) redirect("/");
  const currency = workspaces[0].base_currency;
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));

  const transactions = await fetchAllRows<FlaggedTx & UnsortedTx>((from, to) =>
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
  const accountRes = await supabase.from("accounts").select("id, name");
  if (accountRes.error) throw new Error(`Could not load the review queue: ${accountRes.error.message}`);
  const accountName = new Map((accountRes.data ?? []).map((a) => [a.id as string, a.name as string]));
  const unsorted = summarizeUnsorted(transactions).rows;
  const advice = new Map(unsorted.map((r) => [r.tx.id, r.advice]));
  const lookUp = new Map(unsorted.map((r) => [r.tx.id, lookUpReason(r, (id) => accountName.get(id) ?? "another card")]));
  const questions = buildQuestions(transactions, (id) => advice.get(id) ?? null);

  // Categories already used in each workspace, most used first.
  const used = new Map<string, Map<string, number>>();
  for (const t of transactions) {
    const c = t.category?.trim();
    if (!c) continue;
    const m = used.get(t.workspace_id) ?? new Map<string, number>();
    used.set(t.workspace_id, m.set(c, (m.get(c) ?? 0) + 1));
  }
  const items: QueueItem[] = questions.map((q) => {
    const first = q.rows[0];
    return {
      key: q.key,
      ask: q.ask,
      name: first.description?.trim() || "No description",
      workspace: nameById.get(first.workspace_id) ?? "—",
      countedAs: COUNTED_AS[first.tx_type] ?? first.tx_type,
      direction: first.direction,
      txType: first.tx_type,
      category: first.category,
      each: full(Number(first.amount)),
      total: full(q.total),
      rows: q.rows.map((r) => ({ id: r.id, date: date(r.occurred_at) })),
      suggestion: q.suggestion && { txType: q.suggestion.txType, category: q.suggestion.category },
      why: lookUp.get(first.id) ?? why(q),
      wait: q.wait,
      canKeep: q.canKeep,
      linked: q.linked,
      categories: [...(used.get(first.workspace_id) ?? [])].sort((a, b) => b[1] - a[1]).map(([c]) => c),
    };
  });
  const flagged = questions.length;
  const waiting = questions.filter((q) => q.wait).length;
  const ready = flagged - waiting;

  return (
    <AppShell userEmail={user.email ?? null}>
      <header className="px-4 pt-6 pb-4 md:px-10 md:pt-10 md:pb-6 border-b">
        <h1 className="display text-4xl md:text-5xl leading-[1.05]">Review queue</h1>
      </header>
      <main className="flex-1 px-4 py-4 md:px-10 md:py-8 max-w-7xl w-full mx-auto">
        <p className="text-sm text-ink-subtle mb-6 max-w-3xl">
          {flagged > 0 &&
            `${ready} ${ready === 1 ? "question" : "questions"} to answer about flagged rows${waiting > 0 ? `, then ${waiting} that ${waiting === 1 ? "needs" : "need"} a statement uploaded first` : ""}. `}
          The tracker wasn&apos;t sure about these. Answer one at a time, biggest first. You can undo an answer until you
          leave the page.{" "}
          <Link href="/unsorted" className="underline hover:text-ink">
            See all rows with no category
          </Link>
        </p>
        <ReviewQueue items={items} currency={currency} />
      </main>
    </AppShell>
  );
}
