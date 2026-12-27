"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { flagDuplicates } from "@/lib/duplicates";
import { isMoveOut, type TxKind } from "@/lib/tx-rules";
import { findMoveOut, flagUnlinked, linkCardPayments, linkOrCreateMoveIn, applyRelease, keepReleased, planRelease, type Release } from "@/lib/moves/link";

const MOVES = ["transfer", "transfer_in", "cc_payment", "cc_payment_received"];
const CHECK_FAILED = "Nothing was changed: your records couldn't be checked. Try again.";
const OTHER_SIDE_FAILED = "Saved, but the other side of the transfer wasn't updated. Check it on Transactions.";

export type TxType = TxKind;

export type CommitTx = {
  occurred_at: string;
  description: string;
  amount: number;
  currency: string;
  direction: "credit" | "debit";
  category?: string | null;
  tx_type?: TxType;
  account_id?: string | null;
  // Phase 9 — cross-workspace + asset buy
  target_workspace_id?: string | null;
  target_asset_id?: string | null;
  units_delta?: number | null;
  // Rules v2
  principal_amount?: number | null;
  needs_review?: boolean;
  review_reason?: string | null;
};

export async function checkForDuplicates(
  workspaceId: string,
  candidates: { occurred_at: string; amount: number; direction: string; description: string }[]
): Promise<boolean[]> {
  if (candidates.length === 0) return [];
  const supabase = await createClient();
  const dates = candidates.map((c) => c.occurred_at).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  // Paged: a single request stops at 1000 rows, whatever .limit() says.
  const existing = await fetchAllRows<{ occurred_at: string; amount: number; direction: string }>(
    (f, t) =>
      supabase
        .from("transactions")
        .select("occurred_at, amount, direction")
        .eq("workspace_id", workspaceId)
        .gte("occurred_at", from)
        .lte("occurred_at", to)
        .order("occurred_at")
        .order("id")
        .range(f, t)
  );
  return flagDuplicates(
    candidates,
    existing.map((e) => ({
      occurred_at: String(e.occurred_at),
      amount: Number(e.amount),
      direction: String(e.direction),
    }))
  );
}

export async function commitTransactions(
  workspaceId: string,
  txs: CommitTx[],
  opts: { skipDuplicateCheck?: boolean } = {}
) {
  const supabase = await createClient();

  // Server-side dedupe. Skipped when the person already reviewed the rows
  // (Upload page, where flagged rows start unticked) or typed one in (Quick add).
  const candidates = txs.map((t) => ({
    occurred_at: t.occurred_at,
    amount: t.amount,
    direction: t.direction,
    description: t.description,
  }));
  const dupFlags = opts.skipDuplicateCheck
    ? candidates.map(() => false)
    : await checkForDuplicates(workspaceId, candidates);
  const filtered = txs.filter((_, i) => !dupFlags[i]);
  const skipped = txs.length - filtered.length;

  if (filtered.length === 0) {
    return { error: null, count: 0, skipped, paired: 0, asset_updates: 0 };
  }

  // Money in that matches a transfer out already recorded in one of your
  // workspaces (pointing here) is that move: record it as money moved in,
  // linked to the transfer out, not as income.
  const notSaved = (why: string) => ({ error: `Nothing was saved: ${why}. Try again.`, count: 0, skipped, paired: 0, asset_updates: 0 });
  const { data: wsRows, error: wsError } = await supabase.from("workspaces").select("id");
  if (wsError) return notSaved(wsError.message);
  const wsIds = (wsRows ?? []).map((w) => w.id as string);
  const taken = new Set<string>();
  const moveOutFor: (string | null)[] = [];
  for (const t of filtered) {
    let hit: string | null = null;
    if (t.direction === "credit" && (t.tx_type ?? "auto") !== "transfer_in" && ["auto", "income"].includes(t.tx_type ?? "auto")) {
      try {
        hit = await findMoveOut(supabase, workspaceId, { occurred_at: t.occurred_at, amount: t.amount }, wsIds, taken);
      } catch (e) {
        return notSaved(e instanceof Error ? e.message : "your transfers couldn't be read");
      }
      if (hit) taken.add(hit);
    }
    moveOutFor.push(hit);
  }

  // Insert source rows in source workspace, capture inserted IDs in input order.
  const sourceRows = filtered.map((t, i) => ({
    workspace_id: workspaceId,
    occurred_at: t.occurred_at,
    description: t.description,
    amount: t.amount,
    currency: t.currency,
    direction: t.direction,
    category: t.category ?? null,
    tx_type: moveOutFor[i] ? "transfer_in" : t.tx_type ?? "auto",
    account_id: t.account_id ?? null,
    target_workspace_id: t.target_workspace_id ?? null,
    target_asset_id: t.target_asset_id ?? null,
    units_delta: t.units_delta ?? null,
    linked_tx_id: moveOutFor[i],
    principal_amount: t.principal_amount ?? null,
    needs_review: moveOutFor[i] ? false : !!t.needs_review,
    review_reason: moveOutFor[i] ? null : t.review_reason ?? null,
  }));

  const { error: insErr, data: inserted } = await supabase
    .from("transactions")
    .insert(sourceRows)
    .select("id");
  if (insErr || !inserted) {
    return { error: insErr?.message ?? "Insert failed", count: 0, skipped, paired: 0, asset_updates: 0 };
  }

  let paired = 0;
  let assetUpdates = 0;
  const errors: string[] = [];

  // For each row that needs side effects, walk paired with its inserted id
  for (let i = 0; i < filtered.length; i++) {
    const t = filtered[i];
    const sourceId = inserted[i]?.id as string | undefined;
    if (!sourceId) continue;

    // Money in that matched a transfer out: point the transfer out back here.
    if (moveOutFor[i]) {
      await supabase.from("transactions").update({ linked_tx_id: sourceId }).eq("id", moveOutFor[i]!);
      paired++;
    }

    // Money sent to another workspace: link to its money-in row, or create it.
    if (t.target_workspace_id && isMoveOut(t)) {
      if (!wsIds.includes(t.target_workspace_id)) {
        errors.push(`Target workspace ${t.target_workspace_id} not found / not yours`);
        continue;
      }
      const res = await linkOrCreateMoveIn(
        supabase,
        {
          id: sourceId,
          workspace_id: workspaceId,
          occurred_at: t.occurred_at,
          description: t.description,
          amount: t.amount,
          currency: t.currency,
          // Spending here is not spending there: the money-in row is a move.
          category: t.tx_type === "expense" ? "Transfer" : t.category ?? null,
          account_id: t.account_id ?? null,
        },
        t.target_workspace_id
      );
      if (res === "failed") {
        await flagUnlinked(supabase, sourceId);
        errors.push("Saved, but the other side of a transfer wasn't. It's marked for a look");
        continue;
      }
      paired++;
    }

    // Asset buy → bump asset.units by units_delta
    if (t.tx_type === "asset_buy" && t.target_asset_id && t.units_delta != null) {
      const { data: asset, error: assetError } = await supabase
        .from("assets")
        .select("units")
        .eq("id", t.target_asset_id)
        .maybeSingle();
      if (assetError) errors.push(`Saved, but its units weren't added to the holding: ${assetError.message}`);
      if (asset) {
        const newUnits = Number(asset.units ?? 0) + Number(t.units_delta);
        const { error: updErr } = await supabase
          .from("assets")
          .update({ units: newUnits, updated_at: new Date().toISOString() })
          .eq("id", t.target_asset_id);
        if (updErr) errors.push(`Asset update: ${updErr.message}`);
        else assetUpdates++;
      }
    }
  }

  // Card bill payments: bank side and card side become one linked move.
  paired += await linkCardPayments(
    supabase,
    inserted.map((r) => r.id as string)
  );
  revalidatePath("/statements");
  revalidatePath("/transactions");
  revalidatePath("/projection");
  revalidatePath("/");

  return {
    error: errors.length > 0 ? errors.join("; ") : null,
    count: inserted.length,
    skipped,
    paired,
    asset_updates: assetUpdates,
  };
}

export async function updateTransaction(
  id: string,
  patch: {
    tx_type?: string;
    category?: string | null;
    account_id?: string | null;
    description?: string;
    amount?: number;
    occurred_at?: string;
  }
) {
  const supabase = await createClient();

  // Fetch current row to detect side effects (paired + asset_buy)
  const { data: current, error: currentError } = await supabase
    .from("transactions")
    .select(
      "id, tx_type, amount, occurred_at, description, linked_tx_id, target_asset_id, units_delta"
    )
    .eq("id", id)
    .maybeSingle();
  if (currentError) return { error: CHECK_FAILED };

  // If the row stops being a move, its other side is released: an app-made
  // twin goes, a row from the other statement stays and needs a look. Saving
  // a row with the type it already had (a linked expense) releases nothing.
  const leavesMove =
    !!current?.linked_tx_id && !!patch.tx_type && patch.tx_type !== current.tx_type && !MOVES.includes(patch.tx_type);
  let release: Release = { remove: [], keep: [] };
  if (leavesMove) {
    try {
      release = await planRelease(supabase, [current!.linked_tx_id as string]);
    } catch {
      return { error: CHECK_FAILED };
    }
  }

  // Choosing a type yourself sorts the row off "Needs a look".
  const fullPatch = {
    ...patch,
    ...(patch.tx_type ? { needs_review: false, review_reason: null } : {}),
    ...(leavesMove ? { linked_tx_id: null, target_workspace_id: null } : {}),
  };
  const { error } = await supabase.from("transactions").update(fullPatch).eq("id", id);
  if (error) return { error: error.message };

  // Mirror amount/date changes to paired leg
  let sideError: string | null = null;
  if (current?.linked_tx_id && (patch.amount != null || patch.occurred_at != null || patch.description != null)) {
    const mirrorPatch: Record<string, unknown> = {};
    if (patch.amount != null) mirrorPatch.amount = patch.amount;
    if (patch.occurred_at != null) mirrorPatch.occurred_at = patch.occurred_at;
    if (patch.description != null) mirrorPatch.description = patch.description;
    if (Object.keys(mirrorPatch).length > 0) {
      const { error: mirrorError } = await supabase.from("transactions").update(mirrorPatch).eq("id", current.linked_tx_id);
      sideError = mirrorError?.message ?? null;
    }
  }

  if (leavesMove) sideError = (await applyRelease(supabase, release)) ?? sideError;

  revalidatePath("/transactions");
  revalidatePath("/projection");
  return { error: sideError ? OTHER_SIDE_FAILED : null };
}

export async function deleteTransactions(ids: string[]) {
  if (ids.length === 0) return { error: null, count: 0 };
  const supabase = await createClient();

  // Read everything the delete depends on first: once the rows are gone,
  // their units and links can't be looked up again.
  const { data: rows, error: rowsError } = await supabase
    .from("transactions")
    .select("id, tx_type, target_asset_id, units_delta, linked_tx_id")
    .in("id", ids);
  if (rowsError) return { error: CHECK_FAILED, count: 0 };
  // Linked rows: an app-made twin goes too; a row from another statement stays.
  const linkedIds = (rows ?? []).map((r) => r.linked_tx_id as string | null).filter((x): x is string => !!x);
  let release: Release;
  try {
    release = await planRelease(supabase, linkedIds, new Set(ids));
  } catch {
    return { error: CHECK_FAILED, count: 0 };
  }

  // One request, so a row and its twin go together or not at all. The
  // database clears the links that pointed at them.
  const { error, data } = await supabase
    .from("transactions")
    .delete()
    .in("id", [...ids, ...release.remove])
    .select("id");
  if (error) return { error: error.message, count: 0 };
  if (!data?.length) return { error: "Nothing was deleted. Refresh the page and try again.", count: 0 };

  const problems: string[] = [];
  if (await keepReleased(supabase, release.keep)) problems.push("the other side of a transfer wasn't marked for a look");

  // Take back the units a deleted purchase added.
  const gone = new Set((data ?? []).map((r) => r.id as string));
  for (const r of rows ?? []) {
    if (!gone.has(r.id as string) || r.tx_type !== "asset_buy" || !r.target_asset_id || r.units_delta == null) continue;
    const { data: asset, error: assetError } = await supabase
      .from("assets")
      .select("units")
      .eq("id", r.target_asset_id)
      .maybeSingle();
    const { error: unitsError } = asset
      ? await supabase
          .from("assets")
          .update({ units: Number(asset.units ?? 0) - Number(r.units_delta) })
          .eq("id", r.target_asset_id)
      : { error: assetError };
    if (unitsError) problems.push(`${Number(r.units_delta)} units weren't taken off your holding, so correct it on the dashboard`);
  }

  revalidatePath("/transactions");
  revalidatePath("/projection");
  revalidatePath("/");
  return { error: problems.length ? `Deleted, but ${problems.join("; ")}.` : null, count: gone.size };
}

export async function bulkUpdateTransactions(
  ids: string[],
  patch: { tx_type?: string; category?: string | null }
) {
  if (ids.length === 0) return { error: null, count: 0 };
  const supabase = await createClient();

  // Same as updateTransaction: a row that stops being a transfer loses its
  // twin in the other workspace. Read the links before changing the type.
  const leavingTransfer =
    patch.tx_type != null &&
    !MOVES.includes(patch.tx_type);
  let release: Release = { remove: [], keep: [] };
  let releasedIds: string[] = [];
  if (leavingTransfer) {
    const { data: linked, error: linkedError } = await supabase
      .from("transactions")
      .select("id, linked_tx_id")
      .in("id", ids)
      // Rows that already have this type (linked expenses) keep their link.
      .neq("tx_type", patch.tx_type!)
      .not("linked_tx_id", "is", null);
    if (linkedError) return { error: CHECK_FAILED, count: 0 };
    releasedIds = (linked ?? []).map((r) => r.id as string);
    try {
      release = await planRelease(supabase, (linked ?? []).map((r) => r.linked_tx_id as string), new Set(ids));
    } catch {
      return { error: CHECK_FAILED, count: 0 };
    }
  }

  const fullPatch = patch.tx_type ? { ...patch, needs_review: false, review_reason: null } : patch;
  const { error, data } = await supabase
    .from("transactions")
    .update(fullPatch)
    .in("id", ids)
    .select("id");
  if (error) return { error: error.message, count: 0 };

  let sideError: string | null = null;
  if (releasedIds.length > 0) {
    const { error: unlinkError } = await supabase
      .from("transactions")
      .update({ linked_tx_id: null, target_workspace_id: null })
      .in("id", releasedIds);
    sideError = unlinkError?.message ?? (await applyRelease(supabase, release));
  }
  revalidatePath("/transactions");
  revalidatePath("/projection");
  return { error: sideError ? OTHER_SIDE_FAILED : null, count: data?.length ?? ids.length };
}
