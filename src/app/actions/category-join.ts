"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { JOIN_TYPES, MAX_ROWS, joinError } from "@/lib/category-join";

export type Joined = { workspaceId: string; from: string; into: string; ids: string[]; aliasId: string | null };
const CHANGED = "These rows were changed in the meantime. Refresh the page to see them.";
const AT_ONCE = 100;

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? supabase : null;
}
type Client = NonNullable<Awaited<ReturnType<typeof signedIn>>>;

const refreshPages = () =>
  ["/categories", "/spending", "/budget", "/review", "/transactions", "/accounts", "/"].forEach((p) => revalidatePath(p));

// Renames the category of these rows, only while they still have the old one.
// If any row can't be changed, the ones already done go back.
async function rename(supabase: Client, workspaceId: string, ids: string[], from: string, to: string): Promise<string | null> {
  const done: string[] = [];
  let problem: string | null = null;
  for (let i = 0; i < ids.length && !problem; i += AT_ONCE) {
    const part = ids.slice(i, i + AT_ONCE);
    const { data, error } = await supabase
      .from("transactions")
      .update({ category: to })
      .eq("workspace_id", workspaceId)
      .eq("category", from)
      .in("id", part)
      .select("id");
    done.push(...((data ?? []) as { id: string }[]).map((r) => r.id));
    problem = error?.message ?? (data?.length === part.length ? null : CHANGED);
  }
  if (!problem) return null;
  for (let i = 0; i < done.length; i += AT_ONCE)
    await supabase
      .from("transactions")
      .update({ category: from })
      .eq("workspace_id", workspaceId)
      .eq("category", to)
      .in("id", done.slice(i, i + AT_ONCE));
  return problem;
}

// Moves saved spending from one category name to another, and remembers the
// name so statements uploaded later use it too.
export async function joinCategory(input: {
  workspaceId: string;
  from: string;
  into: string;
  shown: number; // rows the page showed
}): Promise<{ joined: Joined | null; error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { joined: null, error: "Sign in again to save." };
  const { workspaceId, from, shown } = input;
  const into = input.into.trim();
  if (into.length > 60) return { joined: null, error: "Use a shorter name." };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

  const [aliasRes, budgetRes] = await Promise.all([
    supabase.from("category_aliases").select("alias, category").eq("workspace_id", workspaceId),
    supabase.from("monthly_budgets").select("expense_lines").eq("workspace_id", workspaceId).gte("month", today.slice(0, 7) + "-01"),
  ]);
  const failed = aliasRes.error ?? budgetRes.error;
  if (failed) return { joined: null, error: failed.message };
  const aliases = (aliasRes.data ?? []) as { alias: string; category: string }[];
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const budgeted = ((budgetRes.data ?? []) as { expense_lines: { label: string }[] | null }[]).some((m) =>
    (m.expense_lines ?? []).some((l) => same(l.label, from))
  );
  const wrong = joinError(from, into, aliases, budgeted);
  if (wrong) return { joined: null, error: wrong };

  let ids: string[];
  try {
    const rows = await fetchAllRows<{ id: string }>((a, b) =>
      supabase
        .from("transactions")
        .select("id")
        .eq("workspace_id", workspaceId)
        .eq("category", from)
        .in("tx_type", JOIN_TYPES)
        .order("id", { ascending: true })
        .range(a, b)
    );
    ids = rows.map((r) => r.id);
  } catch (e) {
    return { joined: null, error: (e as Error).message };
  }
  if (ids.length !== shown) return { joined: null, error: CHANGED };
  if (ids.length > MAX_ROWS) return { joined: null, error: `At most ${MAX_ROWS} rows can be moved at once.` };

  const problem = await rename(supabase, workspaceId, ids, from, into);
  if (problem) return { joined: null, error: problem };

  let aliasId: string | null = null;
  // A change of capitals only doesn't need a saved name.
  if (!same(from, into) && !aliases.some((a) => same(a.alias, from))) {
    const { data, error } = await supabase
      .from("category_aliases")
      .insert({ workspace_id: workspaceId, alias: from, category: into })
      .select("id");
    aliasId = (data?.[0]?.id as string | undefined) ?? null;
    if (error || !aliasId) {
      const back = await rename(supabase, workspaceId, ids, into, from);
      return { joined: null, error: back ?? error?.message ?? "Couldn't save the name. Nothing was changed." };
    }
  }
  refreshPages();
  return { joined: { workspaceId, from, into, ids, aliasId }, error: null };
}

export async function undoJoin(j: Joined): Promise<{ error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { error: "Sign in again to save." };
  if (j.ids.length > MAX_ROWS || !j.from.trim()) return { error: CHANGED };
  const problem = await rename(supabase, j.workspaceId, j.ids, j.into, j.from);
  if (problem) return { error: problem };
  if (j.aliasId) {
    const { error } = await supabase
      .from("category_aliases")
      .delete()
      .eq("id", j.aliasId)
      .eq("workspace_id", j.workspaceId)
      .eq("alias", j.from);
    if (error) return { error: `The rows are back, but the saved name is still on Accounts: ${error.message}` };
  }
  refreshPages();
  return { error: null };
}
