"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { ProjectionConfig } from "@/lib/projection";
import type { BudgetTotals } from "@/lib/plan-restart";
import { loadRestart } from "@/lib/plan-restart-load";

export type Restarted = {
  workspaceId: string;
  config: ProjectionConfig; // the plan before
  savedAt: string; // when the new one was saved
  budgets: { before: BudgetTotals; after: BudgetTotals }[];
};
const CHANGED = "Your plan was changed in the meantime. Refresh the page to see it.";
const AT_ONCE = 12;
type Client = Awaited<ReturnType<typeof createClient>>;

async function signedIn(): Promise<Client | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? supabase : null;
}

async function swapPlan(supabase: Client, workspaceId: string, seen: string, config: ProjectionConfig, now: string) {
  const { data, error } = await supabase
    .from("projections")
    .update({ config, updated_at: now })
    .eq("workspace_id", workspaceId)
    .eq("updated_at", seen)
    .select("workspace_id");
  return error?.message ?? (data?.length ? null : CHANGED);
}

// Writes a month's totals only while it still holds the ones we expect.
async function swapBudget(supabase: Client, from: BudgetTotals, to: BudgetTotals) {
  const { data, error } = await supabase
    .from("monthly_budgets")
    .update({
      income_budget: to.income_budget,
      net_save_budget: to.net_save_budget,
      total_networth_budget: to.total_networth_budget,
    })
    .eq("id", from.id)
    .eq("income_budget", from.income_budget)
    .eq("expense_budget", from.expense_budget)
    .eq("net_save_budget", from.net_save_budget)
    .select("id");
  return error?.message ?? (data?.length ? null : CHANGED);
}

// Every month or none: on a failure the ones already done go back.
async function swapBudgets(supabase: Client, pairs: { from: BudgetTotals; to: BudgetTotals }[]) {
  const done: typeof pairs = [];
  for (let i = 0; i < pairs.length; i += AT_ONCE) {
    const some = pairs.slice(i, i + AT_ONCE);
    const results = await Promise.all(some.map((p) => swapBudget(supabase, p.from, p.to)));
    results.forEach((r, n) => r === null && done.push(some[n]));
    const problem = results.find((r) => r !== null);
    if (problem) {
      await Promise.all(done.map((p) => swapBudget(supabase, p.to, p.from)));
      return problem;
    }
  }
  return null;
}

function refresh() {
  ["/plan-restart", "/projection", "/budget", "/review", "/"].forEach((p) => revalidatePath(p));
}

export async function restartProjection(input: {
  pay: number;
  invest: number;
  seen: string; // updated_at of the plan the page showed
}): Promise<{ done: Restarted | null; error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { done: null, error: "Sign in again to save." };
  const { pay, invest, seen } = input;
  if (![pay, invest].every((n) => Number.isFinite(n) && n >= 0 && n <= 1e9) || pay === 0)
    return { done: null, error: "Enter your pay, and zero or more to invest." };
  const plan = await loadRestart(supabase, { pay, invest });
  if (!plan || plan.updatedAt !== seen) return { done: null, error: CHANGED };

  const savedAt = new Date().toISOString();
  const problem = await swapPlan(supabase, plan.workspaceId, seen, plan.next, savedAt);
  if (problem) return { done: null, error: problem };
  const budgetProblem = await swapBudgets(supabase, plan.budgets.map((b) => ({ from: b.before, to: b.after })));
  if (budgetProblem) {
    await swapPlan(supabase, plan.workspaceId, savedAt, plan.old, new Date().toISOString());
    return { done: null, error: budgetProblem };
  }
  refresh();
  return { done: { workspaceId: plan.workspaceId, config: plan.old, savedAt, budgets: plan.budgets }, error: null };
}

export async function undoRestart(d: Restarted): Promise<{ error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { error: "Sign in again to save." };
  if (!d.config?.starting) return { error: CHANGED };
  const { data, error } = await supabase
    .from("projections")
    .select("workspace_id")
    .eq("workspace_id", d.workspaceId)
    .eq("updated_at", d.savedAt);
  if (error) return { error: error.message };
  if (!data?.length) return { error: CHANGED };
  const problem = await swapBudgets(supabase, d.budgets.map((b) => ({ from: b.after, to: b.before })));
  if (problem) return { error: problem };
  const planProblem = await swapPlan(supabase, d.workspaceId, d.savedAt, d.config, new Date().toISOString());
  if (planProblem) await swapBudgets(supabase, d.budgets.map((b) => ({ from: b.before, to: b.after })));
  refresh();
  return { error: planProblem };
}
