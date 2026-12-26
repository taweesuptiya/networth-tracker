"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const MAX_AT_ONCE = 500;
const PER_CALL = 100;

function refreshPages() {
  for (const path of ["/no-account", "/coverage", "/subscriptions", "/unsorted", "/bills", "/transactions", "/health", "/"])
    revalidatePath(path);
}

// Moves rows from one account value to another, only while they still have the first.
async function move(ids: string[], from: string | null, to: string | null): Promise<{ moved: string[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { moved: [], error: "Sign in again to save." };
  if (ids.length > MAX_AT_ONCE) return { moved: [], error: `Change at most ${MAX_AT_ONCE} rows at once.` };
  if (to) {
    // The database shows people only their own accounts.
    const { data, error } = await supabase.from("accounts").select("id").eq("id", to).maybeSingle();
    if (error || !data) return { moved: [], error: error?.message ?? "Choose one of your accounts." };
  }
  const moved: string[] = [];
  let error: string | null = null;
  for (let i = 0; i < ids.length; i += PER_CALL) {
    const update = supabase.from("transactions").update({ account_id: to }).in("id", ids.slice(i, i + PER_CALL));
    const { data, error: saveError } = await (from ? update.eq("account_id", from) : update.is("account_id", null)).select("id");
    if (saveError) error = saveError.message;
    moved.push(...(data ?? []).map((r) => r.id as string));
  }
  if (moved.length > 0) refreshPages();
  if (!error && moved.length < ids.length) error = "Some rows were changed since the page loaded, so they were left alone.";
  return { moved, error };
}

export async function placeRows(ids: string[], accountId: string) {
  return move(ids, null, accountId);
}

export async function undoPlace(ids: string[], accountId: string) {
  return move(ids, accountId, null);
}
