// What moved the investments this year: money added (units bought or sold) or
// prices. Pure functions with no imports, so tests can load this file directly.

export type Holding = {
  id: string;
  workspace_id: string;
  name: string;
  type: string;
  units: number | null;
  price_per_unit: number | null;
  manual_value: number | null;
  currency: string;
  cost_basis: number | null;
};
export type HoldingSnapshot = {
  asset_id: string;
  month: string; // YYYY-MM-DD, first of the month; the value is from that month
  units: number | null;
  price: number | null;
  value: number;
};

export const INVESTMENT_TYPES = ["Fund", "Stock"];

export type HoldingMove = {
  id: string;
  workspaceId: string;
  name: string;
  firstMonth: string; // YYYY-MM the year's records start
  start: number;
  added: number; // firstRecorded plus units bought, less sold
  firstRecorded: number; // worth when first recorded, if that was after the start
  priceChange: number;
  now: number;
  priceReturn: number | null; // the unit price itself, in percent
  cost: number | null;
  gain: number | null; // now less cost
};

export type InvestmentSummary = {
  startMonth: string | null; // earliest month recorded this year
  holdings: HoldingMove[]; // biggest price move first
  start: number;
  added: number;
  firstRecorded: number;
  priceChange: number;
  now: number;
  cost: number | null; // holdings with a cost only; null when none has one
  gain: number | null;
  noCost: string[]; // names left out of cost and gain
};

type Point = { month: string; units: number | null; price: number | null; value: number };
const num = (v: number | null) => (v == null ? null : Number(v));

// The year of the last full month: in January there is none yet this year, so
// the page looks back at the year just finished.
export function reviewYear(today: string): string {
  const year = Number(today.slice(0, 4));
  return String(today.slice(5, 7) === "01" ? year - 1 : year);
}

export function summarizeInvestments(input: {
  assets: Holding[];
  snapshots: HoldingSnapshot[];
  today: string; // YYYY-MM-DD
  toBase: (amount: number, asset: Holding) => number;
}): InvestmentSummary {
  const { assets, snapshots, today, toBase } = input;
  const thisMonth = today.slice(0, 7);
  const investments = assets.filter((a) => INVESTMENT_TYPES.includes(a.type));

  const points = new Map<string, Point[]>();
  for (const a of investments) {
    const past = snapshots
      .filter((s) => s.asset_id === a.id)
      .map((s) => ({ month: String(s.month).slice(0, 7), units: num(s.units), price: num(s.price), value: Number(s.value) }))
      // This month's snapshot is older than the asset's own price.
      .filter((p) => p.month.slice(0, 4) === reviewYear(today) && p.month < thisMonth)
      .sort((x, y) => x.month.localeCompare(y.month));
    const units = num(a.units);
    const price = num(a.price_per_unit);
    const manual = num(a.manual_value);
    points.set(a.id, [
      ...past,
      manual != null
        ? { month: thisMonth, units: null, price: null, value: manual }
        : { month: thisMonth, units, price, value: (units ?? 0) * (price ?? 0) },
    ]);
  }
  const startMonth = Array.from(points.values(), (p) => p[0].month).sort()[0] ?? null;

  const holdings = investments.map((a): HoldingMove => {
    const p = points.get(a.id)!;
    const first = p[0];
    const last = p[p.length - 1];
    // First recorded after the others: all of it arrived then.
    const start = first.month === startMonth ? first.value : 0;
    let added = first.value - start;
    let priceChange = 0;
    for (let i = 1; i < p.length; i++) {
      const [from, to] = [p[i - 1], p[i]];
      if (from.units != null && to.units != null && from.price != null && to.price != null) {
        added += (to.units - from.units) * to.price;
        priceChange += from.units * (to.price - from.price);
      } else {
        // A typed-in value can't be split: count it as price.
        priceChange += to.value - from.value;
      }
    }
    const cost = a.cost_basis == null ? null : toBase(Number(a.cost_basis), a);
    const now = toBase(last.value, a);
    return {
      id: a.id,
      workspaceId: a.workspace_id,
      name: a.name,
      firstMonth: first.month,
      start: toBase(start, a),
      added: toBase(added, a),
      firstRecorded: toBase(first.value - start, a),
      priceChange: toBase(priceChange, a),
      now,
      priceReturn:
        p.length > 1 && first.price != null && first.price > 0 && last.price != null
          ? (last.price / first.price - 1) * 100
          : null,
      cost,
      gain: cost == null ? null : now - cost,
    };
  });
  holdings.sort((x, y) => Math.abs(y.priceChange) - Math.abs(x.priceChange) || y.now - x.now);

  const hasCost = holdings.some((h) => h.cost != null);
  const sum = (pick: (h: HoldingMove) => number) => holdings.reduce((s, h) => s + pick(h), 0);
  return {
    startMonth,
    holdings,
    start: sum((h) => h.start),
    added: sum((h) => h.added),
    firstRecorded: sum((h) => h.firstRecorded),
    priceChange: sum((h) => h.priceChange),
    now: sum((h) => h.now),
    cost: hasCost ? sum((h) => h.cost ?? 0) : null,
    gain: hasCost ? sum((h) => h.gain ?? 0) : null,
    noCost: holdings.filter((h) => h.cost == null).map((h) => h.name),
  };
}
