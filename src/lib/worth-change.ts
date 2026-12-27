// Why what you own changed from one month to the next: prices, money put in or
// taken out, cash, and things recorded for the first or last time. Pure
// functions with no imports.

export type OwnedAsset = { id: string; name: string; type: string };
export type MonthValue = {
  asset_id: string;
  month: string; // first day of the month
  units: number | null;
  price: number | null;
  value: number;
};
export type ChangeKind = "price" | "bought" | "cash" | "edited" | "new" | "gone";
export type AssetChange = { id: string; name: string; kind: ChangeKind; amount: number };
export type MonthChange = {
  month: string; // YYYY-MM
  from: string; // the month it is compared with
  start: number;
  end: number;
  totals: Record<ChangeKind, number>;
  changes: AssetChange[]; // biggest first
};

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.001);
// Units and a price that really make up the value, so the two can be told apart.
const priced = (r: MonthValue): r is MonthValue & { units: number; price: number } =>
  r.units != null && r.price != null && near(r.units * r.price, r.value);

function compare(asset: OwnedAsset, before: MonthValue | undefined, after: MonthValue | undefined) {
  if (!before && !after) return [];
  if (!before) return [["new", after!.value]] as [ChangeKind, number][];
  if (!after) return [["gone", -before.value]] as [ChangeKind, number][];
  const change = after.value - before.value;
  if (asset.type === "Cash") return [["cash", change]] as [ChangeKind, number][];
  if (!priced(before) || !priced(after)) return [["edited", change]] as [ChangeKind, number][];
  const price = before.units * (after.price - before.price);
  return [["price", price], ["bought", change - price]] as [ChangeKind, number][];
}

// One entry per recorded month after the first, newest first. Amounts are in
// the base currency: toBase converts one asset's amount.
export function worthChanges(
  assets: OwnedAsset[],
  values: MonthValue[],
  toBase: (amount: number, assetId: string) => number
): MonthChange[] {
  const owned = new Map(assets.map((a) => [a.id, a]));
  const months = new Map<string, Map<string, MonthValue>>();
  for (const v of values) {
    if (!owned.has(v.asset_id)) continue;
    const m = v.month.slice(0, 7);
    if (!months.has(m)) months.set(m, new Map());
    months.get(m)!.set(v.asset_id, v);
  }
  const order = [...months.keys()].sort();
  const total = (m: string) => [...months.get(m)!.values()].reduce((s, v) => s + toBase(v.value, v.asset_id), 0);

  return order
    .slice(1)
    .map((month, i) => {
      const from = order[i];
      const totals: MonthChange["totals"] = { price: 0, bought: 0, cash: 0, edited: 0, new: 0, gone: 0 };
      const changes: AssetChange[] = [];
      for (const a of assets) {
        for (const [kind, raw] of compare(a, months.get(from)!.get(a.id), months.get(month)!.get(a.id))) {
          const amount = toBase(raw, a.id);
          totals[kind] += amount;
          if (Math.abs(amount) >= 0.5) changes.push({ id: a.id, name: a.name, kind, amount });
        }
      }
      changes.sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount));
      return { month, from, start: total(from), end: total(month), totals, changes };
    })
    .reverse();
}

// Holdings whose latest record has no units and price: their value only moves
// when someone types a new one, so price moves go unseen.
export function typedByHand(assets: OwnedAsset[], values: MonthValue[], types: string[]): string[] {
  const latest = values.reduce((m, v) => (v.month > m ? v.month : m), "");
  const now = new Map(values.filter((v) => v.month === latest).map((v) => [v.asset_id, v]));
  return assets.filter((a) => types.includes(a.type) && now.has(a.id) && !priced(now.get(a.id)!)).map((a) => a.name);
}
