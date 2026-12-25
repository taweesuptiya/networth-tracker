// Spending grouped by the place it went to. Statements write one shop several
// ways, so names are cut down to their first meaningful words. Pure functions
// with no imports, so tests can load this file directly.

export type PlaceTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  category: string | null;
};

export type Place = {
  key: string;
  name: string;
  category: string | null; // the one most of its money is filed under
  visits: number;
  total: number;
  average: number;
  last: string;
};
export type PlacesSummary = {
  places: Place[]; // most money first
  total: number; // spent at places
  visits: number;
  notPlaces: { count: number; total: number }; // people, transfers, bills
  savedTwice: number; // charges saved in two workspaces, counted once
};

export const SAME_CHARGE_WITHIN_DAYS = 3;

// Bank wording that says how money moved, not where it was spent.
const NOT_A_PLACE = /^(to|from|transfer|payment|pay bill|pay for|cash withdrawal|krungthai home loan)\b/i;
// Payment companies, web address parts and the home city.
const FILLER = new Set(["www", "com", "co", "ltd", "th", "tha", "bkk", "bangkok", "omise", "lpe", "vnpay", "the", "paid", "for", "linepay", "scb"]);
// One company, many kinds of description after its name.
const BRANDS = ["grab", "agoda", "apple", "shopee", "lazada"];

export function placeWords(description: string | null): string[] {
  const raw = (description ?? "").trim();
  if (!raw || NOT_A_PLACE.test(raw)) return [];
  // "Paid for LinePay(shop)" names the shop inside; elsewhere brackets add a branch.
  const inner = /^paid for [^(]*\(([^)]+)/i.exec(raw);
  const text = (inner ? inner[1] : raw.replace(/\(.*/, "")).toLowerCase();
  const words = (text.match(/[\p{L}\p{M}]+/gu) ?? []).filter((w) => !FILLER.has(w));
  const brand = BRANDS.find((b) => words[0]?.startsWith(b));
  return brand ? [brand] : words.slice(0, 2);
}

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);
const title = (words: string[]) => words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

export function summarizePlaces(transactions: PlaceTx[]): PlacesSummary {
  const groups = new Map<string, { words: string[]; rows: PlaceTx[] }>();
  const notPlaces = { count: 0, total: 0 };
  for (const t of transactions) {
    const words = placeWords(t.description);
    if (words.length === 0) {
      notPlaces.count += 1;
      notPlaces.total += Number(t.amount);
      continue;
    }
    const key = words.join("");
    const g = groups.get(key) ?? { words, rows: [] };
    g.rows.push(t);
    groups.set(key, g);
  }
  // "Giglio Trattoria" joins "Giglio" when the shorter name is also used alone.
  for (const [key, g] of [...groups]) {
    const parent = groups.get(g.words[0]);
    if (g.words.length > 1 && g.words[0].length >= 4 && parent && parent !== g) {
      parent.rows.push(...g.rows);
      groups.delete(key);
    }
  }

  let savedTwice = 0;
  const places = Array.from(groups, ([key, g]): Place => {
    const rows = [...g.rows].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id));
    const kept: PlaceTx[] = [];
    const paired = new Set<string>();
    for (const t of rows) {
      const twin = kept.find(
        (k) =>
          !paired.has(k.id) &&
          k.workspace_id !== t.workspace_id &&
          Number(k.amount) === Number(t.amount) &&
          dayNumber(t.occurred_at) - dayNumber(k.occurred_at) <= SAME_CHARGE_WITHIN_DAYS
      );
      if (twin) {
        paired.add(twin.id);
        savedTwice += 1;
      } else kept.push(t);
    }
    const byCategory = new Map<string, number>();
    for (const t of kept) {
      const c = t.category?.trim();
      if (c) byCategory.set(c, (byCategory.get(c) ?? 0) + Number(t.amount));
    }
    const total = kept.reduce((s, t) => s + Number(t.amount), 0);
    return {
      key,
      name: title(g.words),
      category: [...byCategory].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      visits: kept.length,
      total,
      average: total / kept.length,
      last: kept[kept.length - 1].occurred_at,
    };
  }).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));

  return {
    places,
    total: places.reduce((s, p) => s + p.total, 0),
    visits: places.reduce((s, p) => s + p.visits, 0),
    notPlaces,
    savedTwice,
  };
}
