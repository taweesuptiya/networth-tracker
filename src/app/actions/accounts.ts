"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { defaultRules, type TxKind } from "@/lib/tx-rules";

export async function createAccount(input: {
  workspace_id: string;
  name: string;
  type: "savings" | "credit_card" | "cash";
  last4?: string;
  notes?: string;
}) {
  const supabase = await createClient();
  const { error } = await supabase.from("accounts").insert(input);
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  revalidatePath("/statements");
  return { error: null };
}

export async function updateAccount(
  id: string,
  patch: { name?: string; type?: "savings" | "credit_card" | "cash"; last4?: string | null; notes?: string | null }
) {
  const supabase = await createClient();
  const { error } = await supabase.from("accounts").update(patch).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  revalidatePath("/statements");
  return { error: null };
}

export async function deleteAccount(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("accounts").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { error: null };
}

export async function createRule(input: {
  workspace_id: string;
  priority: number;
  pattern: string;
  match_type: "contains" | "regex";
  applies_to_account_type: "all" | "savings" | "credit_card" | "cash";
  applies_to_direction: "all" | "credit" | "debit";
  set_tx_type: TxKind;
  set_category: string | null;
  min_amount?: number | null;
  max_amount?: number | null;
  target_workspace_id?: string | null;
  split_principal?: boolean;
  flag_review?: boolean;
  note?: string | null;
}) {
  const supabase = await createClient();
  const { error } = await supabase.from("tx_rules").insert({ ...input, enabled: true });
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { error: null };
}

export async function deleteRule(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("tx_rules").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { error: null };
}

export async function saveAiInstructions(workspaceId: string, instructions: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("workspaces")
    .update({ ai_categorization_instructions: instructions })
    .eq("id", workspaceId);
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { error: null };
}

export async function seedDefaultRules(workspaceId: string) {
  const supabase = await createClient();
  const rows = defaultRules.map((r) => ({ ...r, workspace_id: workspaceId, enabled: true }));
  const { error } = await supabase.from("tx_rules").insert(rows);
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { error: null };
}

export async function saveCategoryAlias(workspaceId: string, alias: string, category: string) {
  const supabase = await createClient();
  const a = alias.trim();
  const c = category.trim();
  if (!a || !c) return { error: "Both names are needed" };
  // One alias per spelling (any capitals): replace an older mapping.
  const { data: old, error: oldError } = await supabase
    .from("category_aliases")
    .select("id, alias")
    .eq("workspace_id", workspaceId);
  if (oldError) return { error: oldError.message };
  const same = (old ?? []).filter((r) => String(r.alias).trim().toLowerCase() === a.toLowerCase());
  // Change the old mapping in place, so a failed save leaves it as it was.
  const [first, ...extra] = same;
  if (extra.length > 0) {
    const { error } = await supabase.from("category_aliases").delete().in("id", extra.map((r) => r.id));
    if (error) return { error: error.message };
  }
  const { error } = first
    ? await supabase.from("category_aliases").update({ alias: a, category: c }).eq("id", first.id)
    : await supabase.from("category_aliases").insert({ workspace_id: workspaceId, alias: a, category: c });
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { error: null };
}

export async function deleteCategoryAlias(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("category_aliases").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { error: null };
}
