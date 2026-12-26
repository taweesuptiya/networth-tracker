"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ASIDE_CATEGORY, isSameCharge, type SavedTx } from "@/lib/saved-twice";

export type Copy = { keep: string; aside: string };
export type SetAside = { id: string; category: string | null };

const MAX_AT_ONCE = 200;
const AT_A_TIME = 10;
const CHANGED = "Some charges were changed in the meantime, so they were left alone. Refresh the page to see them.";

function refreshPages() {
  for (const path of ["/saved-twice", "/transactions", "/projection", "/"]) revalidatePath(path);
}

async function inGroups<T>(list: T[], work: (item: T) => Promise<boolean>): Promise<T[]> {
  const done: T[] = [];
  for (let i = 0; i < list.length; i += AT_A_TIME) {
    const group = list.slice(i, i + AT_A_TIME);
    const ok = await Promise.all(group.map(work));
    done.push(...group.filter((_, j) => ok[j]));
  }
  return done;
}

// Stops the copy of a charge counting as spending. Nothing is deleted: the
// row becomes a transfer, which totals leave out, and can be put back.
export async function setCopiesAside(copies: Copy[]): Promise<{ done: SetAside[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { done: [], error: "Sign in again to save." };
  const ids = copies.flatMap((c) => [c.keep, c.aside]);
  if (copies.length > MAX_AT_ONCE || new Set(ids).size !== ids.length) return { done: [], error: CHANGED };

  const rows = new Map<string, SavedTx>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from("transactions")
      .select("id, workspace_id, occurred_at, description, amount, category, linked_tx_id")
      .in("id", ids.slice(i, i + 100))
      .eq("tx_type", "expense");
    if (error) return { done: [], error: error.message };
    for (const r of (data ?? []) as SavedTx[]) rows.set(r.id, r);
  }
  // The copy to keep must still be there, or the charge would vanish.
  const valid = copies.filter((c) => {
    const keep = rows.get(c.keep);
    const aside = rows.get(c.aside);
    return !!keep && !!aside && isSameCharge(keep, aside);
  });
  const saved = await inGroups(valid, async (c) => {
    const { data } = await supabase
      .from("transactions")
      .update({ tx_type: "transfer", category: ASIDE_CATEGORY })
      .eq("id", c.aside)
      .eq("tx_type", "expense")
      .is("linked_tx_id", null)
      .select("id");
    return !!data?.length;
  });
  if (saved.length > 0) refreshPages();
  return {
    done: saved.map((c) => ({ id: c.aside, category: rows.get(c.aside)!.category })),
    error: saved.length < copies.length ? CHANGED : null,
  };
}

export async function putBack(list: SetAside[]): Promise<{ left: SetAside[]; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { left: list, error: "Sign in again to save." };
  if (list.length > MAX_AT_ONCE) return { left: list, error: CHANGED };
  const back = await inGroups(list, async (r) => {
    const { data } = await supabase
      .from("transactions")
      .update({ tx_type: "expense", category: r.category })
      .eq("id", r.id)
      .eq("tx_type", "transfer")
      .eq("category", ASIDE_CATEGORY)
      .select("id");
    return !!data?.length;
  });
  if (back.length > 0) refreshPages();
  return { left: list.filter((r) => !back.includes(r)), error: back.length < list.length ? CHANGED : null };
}
