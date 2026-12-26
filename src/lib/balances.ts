// Values typed in by hand, and which need checking first. Pure functions with
// no imports, so tests can load this file directly.

export type HandAsset = {
  id: string;
  workspace_id: string;
  name: string;
  type: string;
  price_source: string;
  units: number | null;
  price_per_unit: number | null;
  manual_value: number | null;
  currency: string;
  updated_at: string | null;
};
export type MoveTx = { workspace_id: string; occurred_at: string; amount: number; direction: string };

// How long a hand-typed value stays good, in days.
const FRESH_DAYS: Record<string, number> = { Cash: 14, House: 365 };
const FRESH_OTHER = 35;

const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000;
export const worth = (a: Pick<HandAsset, "units" | "price_per_unit" | "manual_value">) =>
  a.manual_value != null ? Number(a.manual_value) : Number(a.units ?? 0) * Number(a.price_per_unit ?? 0);

// Prices that update by themselves need no checking.
export const isByHand = (a: HandAsset) => a.manual_value != null || a.price_source === "manual";

export type ToCheck<T> = T & { age: number | null; due: boolean };
export function toCheck<T extends HandAsset>(assets: T[], today: string): ToCheck<T>[] {
  return assets
    .filter(isByHand)
    .map((a) => {
      const age = a.updated_at ? Math.max(0, day(today) - day(a.updated_at)) : null;
      return { ...a, age, due: age == null || age >= (FRESH_DAYS[a.type] ?? FRESH_OTHER) };
    })
    .sort((a, b) => Number(b.due) - Number(a.due) || (b.age ?? 1e9) - (a.age ?? 1e9) || a.name.localeCompare(b.name));
}

// Money in less money out on savings accounts after the balance was saved.
// Null when the workspace has more than one cash balance, or nothing since.
export function movedSince(asset: HandAsset, assets: HandAsset[], savings: MoveTx[]): number | null {
  if (asset.type !== "Cash" || !asset.updated_at) return null;
  if (assets.filter((a) => a.type === "Cash" && a.workspace_id === asset.workspace_id).length !== 1) return null;
  const rows = savings.filter(
    (t) => t.workspace_id === asset.workspace_id && t.occurred_at.slice(0, 10) > asset.updated_at!.slice(0, 10)
  );
  return rows.length === 0 ? null : rows.reduce((s, t) => s + (t.direction === "credit" ? 1 : -1) * Number(t.amount), 0);
}

// The columns that make an asset worth `value`, kept the way it was entered.
export function withWorth(a: Pick<HandAsset, "units" | "price_per_unit" | "manual_value">, value: number) {
  const units = Number(a.units ?? 0);
  return a.manual_value != null || units <= 0
    ? { manual_value: value, price_per_unit: a.price_per_unit }
    : { manual_value: null, price_per_unit: value / units };
}
