"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { filingError } from "@/lib/unsorted";

type Kind = { tx_type: string; category: string | null };
// `was` is what the page showed; a row that no longer matches is left alone.
export type Refiling = { id: string; was: Kind; now: Kind };

const CHANGED = "Some rows were changed since the page loaded, so they were left alone. Refresh to see them.";
const LINKED = "One side of a move between workspaces can't change kind here.";
const MAX_AT_ONCE = 200;
const AT_A_TIME = 10;

async function save(list: Refiling[], undo: boolean): Promise<{ saved: Refiling[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { saved: [], error: "Sign in again to save." };
  if (list.length > MAX_AT_ONCE) return { saved: [], error: `Change at most ${MAX_AT_ONCE} rows at once.` };

  let error: string | null = null;
  const one = async (r: Refiling): Promise<Refiling | null> => {
    const { data: row, error: readError } = await supabase
      .from("transactions")
      .select("direction, tx_type, category, linked_tx_id")
      .eq("id", r.id)
      .maybeSingle();
    if (readError || !row || row.tx_type !== r.was.tx_type || row.category !== r.was.category) {
      error = readError?.message ?? CHANGED;
      return null;
    }
    // Undo may bring back a row that had no category, so only its own check applies.
    const problem = row.linked_tx_id ? LINKED : undo ? null : filingError(row.direction, r.now.tx_type, r.now.category ?? "");
    if (problem) {
      error = problem;
      return null;
    }
    const now = undo ? r.now : { tx_type: r.now.tx_type, category: (r.now.category ?? "").trim() };
    let update = supabase
      .from("transactions")
      .update({ tx_type: now.tx_type, category: now.category })
      .eq("id", r.id)
      .eq("tx_type", row.tx_type)
      .is("linked_tx_id", null);
    update = row.category === null ? update.is("category", null) : update.eq("category", row.category);
    const { data: done, error: saveError } = await update.select("id");
    if (saveError || !done?.length) {
      error = saveError?.message ?? CHANGED;
      return null;
    }
    return { ...r, now };
  };

  const saved: Refiling[] = [];
  for (let i = 0; i < list.length; i += AT_A_TIME) {
    const done = await Promise.all(list.slice(i, i + AT_A_TIME).map(one));
    saved.push(...done.filter((r): r is Refiling => r !== null));
  }
  if (saved.length > 0)
    for (const path of ["/income", "/work-costs", "/subscriptions", "/transactions", "/unsorted", "/projection", "/"]) revalidatePath(path);
  return { saved, error };
}

// Changes how rows are filed. The database only lets owners change their rows.
export async function refileRows(list: Refiling[]) {
  return save(list, false);
}

// Files rows the way they were, unless they changed again since.
export async function undoRefile(list: Refiling[]) {
  return save(
    list.map((r) => ({ id: r.id, was: r.now, now: r.was })),
    true
  );
}
