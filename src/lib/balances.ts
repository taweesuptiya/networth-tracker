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
  symbol?: string | null;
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

// A saved plan that pays into a provident fund, while no such fund is among the
// workspace's assets: it is either missing from net worth or not real.
export const PENSION_NAME = "Provident fund";
const isPension = (a: { type: string; name: string }) => a.type === "Fund" && /\bpvd\b|provident/i.test(a.name);
type PlanConfig = {
  kind?: string;
  income?: { salary_monthly?: number };
  deductions?: { provident_pct?: number; employer_match_pct?: number };
};
export function missingPension(
  plans: { workspace_id: string; config: unknown }[],
  assets: { workspace_id: string; type: string; name: string }[]
): { workspaceId: string; monthly: number } | null {
  for (const p of plans) {
    const c = p.config as PlanConfig | null;
    const share = Number(c?.deductions?.provident_pct ?? 0) + Number(c?.deductions?.employer_match_pct ?? 0);
    const monthly = Math.round(Number(c?.income?.salary_monthly ?? 0) * share);
    if (c?.kind === "marriage" || !(monthly > 0)) continue;
    if (!assets.some((a) => a.workspace_id === p.workspace_id && isPension(a))) return { workspaceId: p.workspace_id, monthly };
  }
  return null;
}

// Pay that fell by the same amount the plan puts into a provident fund has
// probably not fallen: the money now goes into the fund. Only while none is saved.
export type PensionSign = { own: number; since: string; payments: number };
const SAME_SHARE = 0.02;
export function pensionSign(
  plans: { workspace_id: string; config: unknown }[],
  assets: { workspace_id: string; type: string; name: string }[],
  pay: { change: { now: number; before: number; since: string } | null; months: { month: string; pay: number }[] }
): PensionSign | null {
  const missing = missingPension(plans, assets);
  const change = pay.change;
  if (!missing || !change) return null;
  const c = plans.find((p) => p.workspace_id === missing.workspaceId && (p.config as PlanConfig | null)?.kind !== "marriage")?.config as PlanConfig;
  const own = Number(c.income?.salary_monthly ?? 0) * Number(c.deductions?.provident_pct ?? 0);
  const fell = change.before - change.now;
  if (!(own > 0) || Math.abs(fell - own) > own * SAME_SHARE) return null;
  return { own: Math.round(fell), since: change.since, payments: pay.months.filter((m) => m.month >= change.since && m.pay > 0).length };
}

// A fund with a code but no units: once the units are known, its price can
// update by itself.
export const needsUnits = (a: HandAsset) =>
  a.type === "Fund" && a.price_source === "manual" && !!a.symbol?.trim() && a.manual_value != null && a.currency === "THB";

// Why these units can't be right for what the fund is worth now, or null.
export const UNITS_OFF_BY = 0.2;
export function unitsProblem(shown: number, units: number, price: number): string | null {
  if (!Number.isFinite(units) || units <= 0) return "Enter the number of units, more than zero.";
  const value = units * price;
  if (shown > 0 && Math.abs(value - shown) > shown * UNITS_OFF_BY) {
    const show = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return `${show(units)} units at ${price} is ${show(value)}, but ${show(shown)} is saved. Check the units on the fund's confirmation.`;
  }
  return null;
}

// The columns that make an asset worth `value`, kept the way it was entered.
export function withWorth(a: Pick<HandAsset, "units" | "price_per_unit" | "manual_value">, value: number) {
  const units = Number(a.units ?? 0);
  return a.manual_value != null || units <= 0
    ? { manual_value: value, price_per_unit: a.price_per_unit }
    : { manual_value: null, price_per_unit: value / units };
}
