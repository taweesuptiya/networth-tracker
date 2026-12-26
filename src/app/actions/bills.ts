"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { settle, type DebtChange } from "@/lib/bills";

export type Settled = { before: DebtChange[]; after: DebtChange[] };

const FIELDS = "id, balance, balance_as_of, next_due_date, next_due_amount";
const CHANGED = "This bill was changed in the meantime. Refresh the page to see it.";

function refreshPages() {
  for (const path of ["/bills", "/debt", "/"]) revalidatePath(path);
}

type Client = Awaited<ReturnType<typeof createClient>>;

// Writes one card's balance only if it still holds the values we expect.
async function swap(supabase: Client, from: DebtChange, to: DebtChange): Promise<string | null> {
  const { data, error } = await supabase
    .from("debts")
    .update({
      balance: to.balance,
      balance_as_of: to.balance_as_of,
      next_due_date: to.next_due_date,
      next_due_amount: to.next_due_amount,
      updated_at: new Date().toISOString(),
    })
    .eq("id", from.id)
    .eq("debt_type", "credit_card")
    .eq("balance", from.balance)
    .eq("balance_as_of", from.balance_as_of)
    .select("id");
  return error?.message ?? (data?.length ? null : CHANGED);
}

async function swapAll(supabase: Client, from: DebtChange[], to: DebtChange[]): Promise<string | null> {
  for (let i = 0; i < from.length; i++) {
    const problem = await swap(supabase, from[i], to[i]);
    if (!problem) continue;
    // Cards paid together change together: put back the ones already done.
    for (let j = 0; j < i; j++) await swap(supabase, to[j], from[j]);
    return problem;
  }
  return null;
}

// Records that card bills were paid. This only updates the tracker's saved
// balances; it moves no money.
export async function markBillPaid(
  ids: string[],
  stillOwed: number,
  paidOn: string
): Promise<{ settled: Settled | null; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { settled: null, error: "Sign in again to save." };

  const { data, error } = await supabase.from("debts").select(FIELDS).in("id", ids).eq("debt_type", "credit_card");
  if (error) return { settled: null, error: error.message };
  const before = ((data ?? []) as DebtChange[]).map((d) => ({ ...d, balance: Number(d.balance) }));
  if (before.length !== ids.length || before.some((d) => !d.balance_as_of)) return { settled: null, error: CHANGED };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const changes = settle(before, stillOwed, paidOn, today);
  if (!changes) return { settled: null, error: "That doesn't fit this bill's saved balance, which may have changed. Refresh the page to see it." };

  const problem = await swapAll(supabase, before, changes);
  if (problem) return { settled: null, error: problem };
  refreshPages();
  return { settled: { before, after: changes }, error: null };
}

export async function undoBillPaid(s: Settled): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in again to save." };
  if (s.before.length !== s.after.length || s.before.some((b, i) => b.id !== s.after[i].id)) return { error: CHANGED };
  const problem = await swapAll(supabase, s.after, s.before);
  if (!problem) refreshPages();
  return { error: problem };
}
