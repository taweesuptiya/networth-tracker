// Daily cron endpoint. Vercel calls this on the schedule defined in vercel.json.
// Authenticated via the CRON_SECRET header (set in Vercel project env vars).
// Refreshes prices for ALL users' non-manual assets using the service-role key
// (bypasses RLS so the cron can touch every workspace).

import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchUsdToThb } from "@/lib/prices";
import { refreshAssetPrices } from "@/lib/price-refresh";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not set" }, { status: 500 });
  }
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const { data: assets } = await admin
    .from("assets")
    .select("id, name, symbol, price_source")
    .neq("price_source", "manual");

  const priceResults = await refreshAssetPrices(admin, assets ?? []);
  const ok = priceResults.filter((r) => r.ok).length;
  const fail = priceResults.length - ok;
  const failures = priceResults.filter((r) => !r.ok).map((r) => `${r.name}: ${r.error}`);

  const fx = await fetchUsdToThb();
  if (fx) {
    await admin.from("workspaces").update({ usd_to_thb: fx }).neq("id", "00000000-0000-0000-0000-000000000000");
  }

  // Snapshot net worth per workspace (for Phase 5 charts).
  const { data: workspaces } = await admin
    .from("workspaces")
    .select("id, base_currency, usd_to_thb");

  const currentMonthStart = new Date().toISOString().slice(0, 7) + "-01";

  for (const w of workspaces ?? []) {
    const { data: rows, error: rowsError } = await admin
      .from("assets")
      .select("id, units, price_per_unit, manual_value, currency, price_source")
      .eq("workspace_id", w.id);
    if (rowsError) {
      // A total of 0 would show as a crash in the net worth chart.
      failures.push(`Snapshot skipped: ${rowsError.message}`);
      continue;
    }
    const total = (rows ?? []).reduce((s, a) => {
      const raw = a.manual_value != null
        ? Number(a.manual_value)
        : Number(a.units ?? 0) * Number(a.price_per_unit ?? 0);
      const v = a.currency === w.base_currency
        ? raw
        : a.currency === "USD" && w.base_currency === "THB"
          ? raw * Number(w.usd_to_thb ?? 32.33)
          : a.currency === "THB" && w.base_currency === "USD"
            ? raw / Number(w.usd_to_thb ?? 32.33)
            : raw;
      return s + v;
    }, 0);
    await admin.from("networth_snapshots").insert({
      workspace_id: w.id,
      total_value: total,
      currency: w.base_currency,
    });

    // Auto monthly asset snapshot — upsert today's prices into the current month row.
    // Running every day ensures the end-of-month row always has the latest prices.
    const snapRecords = (rows ?? [])
      .map((a) => {
        const value =
          a.manual_value != null
            ? Number(a.manual_value)
            : Number(a.units ?? 0) * Number(a.price_per_unit ?? 0);
        return {
          workspace_id: w.id,
          asset_id: a.id,
          month: currentMonthStart,
          price: a.price_per_unit ?? null,
          units: a.units ?? null,
          value,
          currency: a.currency,
          source: (["yahoo", "finnomena", "estimated"].includes(a.price_source as string)
            ? a.price_source
            : "manual") as string,
        };
      })
      .filter((r) => r.value > 0);

    if (snapRecords.length > 0) {
      await admin
        .from("monthly_asset_snapshots")
        .upsert(snapRecords, { onConflict: "workspace_id,asset_id,month" });
    }
  }

  return NextResponse.json({ ok, fail, failures, fx });
}
