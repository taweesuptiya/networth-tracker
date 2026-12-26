import type { createClient } from "@/lib/supabase/server";
import { summarizeTaxFunds, type FundHolding, type Purchase } from "@/lib/tax-funds";

// This year's fund orders against the limits. The Tax funds page and the
// dashboard both use this, so they can't disagree.
export async function loadTaxFunds(supabase: Awaited<ReturnType<typeof createClient>>, year: number) {
  const [purchaseRes, assetRes, monthRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, occurred_at, amount, description")
      .eq("tx_type", "asset_buy")
      .gte("occurred_at", `${year}-01-01`)
      .lte("occurred_at", `${year}-12-31`),
    supabase.from("assets").select("id, name, cost_basis").eq("type", "Fund"),
    supabase
      .from("monthly_asset_snapshots")
      .select("asset_id, month")
      .gte("month", `${year}-01-01`)
      .order("month", { ascending: true }),
  ]);
  // A failed read must not look like "nothing bought".
  const failed = purchaseRes.error ?? assetRes.error ?? monthRes.error;
  if (failed) throw new Error(`Could not load fund orders: ${failed.message}`);

  const firstMonth = new Map<string, string>();
  for (const m of monthRes.data ?? []) {
    if (!firstMonth.has(m.asset_id)) firstMonth.set(m.asset_id, m.month.slice(0, 7));
  }
  return summarizeTaxFunds({
    purchases: (purchaseRes.data ?? []) as Purchase[],
    holdings: (assetRes.data ?? []).map((a) => ({
      ...a,
      firstMonth: firstMonth.get(a.id) ?? null,
    })) as FundHolding[],
    year,
    firstSavedMonth: monthRes.data?.[0]?.month.slice(0, 7) ?? null,
  });
}
