"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type NewGoal = { name: string; amount: number; month: string; assetId: string; note: string };
export type SavedGoal = { id: string; name: string; amount: number };

// Saves a goal that is paid for from one cash account. It goes in that
// account's workspace, which the database checks belongs to the user.
export async function saveGoal(goal: NewGoal): Promise<{ saved: SavedGoal | null; error: string | null }> {
  const fail = (error: string) => ({ saved: null, error });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Sign in again to save.");
  const name = goal.name.trim();
  const amount = Math.round(Number(goal.amount));
  if (!name || name.length > 80) return fail("Give the goal a name of up to 80 characters.");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e10) return fail("Enter an amount above zero.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(goal.month)) return fail("Choose the month you need the money.");
  if (goal.month <= new Date().toISOString().slice(0, 7)) return fail("Choose a month after this one.");

  const { data: account } = await supabase
    .from("assets")
    .select("id, workspace_id, type")
    .eq("id", goal.assetId)
    .maybeSingle();
  if (!account || account.type !== "Cash") return fail("Choose the account you'll save in.");
  const { data: same, error: readError } = await supabase
    .from("goals")
    .select("id")
    .eq("workspace_id", account.workspace_id)
    .eq("name", name);
  if (readError) return fail(readError.message);
  if (same && same.length > 0) return fail("You already have a goal with this name. Change the name to save another.");

  const { data, error } = await supabase
    .from("goals")
    .insert({
      workspace_id: account.workspace_id,
      name,
      description: goal.note.trim().slice(0, 200) || null,
      target_amount: amount,
      target_date: `${goal.month}-01`,
      asset_id: account.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail(error?.message ?? "Couldn't save the goal.");
  revalidatePath("/");
  revalidatePath("/goals");
  return { saved: { id: data.id as string, name, amount }, error: null };
}

// Takes back a goal just saved, unless it has been edited since.
export async function undoSaveGoal(goal: SavedGoal): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in again to undo." };
  const { data, error } = await supabase
    .from("goals")
    .delete()
    .eq("id", goal.id)
    .eq("name", goal.name)
    .eq("target_amount", goal.amount)
    .select("id");
  if (error || !data?.length) return { error: error?.message ?? "This goal was changed since, so it was left as it is." };
  revalidatePath("/");
  revalidatePath("/goals");
  return { error: null };
}
