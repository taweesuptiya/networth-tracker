"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { filingError, SORT_TYPES } from "@/lib/unsorted";

export type Filing = { id: string; txType: string; category: string };
// What a row was before, so the change can be undone.
export type Before = { tx_type: string; needs_review: boolean; review_reason: string | null };
export type Filed = Filing & { before: Before };

const SORTED_ALREADY = "This row was already sorted or changed. Refresh the page to see it.";
const MAX_AT_ONCE = 100;

function refreshPages() {
  for (const path of ["/unsorted", "/transactions", "/projection", "/"]) revalidatePath(path);
}

// Files rows that still have no category. A row sorted elsewhere in the
// meantime is left alone. The database only lets owners change their rows.
export async function sortTransactions(filings: Filing[]): Promise<{ filed: Filed[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { filed: [], error: "Sign in again to save." };
  if (filings.length > MAX_AT_ONCE) return { filed: [], error: `Sort at most ${MAX_AT_ONCE} rows at once.` };

  const filed: Filed[] = [];
  let error: string | null = null;
  for (const f of filings) {
    const { data: row, error: readError } = await supabase
      .from("transactions")
      .select("direction, tx_type, category, needs_review, review_reason, linked_tx_id")
      .eq("id", f.id)
      .maybeSingle();
    if (readError || !row || row.category?.trim() || row.linked_tx_id) {
      error = readError?.message ?? SORTED_ALREADY;
      continue;
    }
    const problem = filingError(row.direction, f.txType, f.category);
    if (problem) {
      error = problem;
      continue;
    }
    const category = f.category.trim();
    const { data: saved, error: saveError } = await supabase
      .from("transactions")
      .update({ tx_type: f.txType, category, needs_review: false, review_reason: null })
      .eq("id", f.id)
      .eq("tx_type", row.tx_type)
      .is("category", null)
      .select("id");
    if (saveError || !saved?.length) {
      error = saveError?.message ?? SORTED_ALREADY;
      continue;
    }
    filed.push({
      ...f,
      category,
      before: { tx_type: row.tx_type, needs_review: !!row.needs_review, review_reason: row.review_reason ?? null },
    });
  }
  if (filed.length > 0) refreshPages();
  return { filed, error };
}

// Puts a row back as it was, unless it has been changed again since.
export async function undoSort(f: Filed): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in again to save." };
  const known = ["auto", ...Object.values(SORT_TYPES).flatMap((list) => list.map((t) => t.value))];
  if (!known.includes(f.before.tx_type)) return { error: "This change can't be undone here." };
  const { data, error } = await supabase
    .from("transactions")
    .update({
      tx_type: f.before.tx_type,
      category: null,
      needs_review: f.before.needs_review,
      review_reason: f.before.review_reason,
    })
    .eq("id", f.id)
    .eq("tx_type", f.txType)
    .eq("category", f.category)
    .select("id");
  if (error || !data?.length) return { error: error?.message ?? "This row was changed again, so it was left as it is." };
  refreshPages();
  return { error: null };
}
