import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchUsdToThb } from "@/lib/prices";
import { refreshAssetPrices } from "@/lib/price-refresh";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
// Run close to Thailand: Finnomena has been refusing requests from the default US region.
export const preferredRegion = "sin1";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({} as { workspaceId?: string }));
  const workspaceId = body.workspaceId;

  // Auto-refresh assets with a non-manual price source (scoped to workspace if given).
  let q = supabase
    .from("assets")
    .select("id, name, symbol, price_source, units, currency, workspace_id")
    .neq("price_source", "manual");
  if (workspaceId) q = q.eq("workspace_id", workspaceId);

  const { data: assets, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results = await refreshAssetPrices(supabase, assets ?? []);

  // Update USD->THB on workspaces (scope to one if given, else all owned).
  const fx = await fetchUsdToThb();
  if (fx) {
    if (workspaceId) {
      await supabase.from("workspaces").update({ usd_to_thb: fx }).eq("id", workspaceId);
    } else {
      await supabase.from("workspaces").update({ usd_to_thb: fx }).eq("user_id", user.id);
    }
  }

  return NextResponse.json({ results, fx });
}
