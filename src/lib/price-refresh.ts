// Shared price refresh for the daily cron and the Refresh button.
//
// - Fund NAVs are stored under the NAV's own date, so price_history shows
//   which day each price is for, and re-runs on the same day add nothing.
// - A fetched NAV that is older than one already stored (for example a value
//   copied from the fund house's site) never overwrites the newer one.
// - Value is still units × price; funds with no units keep their manual value.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPriceForSource } from "@/lib/prices";

export type RefreshAsset = { id: string; name: string; symbol: string | null; price_source: string };
export type RefreshResult = {
  id: string;
  name: string;
  ok: boolean;
  price?: number;
  as_of?: string;
  note?: string;
  error?: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// NAV dates are Bangkok business days; store them at 10:00 UTC like earlier rows.
function navTimestamp(asOf: string) {
  return `${asOf}T10:00:00+00:00`;
}

export async function refreshAssetPrices(
  db: SupabaseClient,
  assets: RefreshAsset[]
): Promise<RefreshResult[]> {
  const results: RefreshResult[] = [];
  for (const a of assets) {
    if (a.price_source === "finnomena") await sleep(400); // be gentle with Finnomena
    const r = await fetchPriceForSource(a.price_source, a.symbol);
    if ("error" in r) {
      console.warn(`price refresh failed: ${a.symbol ?? a.name}: ${r.error}`);
      results.push({ id: a.id, name: a.name, ok: false, error: r.error });
      continue;
    }

    if (r.asOf) {
      const { data: latest, error: latestError } = await db
        .from("price_history")
        .select("recorded_at")
        .eq("asset_id", a.id)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      // Not knowing the newest saved price, this one could be older: leave it.
      if (latestError) {
        results.push({ id: a.id, name: a.name, ok: false, error: latestError.message });
        continue;
      }
      const latestDay = latest ? String(latest.recorded_at).slice(0, 10) : null;
      if (latestDay && r.asOf < latestDay) {
        results.push({ id: a.id, name: a.name, ok: true, price: r.price, as_of: r.asOf, note: `kept newer price from ${latestDay}` });
        continue;
      }
    }

    const { error: updErr } = await db
      .from("assets")
      .update({ price_per_unit: r.price, updated_at: new Date().toISOString() })
      .eq("id", a.id);
    if (updErr) {
      results.push({ id: a.id, name: a.name, ok: false, error: updErr.message });
      continue;
    }

    const recordedAt = r.asOf ? navTimestamp(r.asOf) : new Date().toISOString();
    const { data: same, error: sameError } = r.asOf
      ? await db
          .from("price_history")
          .select("id")
          .eq("asset_id", a.id)
          .eq("recorded_at", recordedAt)
          .limit(1)
      : { data: [] as { id: number }[], error: null };
    // If this can't be read, skip the history row rather than risk a second one.
    if (!sameError && (!same || same.length === 0)) {
      await db.from("price_history").insert({
        asset_id: a.id,
        price: r.price,
        currency: r.currency,
        recorded_at: recordedAt,
      });
    }
    results.push({ id: a.id, name: a.name, ok: true, price: r.price, as_of: r.asOf });
  }
  return results;
}
