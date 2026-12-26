// Tax-saving funds bought in one year, against the yearly limits.
// Purchases are read from saved fund orders. Some orders don't name the fund,
// so holdings that first appear in the year give a second, less certain figure.

export type TaxGroup = "esg" | "retirement";

export type Purchase = { id: string; occurred_at: string; amount: number; description: string | null };

export type FundHolding = {
  id: string;
  name: string;
  cost_basis: number | null;
  /** First month with a saved value, YYYY-MM. Null when none is saved. */
  firstMonth: string | null;
};

/** Fixed baht limits. Each is also held to 30% of taxable income. */
const LIMITS: Record<number, Record<TaxGroup, number>> = {
  2024: { esg: 300_000, retirement: 500_000 },
  2025: { esg: 300_000, retirement: 500_000 },
  2026: { esg: 300_000, retirement: 500_000 },
  // The higher Thai ESG limit was for units bought in 2024 to 2026. Checked 27 Dec 2026.
  2027: { esg: 100_000, retirement: 500_000 },
};

export function limitFor(year: number, group: TaxGroup): number | null {
  return LIMITS[year]?.[group] ?? null;
}

/** Thai ESG and RMF still earn a deduction. SSF stopped after 2024, so it only counts there. */
export function taxGroup(text: string | null, year: number): TaxGroup | null {
  const t = (text ?? "").toUpperCase();
  if (/THAI\s*ESG(?!X)/.test(t)) return "esg";
  if (/RMF/.test(t)) return "retirement";
  if (/SSF/.test(t) && year <= 2024) return "retirement";
  return null;
}

const squash = (s: string | null) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function summarizeTaxFunds({
  purchases,
  holdings,
  year,
  firstSavedMonth,
}: {
  purchases: Purchase[];
  holdings: FundHolding[];
  year: number;
  /** Earliest month with any saved value: a holding seen then may be older. */
  firstSavedMonth: string | null;
}) {
  const mine = purchases.filter((p) => p.occurred_at.startsWith(String(year)));
  const rows = mine
    .map((p) => ({ ...p, amount: Number(p.amount), group: taxGroup(p.description, year) }))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

  const unnamed = rows.filter(
    (r) => !r.group && !holdings.some((h) => squash(r.description).includes(squash(h.name)))
  );
  let spare = unnamed.reduce((sum, r) => sum + r.amount, 0);
  const unnamedTotal = spare;

  // A fund first seen this year was bought this year, so any cost its named
  // orders don't explain came from an order that didn't name it.
  const likely: { name: string; group: TaxGroup; amount: number }[] = [];
  for (const h of [...holdings].sort((a, b) => a.name.localeCompare(b.name))) {
    const group = taxGroup(h.name, year);
    const isNew =
      h.firstMonth != null &&
      h.firstMonth.startsWith(String(year)) &&
      firstSavedMonth != null &&
      h.firstMonth > firstSavedMonth;
    if (!group || !isNew || h.cost_basis == null) continue;
    const named = rows
      .filter((r) => squash(r.description).includes(squash(h.name)))
      .reduce((sum, r) => sum + r.amount, 0);
    const amount = Math.min(Math.max(Number(h.cost_basis) - named, 0), spare);
    if (amount < 1) continue;
    spare -= amount;
    likely.push({ name: h.name, group, amount });
  }

  const groups = (["esg", "retirement"] as const).map((group) => {
    const named = rows.filter((r) => r.group === group).reduce((sum, r) => sum + r.amount, 0);
    const maybe = likely.filter((l) => l.group === group).reduce((sum, l) => sum + l.amount, 0);
    const limit = limitFor(year, group);
    return {
      group,
      named,
      maybe,
      limit,
      left: limit == null ? null : Math.max(limit - named - maybe, 0),
    };
  });

  return { rows, groups, likely, unnamedTotal, unexplained: spare };
}
