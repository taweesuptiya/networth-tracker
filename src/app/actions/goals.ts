"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type GoalInput = {
  name: string;
  description?: string | null;
  target_amount: number;
  target_date?: string | null;
  asset_id?: string | null;
};

export async function createGoal(workspaceId: string, input: GoalInput) {
  const supabase = await createClient();
  const { error } = await supabase.from("goals").insert({
    workspace_id: workspaceId,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    target_amount: input.target_amount,
    target_date: input.target_date || null,
    asset_id: input.asset_id || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/");
  revalidatePath("/goals");
  return { error: null };
}

export async function updateGoal(id: string, input: Partial<GoalInput>) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("goals")
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/");
  revalidatePath("/goals");
  return { error: null };
}

export async function deleteGoal(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("goals").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/");
  revalidatePath("/goals");
  return { error: null };
}
