"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { rawValue } from "@/lib/money";
import { LOAN_CATEGORY, dueAfter, leftAfter, planRepayment, withValue, type Due, type OwedAsset } from "@/lib/owed";

type Filed = { tx_type: string; category: string | null; needs_review: boolean };
type DebtState = { balance: number; is_active: boolean } & Due;
type Worth = { manual_value: number | null; price_per_unit: number | null; updated_at: string | null };
// What was changed, so Undo can put it back.
export type OwedChange = {
  tx?: { id: string; before: Filed; after: Filed };
  newDebt?: { id: string; balance: number };
  debt?: { id: string; before: DebtState; after: DebtState };
  asset?: { id: string; before: Worth; after: Worth };
};
type Result = { change: OwedChange | null; error: string | null };
type Client = Awaited<ReturnType<typeof createClient>>;

const CHANGED = "This was changed in the meantime. Refresh the page to see it.";
const SIGN_IN = "Sign in again to save.";
const fail = (error: string): Result => ({ change: null, error });
const refreshPages = () => ["/owed", "/questions", "/debt", "/bills", "/cash-ahead", "/reach", "/ahead", "/records", "/transactions", "/"].forEach((p) => revalidatePath(p));

async function signedIn(): Promise<Client | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? supabase : null;
}

// Each write only goes through while the row still holds what we expect.
async function swapTx(supabase: Client, id: string, from: Filed, to: Filed): Promise<string | null> {
  const q = supabase.from("transactions").update(to).eq("id", id).eq("tx_type", from.tx_type);
  const { data, error } = await (from.category == null ? q.is("category", null) : q.eq("category", from.category)).select("id");
  return error?.message ?? (data?.length ? null : CHANGED);
}
async function swapAsset(supabase: Client, id: string, from: Worth, to: Worth): Promise<string | null> {
  let q = supabase.from("assets").update(to).eq("id", id);
  q = from.manual_value == null ? q.is("manual_value", null) : q.eq("manual_value", from.manual_value);
  q = from.price_per_unit == null ? q.is("price_per_unit", null) : q.eq("price_per_unit", from.price_per_unit);
  const { data, error } = await q.select("id");
  return error?.message ?? (data?.length ? null : CHANGED);
}
async function readDebt(supabase: Client, id: string): Promise<DebtState | null> {
  const { data } = await supabase
    .from("debts")
    .select("balance, is_active, next_due_date, next_due_amount")
    .eq("id", id)
    .in("debt_type", ["personal_loan", "other"])
    .maybeSingle();
  return data
    ? {
        balance: Number(data.balance),
        is_active: data.is_active as boolean,
        next_due_date: data.next_due_date as string | null,
        next_due_amount: data.next_due_amount == null ? null : Number(data.next_due_amount),
      }
    : null;
}
async function swapDebt(supabase: Client, id: string, from: DebtState, to: DebtState): Promise<string | null> {
  let q = supabase
    .from("debts")
    .update({
      balance: to.balance,
      is_active: to.is_active,
      next_due_date: to.next_due_date,
      next_due_amount: to.next_due_amount,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .in("debt_type", ["personal_loan", "other"])
    .eq("balance", from.balance);
  q = from.next_due_date == null ? q.is("next_due_date", null) : q.eq("next_due_date", from.next_due_date);
  q = from.next_due_amount == null ? q.is("next_due_amount", null) : q.eq("next_due_amount", from.next_due_amount);
  const { data, error } = await q.select("id");
  return error?.message ?? (data?.length ? null : CHANGED);
}

async function readTx(supabase: Client, id: string) {
  const { data } = await supabase
    .from("transactions")
    .select("id, workspace_id, occurred_at, amount, direction, tx_type, category, needs_review, linked_tx_id, target_workspace_id")
    .eq("id", id)
    .maybeSingle();
  return data && data.direction === "credit" && data.tx_type !== "transfer" && !data.linked_tx_id && !data.target_workspace_id
    ? data
    : null;
}
// Answering here also answers the review question about the same row.
const filedAs = (tx: Filed): Filed => ({ tx_type: tx.tx_type, category: tx.category, needs_review: !!tx.needs_review });

async function assetAfter(supabase: Client, id: string, paid: number) {
  const { data } = await supabase
    .from("assets")
    .select("id, workspace_id, name, type, units, price_per_unit, manual_value, currency, updated_at")
    .eq("id", id)
    .eq("type", "Other")
    .maybeSingle();
  if (!data) return { problem: CHANGED };
  const asset = data as OwedAsset;
  const next = leftAfter(rawValue(asset), paid);
  if ("problem" in next) return next;
  const before = {
    manual_value: asset.manual_value,
    price_per_unit: asset.price_per_unit,
    updated_at: data.updated_at as string | null,
  };
  return { before, after: { ...withValue(asset, next.left), updated_at: new Date().toISOString() } };
}

// "I borrowed it": saves the debt and takes the money out of income.
export async function saveBorrowed(txId: string, lender: string): Promise<Result> {
  const supabase = await signedIn();
  if (!supabase) return fail(SIGN_IN);
  const name = lender.trim();
  if (!name || name.length > 80) return fail("Enter who you borrowed from.");
  const tx = await readTx(supabase, txId);
  if (!tx) return fail(CHANGED);
  const before = filedAs(tx);
  const after = { tx_type: "transfer", category: LOAN_CATEGORY, needs_review: false };
  const problem = await swapTx(supabase, txId, before, after);
  if (problem) return fail(problem);
  const balance = Number(tx.amount);
  const { data, error } = await supabase
    .from("debts")
    .insert({
      workspace_id: tx.workspace_id,
      name: `Loan from ${name}`,
      debt_type: "personal_loan",
      lender: name,
      balance,
      balance_as_of: String(tx.occurred_at).slice(0, 10),
    })
    .select("id")
    .single();
  if (error || !data) {
    await swapTx(supabase, txId, after, before);
    return fail(error?.message ?? "Couldn't save the loan.");
  }
  refreshPages();
  return { change: { tx: { id: txId, before, after }, newDebt: { id: data.id as string, balance } }, error: null };
}

// "They paid me back": lowers what they owe and takes the money out of income.
export async function savePaidBack(txId: string, assetId: string): Promise<Result> {
  const supabase = await signedIn();
  if (!supabase) return fail(SIGN_IN);
  const tx = await readTx(supabase, txId);
  if (!tx) return fail(CHANGED);
  const worth = await assetAfter(supabase, assetId, Number(tx.amount));
  if ("problem" in worth) return fail(worth.problem!);
  const before = filedAs(tx);
  const after = { tx_type: "transfer", category: LOAN_CATEGORY, needs_review: false };
  const problem = await swapTx(supabase, txId, before, after);
  if (problem) return fail(problem);
  const assetProblem = await swapAsset(supabase, assetId, worth.before, worth.after);
  if (assetProblem) {
    await swapTx(supabase, txId, after, before);
    return fail(assetProblem);
  }
  refreshPages();
  return { change: { tx: { id: txId, before, after }, asset: { id: assetId, ...worth } }, error: null };
}

// "It was a gift": counts as income, under its own category.
export async function saveGift(txId: string): Promise<Result> {
  const supabase = await signedIn();
  if (!supabase) return fail(SIGN_IN);
  const tx = await readTx(supabase, txId);
  if (!tx) return fail(CHANGED);
  const before = filedAs(tx);
  const after = { tx_type: "income", category: "Gift", needs_review: false };
  const problem = await swapTx(supabase, txId, before, after);
  if (problem) return fail(problem);
  refreshPages();
  return { change: { tx: { id: txId, before, after } }, error: null };
}

// A repayment, on a loan you owe or one owed to you. No money moves from here.
export async function saveRepayment(kind: "debt" | "asset", id: string, paid: number): Promise<Result> {
  const supabase = await signedIn();
  if (!supabase) return fail(SIGN_IN);
  if (kind === "asset") {
    const worth = await assetAfter(supabase, id, paid);
    if ("problem" in worth) return fail(worth.problem!);
    const problem = await swapAsset(supabase, id, worth.before, worth.after);
    if (problem) return fail(problem);
    refreshPages();
    return { change: { asset: { id, ...worth } }, error: null };
  }
  const before = await readDebt(supabase, id);
  if (!before) return fail(CHANGED);
  const next = leftAfter(before.balance, paid);
  if ("problem" in next) return fail(next.problem);
  const after = { balance: next.left, is_active: next.left > 0, ...dueAfter(before, paid) };
  const problem = await swapDebt(supabase, id, before, after);
  if (problem) return fail(problem);
  refreshPages();
  return { change: { debt: { id, before, after } }, error: null };
}

// When you plan to pay a person back, so the cash forecast can count it. No date
// takes the plan away again.
export async function saveRepayDate(id: string, date: string | null, amount: number): Promise<Result> {
  const supabase = await signedIn();
  if (!supabase) return fail(SIGN_IN);
  const before = await readDebt(supabase, id);
  if (!before) return fail(CHANGED);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const plan = date == null ? { due: { next_due_date: null, next_due_amount: null } } : planRepayment(before.balance, date, amount, today);
  if ("problem" in plan) return fail(plan.problem);
  const after = { ...before, ...plan.due };
  const problem = await swapDebt(supabase, id, before, after);
  if (problem) return fail(problem);
  refreshPages();
  return { change: { debt: { id, before, after } }, error: null };
}

export async function undoOwed(c: OwedChange): Promise<{ error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { error: SIGN_IN };
  if (c.newDebt) {
    // Only remove the loan while nothing has been paid on it since.
    const { data, error } = await supabase
      .from("debts")
      .delete()
      .eq("id", c.newDebt.id)
      .eq("debt_type", "personal_loan")
      .eq("balance", c.newDebt.balance)
      .select("id");
    if (error || !data?.length) return { error: error?.message ?? CHANGED };
  }
  if (c.debt) {
    const problem = await swapDebt(supabase, c.debt.id, c.debt.after, c.debt.before);
    if (problem) return { error: problem };
  }
  if (c.asset) {
    const problem = await swapAsset(supabase, c.asset.id, c.asset.after, c.asset.before);
    if (problem) return { error: problem };
  }
  const problem = c.tx ? await swapTx(supabase, c.tx.id, c.tx.after, c.tx.before) : null;
  refreshPages();
  return { error: problem };
}
