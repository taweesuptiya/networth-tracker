"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { filingError } from "@/lib/unsorted";

type Kind = { tx_type: string; category: string | null };
// `was` is what the page showed; a row that no longer matches is left alone.
export type ReviewAnswer = { id: string; was: Kind; now: Kind };
export type Reviewed = ReviewAnswer & { reason: string | null };

const CHANGED = "This row was changed since the page loaded. Refresh to see it.";
const MAX_AT_ONCE = 100;

function refreshPages() {
  for (const path of ["/review-queue", "/transactions", "/unsorted", "/household", "/projection", "/health", "/"])
    revalidatePath(path);
}

// Saves an answer and clears the flag. When `now` equals `was`, only the flag goes.
export async function answerReview(answers: ReviewAnswer[]): Promise<{ saved: Reviewed[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { saved: [], error: "Sign in again to save." };
  if (answers.length > MAX_AT_ONCE) return { saved: [], error: `Answer at most ${MAX_AT_ONCE} rows at once.` };

  const saved: Reviewed[] = [];
  let error: string | null = null;
  for (const a of answers) {
    const { data: row, error: readError } = await supabase
      .from("transactions")
      .select("direction, tx_type, category, needs_review, review_reason, linked_tx_id")
      .eq("id", a.id)
      .maybeSingle();
    if (readError || !row || !row.needs_review || row.tx_type !== a.was.tx_type || row.category !== a.was.category) {
      error = readError?.message ?? CHANGED;
      continue;
    }
    const keep = a.now.tx_type === a.was.tx_type && a.now.category === a.was.category;
    const category = keep ? row.category : (a.now.category ?? "").trim();
    if (!keep) {
      const problem = row.linked_tx_id
        ? "This is one side of a move between workspaces, so its kind can't change here."
        : filingError(row.direction, a.now.tx_type, category ?? "");
      if (problem) {
        error = problem;
        continue;
      }
    }
    let update = supabase
      .from("transactions")
      .update({ tx_type: a.now.tx_type, category, needs_review: false, review_reason: null })
      .eq("id", a.id)
      .eq("needs_review", true)
      .eq("tx_type", row.tx_type);
    update = row.category === null ? update.is("category", null) : update.eq("category", row.category);
    const { data: done, error: saveError } = await update.select("id");
    if (saveError || !done?.length) {
      error = saveError?.message ?? CHANGED;
      continue;
    }
    saved.push({ id: a.id, was: a.was, now: { tx_type: a.now.tx_type, category }, reason: row.review_reason ?? null });
  }
  if (saved.length > 0) refreshPages();
  return { saved, error };
}

// Puts rows back as they were, flag included, unless they changed again since.
export async function undoReview(rows: Reviewed[]): Promise<{ undone: string[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { undone: [], error: "Sign in again to save." };
  const undone: string[] = [];
  let error: string | null = null;
  for (const r of rows.slice(0, MAX_AT_ONCE)) {
    let update = supabase
      .from("transactions")
      .update({ tx_type: r.was.tx_type, category: r.was.category, needs_review: true, review_reason: r.reason })
      .eq("id", r.id)
      .eq("needs_review", false)
      .eq("tx_type", r.now.tx_type);
    update = r.now.category === null ? update.is("category", null) : update.eq("category", r.now.category);
    const { data, error: saveError } = await update.select("id");
    if (saveError || !data?.length) error = saveError?.message ?? "A row was changed again, so it was left as it is.";
    else undone.push(r.id);
  }
  if (undone.length > 0) refreshPages();
  return { undone, error };
}
