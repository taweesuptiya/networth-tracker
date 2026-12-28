// How quickly each holding could be turned into cash. Pure functions with no
// imports, so tests can load this file directly.

export type Speed = "now" | "days" | "locked" | "slow" | "owed";
export type Holding = {
  id: string;
  name: string;
  type: string;
  value: number; // in the base currency
  loan: number; // what is still owed against it
  typed: boolean; // its value was typed in, not priced
};
export type Tier = { speed: Speed; holdings: Holding[]; total: number };

const ORDER: Speed[] = ["now", "days", "locked", "slow", "owed"];
// Thai tax funds and provident funds can cost their tax benefit if sold early.
// Fund codes run words together (KFUSSSF, ES-GINNORMF), so no word breaks here.
const TAX_FUND = /RMF|SSF|ESG|PVD|PROVIDENT/i;
const OWED = /\b(debt|loan|owes?|owed|lent|iou)\b/i;

export function speedOf(h: Pick<Holding, "type" | "name">): Speed {
  if (h.type === "Cash") return "now";
  if (h.type === "Fund" && TAX_FUND.test(h.name)) return "locked";
  if (h.type === "Stock" || h.type === "Fund" || h.type === "Crypto") return "days";
  return h.type === "Other" && OWED.test(h.name) ? "owed" : "slow";
}

const net = (h: Holding) => h.value - h.loan;

export function groupBySpeed(holdings: Holding[]): Tier[] {
  return ORDER.map((speed) => {
    const list = holdings.filter((h) => speedOf(h) === speed && h.value !== 0).sort((a, b) => net(b) - net(a));
    return { speed, holdings: list, total: list.reduce((s, h) => s + net(h), 0) };
  });
}

// Where an amount could come from, quickest first. Only cash and holdings that
// sell in days are used, the guessed line last; `short` is what those can't cover.
export function coverFrom(tiers: Tier[], need: number): { cash: number; sell: number; guess: number; short: number } {
  const total = (speed: Speed) => Math.max(0, tiers.find((t) => t.speed === speed)?.total ?? 0);
  const line = guessedLine(tiers);
  const unsure = line ? net(line) : 0;
  const cash = Math.min(need, total("now"));
  const sell = Math.min(need - cash, Math.max(0, total("days") - unsure));
  const guess = Math.min(need - cash - sell, unsure);
  return { cash, sell, guess, short: need - cash - sell - guess };
}

// One typed line that makes up most of what sells in days. Nobody can tell from
// one line what is in it, so it is kept out of the headline and named beside it.
export function guessedLine(tiers: Tier[]): Holding | null {
  const days = tiers.find((t) => t.speed === "days");
  return days?.holdings.find((h) => h.typed && days.total > 0 && net(h) > days.total / 2) ?? null;
}

// Reads "500,000" or "500000". Null for anything that isn't an amount.
export function readAmount(text: string | undefined): number | null {
  const n = Number((text ?? "").replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n > 0 && n < 1e12 ? n : null;
}
