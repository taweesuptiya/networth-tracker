// Changes a saved long-term plan to answer "what if". Each change is turned
// into ordinary plan rows, so both futures go through the same calculation.
// Pure functions, type-only imports, so tests can load this file directly.
import type { EolCalcRow, EolConfig } from "./eol-projection";

export type Change = {
  ret: number | null; // return on investments, percent a year
  rise: number | null; // pay rise, percent a year, from next year
  spend: number; // living costs, percent up or down
  extra: number; // more (or less) income a year, before tax
  stop: number | null; // age when pay stops
  cost: number; // a one-off cost
  costYear: number | null; // when it falls; next year if not given
  rate: number; // home loan rate, points up or down
};

export const NO_CHANGE: Change = { ret: null, rise: null, spend: 0, extra: 0, stop: null, cost: 0, costYear: null, rate: 0 };
export const KEYS = ["ret", "rise", "spend", "extra", "stop", "cost", "costYear", "rate"] as const;
const RANGE: Record<(typeof KEYS)[number], [number, number]> = {
  ret: [-10, 20],
  rise: [-20, 30],
  spend: [-90, 300],
  extra: [-1e8, 1e8],
  stop: [18, 100],
  cost: [0, 1e9],
  costYear: [2000, 2200],
  rate: [-10, 15],
};

// Reads one future from the address, such as a_ret=3. Anything unusable is ignored.
export function parseChange(params: Record<string, string | string[] | undefined>, prefix: string): Change {
  const out: Change = { ...NO_CHANGE };
  for (const key of KEYS) {
    const raw = params[`${prefix}_${key}`];
    if (typeof raw !== "string" || !raw.trim()) continue;
    const n = Number(raw);
    const [lo, hi] = RANGE[key];
    if (Number.isFinite(n)) out[key] = Math.min(hi, Math.max(lo, n));
  }
  return out;
}

const WORTH_SAYING = 10; // percent

// How far real spending is from the plan's living costs this year, as the percent
// the form takes. Null when they are close, or either is missing.
export function costGap(plan: EolConfig, thisYear: number, realPerMonth: number | null): { planned: number; percent: number } | null {
  const i = plan.rows.findIndex((r) => r.year === thisYear);
  if (i < 0 || !realPerMonth) return null;
  const planned = plan.rows[i].monthlyColOverride ?? plan.defaultMonthlyCoL * Math.pow(1 + plan.colGrowthRate / 100, i);
  if (planned <= 0) return null;
  const percent = Math.round((realPerMonth / planned - 1) * 100);
  return Math.abs(percent) > WORTH_SAYING ? { planned, percent } : null;
}

export const isChanged = (c: Change) =>
  c.ret != null || c.rise != null || c.stop != null || c.spend !== 0 || c.extra !== 0 || c.cost > 0 || c.rate !== 0;

// loan: what a change in the loan rate adds to the payments each year, and the last year of them.
export function applyChange(
  plan: EolConfig,
  change: Change,
  thisYear: number,
  loan: { extraPerYear: number; lastYear: number } | null
): EolConfig {
  const base = plan.rows.find((r) => r.year === thisYear) ?? plan.rows[0];
  const costYear = change.costYear ?? thisYear + 1;
  const rows = plan.rows.map((r, i) => {
    if (r.year <= thisYear) return r;
    const row = { ...r };
    if (change.rise != null) row.monthlySalary = base.monthlySalary * Math.pow(1 + change.rise / 100, r.year - thisYear);
    row.cashBonus += change.extra;
    if (change.stop != null && r.year - plan.birthYear >= change.stop) {
      row.monthlySalary = 0;
      row.cashBonus = 0;
      row.sharesVested = 0;
    }
    const usual = r.monthlyColOverride ?? plan.defaultMonthlyCoL * Math.pow(1 + plan.colGrowthRate / 100, i);
    let yearly = usual * 12 * (1 + change.spend / 100);
    if (r.year === costYear) yearly += change.cost;
    if (loan && r.year <= loan.lastYear) yearly += loan.extraPerYear;
    row.monthlyColOverride = yearly / 12;
    return row;
  });
  return { ...plan, rows };
}

// The return applies only from next year, so the years already past stay the same.
// gap: what is really owned less what the plan expects by now. The years ahead
// then start from the real figure; pass the plan through applyChange first, which
// fixes each year's living costs.
export function runPlan(
  plan: EolConfig,
  change: Change,
  thisYear: number,
  calculate: (config: EolConfig) => EolCalcRow[],
  gap = 0
): EolCalcRow[] {
  if (change.ret == null && gap === 0) return calculate(plan);
  const past = calculate({ ...plan, rows: plan.rows.filter((r) => r.year <= thisYear) });
  const end = past[past.length - 1];
  const last = end && { ...end, netWorth: end.netWorth + gap };
  if (last) past[past.length - 1] = last;
  const later = plan.rows.filter((r) => r.year > thisYear);
  if (later.length === 0) return past;
  const future = calculate({
    ...plan,
    startNW: last ? last.netWorth : plan.startNW,
    // What is left of any loan in the plan after this year's payment.
    startLiabilities: last
      ? Math.max(0, last.liabBalance - Math.max(0, Math.min(last.liabBalance, plan.annualLiabPayment) - last.liabInterest))
      : plan.startLiabilities,
    returnRate: change.ret ?? plan.returnRate,
    rows: later,
  });
  return [...past, ...future];
}

export type Outcome = {
  at: { age: number; netWorth: number | null }[];
  freeAge: number | null; // returns after tax cover living costs from here on
  brokeAge: number | null; // money runs out
};

export function outcome(rows: EolCalcRow[], ages: number[], taxRate: number, thisYear: number): Outcome {
  const ahead = rows.filter((r) => r.year > thisYear);
  let freeAge: number | null = null;
  for (const r of ahead) {
    const covers = r.passiveIncome * (1 - taxRate / 100) >= r.annualCoL;
    if (!covers) freeAge = null;
    else if (freeAge == null) freeAge = r.age;
  }
  return {
    at: ages.map((age) => ({ age, netWorth: rows.find((r) => r.age === age)?.netWorth ?? null })),
    freeAge,
    brokeAge: ahead.find((r) => r.netWorth < 0)?.age ?? null,
  };
}
