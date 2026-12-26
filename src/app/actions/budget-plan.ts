"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { changeLine, type PlanMonth } from "@/lib/budget-plan";

export type PlanChange = { before: PlanMonth[]; after: PlanMonth[] };
const CHANGED = "This budget was changed in the meantime. Refresh the page to see it.";
const AT_ONCE = 12;

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? supabase : null;
}
type Client = NonNullable<Awaited<ReturnType<typeof signedIn>>>;

// Writes a month only while it still holds the totals we expect.
async function swap(supabase: Client, from: PlanMonth, to: PlanMonth): Promise<string | null> {
  const { data, error } = await supabase
    .from("monthly_budgets")
    .update({
      expense_budget: to.expense_budget,
      net_save_budget: to.net_save_budget,
      total_networth_budget: to.total_networth_budget,
      expense_lines: to.expense_lines,
    })
    .eq("id", from.id)
    .eq("expense_budget", from.expense_budget)
    .eq("net_save_budget", from.net_save_budget)
    .select("id");
  return error?.message ?? (data?.length ? null : CHANGED);
}

// All months change together: on a failure the ones already done go back.
async function swapAll(supabase: Client, from: PlanMonth[], to: PlanMonth[]): Promise<string | null> {
  const done: number[] = [];
  for (let i = 0; i < from.length; i += AT_ONCE) {
    const at = from.slice(i, i + AT_ONCE).map((_, n) => i + n);
    const results = await Promise.all(at.map((n) => swap(supabase, from[n], to[n])));
    results.forEach((r, n) => r === null && done.push(at[n]));
    const problem = results.find((r) => r !== null);
    if (problem) {
      await Promise.all(done.map((n) => swap(supabase, to[n], from[n])));
      return problem;
    }
  }
  ["/budget-plan", "/budget", "/projection", "/review", "/"].forEach((p) => revalidatePath(p));
  return null;
}

// Sets one line in every saved month still to come. `shown` is the amount the
// page showed for it, or null when there was no line.
export async function setBudgetLine(input: {
  workspaceId: string;
  label: string;
  shown: number | null;
  amount: number;
  name: string;
}): Promise<{ change: PlanChange | null; error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { change: null, error: "Sign in again to save." };
  const { workspaceId, label, shown, amount } = input;
  const name = input.name.trim();
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) return { change: null, error: "Enter an amount of zero or more." };
  if (!name || name.length > 60) return { change: null, error: "Use a shorter name." };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const { data, error } = await supabase
    .from("monthly_budgets")
    .select("id, month, expense_budget, net_save_budget, total_networth_budget, expense_lines")
    .eq("workspace_id", workspaceId)
    .gt("month", today)
    .order("month");
  if (error) return { change: null, error: error.message };
  const before = ((data ?? []) as PlanMonth[]).map((m) => ({
    ...m,
    expense_budget: Number(m.expense_budget),
    net_save_budget: Number(m.net_save_budget),
    total_networth_budget: Number(m.total_networth_budget),
  }));
  if (before.length === 0) return { change: null, error: "No budget is saved for the months ahead." };
  const same = (m: PlanMonth) => {
    const line = m.expense_lines.find((l) => l.label.trim().toLowerCase() === label.trim().toLowerCase());
    return shown == null ? !line : !!line && Number(line.amount) === shown;
  };
  if (!before.every(same)) return { change: null, error: CHANGED };
  const after = changeLine(before, label, amount, name);
  const problem = await swapAll(supabase, before, after);
  return problem ? { change: null, error: problem } : { change: { before, after }, error: null };
}

export async function undoBudgetLine(c: PlanChange): Promise<{ error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { error: "Sign in again to save." };
  if (c.before.length !== c.after.length || c.before.some((b, i) => b.id !== c.after[i].id)) return { error: CHANGED };
  return { error: await swapAll(supabase, c.after, c.before) };
}
