"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { filingError } from "@/lib/unsorted";

export type NewRule = {
  key: string;
  workspaceId: string;
  pattern: string;
  direction: "credit" | "debit";
  txType: string;
  category: string;
  priority: number;
};
export type AddedRule = { id: string; key: string };

const MAX_AT_ONCE = 50;
const refreshPages = () => ["/rule-ideas", "/accounts", "/statements"].forEach((p) => revalidatePath(p));

// Adds import rules. They file rows from statements uploaded later; rows
// already saved stay as they are.
export async function addRules(list: NewRule[]): Promise<{ added: AddedRule[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { added: [], error: "Sign in again to save." };
  if (list.length > MAX_AT_ONCE) return { added: [], error: `Add at most ${MAX_AT_ONCE} rules at once.` };

  const added: AddedRule[] = [];
  let error: string | null = null;
  for (const r of list) {
    const pattern = r.pattern.trim();
    const problem = pattern.length < 4 ? "This text is too short for a rule." : filingError(r.direction, r.txType, r.category);
    if (problem) {
      error = problem;
      continue;
    }
    const { data: twin, error: readError } = await supabase
      .from("tx_rules")
      .select("id")
      .eq("workspace_id", r.workspaceId)
      .eq("pattern", pattern)
      .eq("applies_to_direction", r.direction)
      .eq("priority", r.priority)
      .limit(1);
    if (readError || twin?.length) {
      error = readError?.message ?? "This rule was already added. Refresh to see it.";
      continue;
    }
    const { data, error: saveError } = await supabase
      .from("tx_rules")
      .insert({
        workspace_id: r.workspaceId,
        priority: r.priority,
        pattern,
        match_type: "contains",
        applies_to_account_type: "all",
        applies_to_direction: r.direction,
        set_tx_type: r.txType,
        set_category: r.category.trim(),
        enabled: true,
      })
      .select("id")
      .single();
    if (saveError || !data) error = saveError?.message ?? "Couldn't save the rule.";
    else added.push({ id: data.id as string, key: r.key });
  }
  if (added.length > 0) refreshPages();
  return { added, error };
}

export async function removeRules(ids: string[]): Promise<{ removed: string[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { removed: [], error: "Sign in again to save." };
  const removed: string[] = [];
  let error: string | null = null;
  for (const id of ids.slice(0, MAX_AT_ONCE)) {
    const { data, error: saveError } = await supabase.from("tx_rules").delete().eq("id", id).select("id");
    if (saveError || !data?.length) error = saveError?.message ?? "This rule was already removed.";
    else removed.push(id);
  }
  if (removed.length > 0) refreshPages();
  return { removed, error };
}
