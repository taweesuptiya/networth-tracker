// Money moved between your own workspaces or accounts is recorded as a pair:
// a transfer out (debit) on one side and a transfer_in (credit) on the other,
// linked both ways. Whichever statement comes in first, the pair ends up the
// same: the second side links to the first instead of adding another row.

import type { SupabaseClient } from "@supabase/supabase-js";

export const MOVE_MATCH_DAYS = 3;

function dayShift(d: string, days: number) {
  const t = Date.parse(`${d.slice(0, 10)}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

type SourceRow = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string;
  amount: number;
  currency: string;
  category: string | null;
  account_id: string | null;
};

// For a transfer out to targetWsId: link to the matching money-in row there
// (from that workspace's own bank statement) or create the twin.
// Returns "linked", "created" or "failed".
export async function linkOrCreateMoveIn(
  db: SupabaseClient,
  src: SourceRow,
  targetWsId: string
): Promise<"linked" | "created" | "failed"> {
  const { data: cands, error: candsError } = await db
    .from("transactions")
    .select("id, occurred_at, tx_type, linked_tx_id")
    .eq("workspace_id", targetWsId)
    .eq("direction", "credit")
    .eq("amount", src.amount)
    .is("linked_tx_id", null)
    .in("tx_type", ["auto", "income", "transfer_in"])
    .gte("occurred_at", dayShift(src.occurred_at, -MOVE_MATCH_DAYS))
    .lte("occurred_at", dayShift(src.occurred_at, MOVE_MATCH_DAYS))
    .order("occurred_at")
    .limit(10);
  // Not knowing whether the deposit is there is no reason to add a second one.
  if (candsError) return "failed";
  const day = Date.parse(src.occurred_at.slice(0, 10));
  const best = (cands ?? [])
    .map((c) => ({ c, gap: Math.abs(Date.parse(String(c.occurred_at).slice(0, 10)) - day) }))
    .sort((a, b) => a.gap - b.gap)[0]?.c;
  if (best) {
    const { error } = await db
      .from("transactions")
      .update({ tx_type: "transfer_in", linked_tx_id: src.id, needs_review: false, review_reason: null })
      .eq("id", best.id);
    if (error) return "failed";
    await db.from("transactions").update({ linked_tx_id: best.id }).eq("id", src.id);
    return "linked";
  }
  const { data: pair, error } = await db
    .from("transactions")
    .insert({
      workspace_id: targetWsId,
      occurred_at: src.occurred_at,
      description: src.description,
      amount: src.amount,
      currency: src.currency,
      direction: "credit",
      category: src.category,
      tx_type: "transfer_in",
      account_id: src.account_id,
      linked_tx_id: src.id,
    })
    .select("id")
    .single();
  if (error || !pair) return "failed";
  await db.from("transactions").update({ linked_tx_id: pair.id }).eq("id", src.id);
  return "created";
}

// A transfer out whose other side couldn't be linked or added: put it on
// "Needs a look", so the missing deposit doesn't go unnoticed.
export async function flagUnlinked(db: SupabaseClient, id: string): Promise<void> {
  await db
    .from("transactions")
    .update({ needs_review: true, review_reason: "The other side of this transfer couldn't be saved. Is it in the other workspace?" })
    .eq("id", id)
    .is("linked_tx_id", null);
}

// For money coming into wsId: if one of your workspaces already holds the
// matching transfer out that points here (and isn't paired yet), this credit
// is that move. Returns the transfer-out row's id, or null.
export async function findMoveOut(
  db: SupabaseClient,
  wsId: string,
  credit: { occurred_at: string; amount: number },
  workspaceIds: string[],
  taken: Set<string>
): Promise<string | null> {
  const { data, error } = await db
    .from("transactions")
    .select("id, occurred_at, workspace_id, target_workspace_id, linked_tx_id")
    .in("workspace_id", workspaceIds)
    .eq("direction", "debit")
    // An expense here is spending that names the workspace it was sent to.
    .in("tx_type", ["transfer", "expense"])
    .eq("target_workspace_id", wsId)
    .eq("amount", credit.amount)
    .gte("occurred_at", dayShift(credit.occurred_at, -MOVE_MATCH_DAYS))
    .lte("occurred_at", dayShift(credit.occurred_at, MOVE_MATCH_DAYS))
    .limit(10);
  // Without this, a move between your own workspaces would be saved as income.
  if (error) throw new Error(`Could not look for the matching transfer: ${error.message}`);
  const day = Date.parse(credit.occurred_at.slice(0, 10));
  const free = (data ?? []).filter((r) => !taken.has(r.id as string) && !r.linked_tx_id);
  const best = free
    .map((r) => ({ r, gap: Math.abs(Date.parse(String(r.occurred_at).slice(0, 10)) - day) }))
    .sort((a, b) => a.gap - b.gap)[0]?.r;
  return best ? (best.id as string) : null;
}

// Card bill payments. The bank statement shows the money leaving (often as a
// plain "pay for goods/services" line) and the card statement shows it
// arriving. Both stay, as an inter-account move: the bank row becomes a card
// bill payment (cc_payment), linked to the card's payment received, so it
// counts as neither income nor spending. Small amounts are left alone, since
// a 100-baht coffee can share its amount with a card credit by chance.
export const CARD_PAYMENT_MIN = 500;
export const CARD_MATCH_DAYS = 5;

export async function linkCardPayments(db: SupabaseClient, insertedIds: string[]): Promise<number> {
  if (insertedIds.length === 0) return 0;
  const { data: rows } = await db
    .from("transactions")
    .select("id, workspace_id, occurred_at, amount, direction, tx_type, linked_tx_id, target_workspace_id")
    .in("id", insertedIds);
  let linked = 0;
  for (const r of rows ?? []) {
    if (r.linked_tx_id || r.target_workspace_id || Number(r.amount) < CARD_PAYMENT_MIN) continue;
    const bankSide = r.direction === "debit" && ["expense", "auto", "cc_payment"].includes(r.tx_type as string);
    const cardSide = r.direction === "credit" && r.tx_type === "cc_payment_received";
    if (!bankSide && !cardSide) continue;
    const occurred = String(r.occurred_at);
    const { data: cands } = await db
      .from("transactions")
      .select("id, occurred_at, tx_type, account_id, target_workspace_id")
      .eq("workspace_id", r.workspace_id)
      .eq("amount", r.amount)
      .eq("direction", bankSide ? "credit" : "debit")
      .in("tx_type", bankSide ? ["cc_payment_received"] : ["expense", "auto", "cc_payment"])
      .is("linked_tx_id", null)
      .neq("id", r.id)
      .gte("occurred_at", dayShift(occurred, -CARD_MATCH_DAYS))
      .lte("occurred_at", dayShift(occurred, CARD_MATCH_DAYS))
      .limit(10);
    const day = Date.parse(occurred.slice(0, 10));
    const best = (cands ?? [])
      // A transfer out to another workspace is never a card payment.
      .filter((c) => !c.target_workspace_id)
      .map((c) => ({ c, gap: Math.abs(Date.parse(String(c.occurred_at).slice(0, 10)) - day) }))
      .sort((a, b) => a.gap - b.gap)[0]?.c;
    if (!best) continue;
    const bankId = bankSide ? (r.id as string) : (best.id as string);
    const cardId = bankSide ? (best.id as string) : (r.id as string);
    await db
      .from("transactions")
      .update({ tx_type: "cc_payment", linked_tx_id: cardId, needs_review: false, review_reason: null })
      .eq("id", bankId);
    await db.from("transactions").update({ linked_tx_id: bankId }).eq("id", cardId);
    linked++;
  }
  return linked;
}

// When one side of a linked pair is deleted or stops being a move, its other
// side is handled by what it is. A twin the app made (it carries the source
// account, which belongs to another workspace, or no account) goes with it.
// A row from the other side's own statement is real money, so it stays:
// it is unlinked and put on "Needs a look".
//
// planRelease only reads, and throws if it can't: guessing here would delete a
// real bank row. Call it before changing anything, then act on its answer.
export type Release = { remove: string[]; keep: string[] };

export async function planRelease(db: SupabaseClient, linkedIds: string[], leaveOut: Set<string> = new Set()): Promise<Release> {
  const ids = linkedIds.filter((id) => id && !leaveOut.has(id));
  if (ids.length === 0) return { remove: [], keep: [] };
  const { data: rows, error } = await db
    .from("transactions")
    .select("id, workspace_id, account_id, tx_type")
    .in("id", ids);
  if (error) throw new Error(error.message);
  const accIds = Array.from(new Set((rows ?? []).map((r) => r.account_id).filter(Boolean))) as string[];
  const { data: accs, error: accError } = accIds.length
    ? await db.from("accounts").select("id, workspace_id").in("id", accIds)
    : { data: [] as { id: string; workspace_id: string }[], error: null };
  if (accError) throw new Error(accError.message);
  const accWs = new Map((accs ?? []).map((a) => [a.id as string, a.workspace_id as string]));
  const plan: Release = { remove: [], keep: [] };
  for (const r of rows ?? []) {
    // An account that can't be found leaves it open whose row this is: keep it.
    const ws = r.account_id ? accWs.get(r.account_id as string) : null;
    const appMade = !r.account_id || (ws !== undefined && ws !== r.workspace_id);
    if (r.tx_type === "transfer_in" && appMade) plan.remove.push(r.id as string);
    else plan.keep.push(r.id as string);
  }
  return plan;
}

// Unlinks the rows that stay and puts them on "Needs a look". Returns an error message or null.
export async function keepReleased(db: SupabaseClient, ids: string[]): Promise<string | null> {
  if (ids.length === 0) return null;
  const { error } = await db
    .from("transactions")
    .update({ linked_tx_id: null, needs_review: true, review_reason: "Its other side was changed or removed" })
    .in("id", ids);
  return error?.message ?? null;
}

// Carries out a plan. Returns an error message or null.
export async function applyRelease(db: SupabaseClient, plan: Release): Promise<string | null> {
  if (plan.remove.length) {
    const { error } = await db.from("transactions").delete().in("id", plan.remove);
    if (error) return error.message;
  }
  return keepReleased(db, plan.keep);
}
