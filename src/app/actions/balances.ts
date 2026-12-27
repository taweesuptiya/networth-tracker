"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fetchThaiFundNav } from "@/lib/prices";
import { PENSION_NAME, isByHand, missingPension, needsUnits, unitsProblem, withWorth, worth, type HandAsset } from "@/lib/balances";

type Saved = {
  manual_value: number | null;
  price_per_unit: number | null;
  updated_at: string | null;
  units?: number | null; // only when the units changed too
  price_source?: string;
};
export type BalanceChange = { id: string; before: Saved; after: Saved };
const PAGES = ["/balances", "/health", "/debt", "/"];
const CHANGED = "This value was changed in the meantime. Refresh the page to see it.";

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? supabase : null;
}

// Writes only while the asset still holds the values we expect.
async function swap(
  supabase: NonNullable<Awaited<ReturnType<typeof signedIn>>>,
  id: string,
  from: Saved,
  to: Saved
): Promise<string | null> {
  let q = supabase.from("assets").update(to).eq("id", id);
  q = from.manual_value == null ? q.is("manual_value", null) : q.eq("manual_value", from.manual_value);
  q = from.price_per_unit == null ? q.is("price_per_unit", null) : q.eq("price_per_unit", from.price_per_unit);
  const { data, error } = await q.select("id");
  if (error || !data?.length) return error?.message ?? CHANGED;
  PAGES.forEach((p) => revalidatePath(p));
  return null;
}

// Saves a new value, or the same one again to mark it as checked today.
export async function saveBalance(
  id: string,
  shown: number,
  value: number
): Promise<{ change: BalanceChange | null; error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { change: null, error: "Sign in again to save." };
  if (!Number.isFinite(value) || value < 0 || value > 1e12) return { change: null, error: "Enter an amount of zero or more." };
  const { data, error } = await supabase
    .from("assets")
    .select("id, workspace_id, name, type, price_source, units, price_per_unit, manual_value, currency, updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) return { change: null, error: error.message };
  const asset = data as HandAsset | null;
  if (!asset || !isByHand(asset) || Math.abs(worth(asset) - shown) > 0.005) return { change: null, error: CHANGED };
  const before = { manual_value: asset.manual_value, price_per_unit: asset.price_per_unit, updated_at: asset.updated_at };
  const next = value === shown ? { manual_value: asset.manual_value, price_per_unit: asset.price_per_unit } : withWorth(asset, value);
  const after = { ...next, updated_at: new Date().toISOString() };
  const problem = await swap(supabase, id, before, after);
  return problem ? { change: null, error: problem } : { change: { id, before, after }, error: null };
}

// Saves a fund's units with its latest price, and lets the price update itself from then on.
export async function followPrice(
  id: string,
  shown: number,
  units: number
): Promise<{ change: BalanceChange | null; value?: number; price?: number; error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { change: null, error: "Sign in again to save." };
  const { data, error } = await supabase
    .from("assets")
    .select("id, workspace_id, name, type, symbol, price_source, units, price_per_unit, manual_value, currency, updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) return { change: null, error: error.message };
  const asset = data as HandAsset | null;
  if (!asset || !needsUnits(asset) || Math.abs(worth(asset) - shown) > 0.005) return { change: null, error: CHANGED };
  const nav = await fetchThaiFundNav(asset.symbol!.trim());
  if ("error" in nav) return { change: null, error: `No price was found for ${asset.symbol}. Try again later, or save the value instead.` };
  const problem = unitsProblem(shown, units, nav.price);
  if (problem) return { change: null, error: problem };
  const { manual_value, price_per_unit, updated_at, price_source } = asset;
  const before = { manual_value, price_per_unit, updated_at, units: asset.units, price_source };
  const after = { manual_value: null, price_per_unit: nav.price, updated_at: new Date().toISOString(), units, price_source: "finnomena" };
  const failed = await swap(supabase, id, before, after);
  return failed ? { change: null, error: failed } : { change: { id, before, after }, value: units * nav.price, price: nav.price, error: null };
}

// Adds the provident fund the plan expects, only while none is saved.
export async function addPension(workspaceId: string, value: number): Promise<{ id: string | null; error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { id: null, error: "Sign in again to save." };
  if (!Number.isFinite(value) || value <= 0 || value > 1e12) return { id: null, error: "Enter its balance, more than zero." };
  const [plans, assets] = await Promise.all([
    supabase.from("projections").select("workspace_id, config").eq("workspace_id", workspaceId),
    supabase.from("assets").select("workspace_id, type, name").eq("workspace_id", workspaceId),
  ]);
  const failed = plans.error ?? assets.error;
  if (failed) return { id: null, error: failed.message };
  if (!missingPension(plans.data ?? [], assets.data ?? [])) return { id: null, error: CHANGED };
  const { data, error } = await supabase
    .from("assets")
    .insert({ workspace_id: workspaceId, name: PENSION_NAME, type: "Fund", price_source: "manual", manual_value: value, currency: "THB" })
    .select("id")
    .single();
  if (error) return { id: null, error: error.message };
  PAGES.forEach((p) => revalidatePath(p));
  return { id: data.id as string, error: null };
}

// Removes the fund just added, only while it still has the value typed then.
export async function undoPension(id: string, value: number): Promise<{ error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { error: "Sign in again to save." };
  const { data, error } = await supabase
    .from("assets")
    .delete()
    .eq("id", id)
    .eq("name", PENSION_NAME)
    .eq("manual_value", value)
    .select("id");
  if (error || !data?.length) return { error: error?.message ?? CHANGED };
  PAGES.forEach((p) => revalidatePath(p));
  return { error: null };
}

export async function undoBalance(c: BalanceChange): Promise<{ error: string | null }> {
  const supabase = await signedIn();
  if (!supabase) return { error: "Sign in again to save." };
  return { error: await swap(supabase, c.id, c.after, c.before) };
}
