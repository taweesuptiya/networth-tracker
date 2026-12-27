import type { MarriageProjectionConfig } from "./projection";

// Brings the Marriage plan back to what is really owned and owed. Pure
// functions; the import is for types only, so tests can load this file directly.

export type HouseholdNow = {
  month: string; // the plan starts here
  savings: number;
  condo_value: number;
  condo_loan: number;
  loan_annual: number | null; // 0.0245 is 2.45% a year
  other: number; // everything else owned, less every other debt
};

export function householdNow(
  month: string,
  held: { type: string; value: number }[],
  debts: { debt_type: string; balance: number; interest_rate: number | null }[]
): HouseholdNow {
  const worth = (pick: (type: string) => boolean) => held.filter((h) => pick(h.type)).reduce((s, h) => s + h.value, 0);
  const loans = debts.filter((d) => d.debt_type === "home_loan" && d.balance > 0);
  const loan = loans.reduce((s, d) => s + d.balance, 0);
  const otherDebt = debts.filter((d) => d.debt_type !== "home_loan").reduce((s, d) => s + d.balance, 0);
  const rated = loan > 0 && loans.every((d) => d.interest_rate != null);
  return {
    month,
    savings: worth((t) => t === "Cash"),
    condo_value: worth((t) => t === "House"),
    condo_loan: loan,
    loan_annual: rated ? loans.reduce((s, d) => s + (d.balance * d.interest_rate!) / 100, 0) / loan : null,
    other: worth((t) => t !== "Cash" && t !== "House") - otherDebt,
  };
}

export const worthNow = (n: HouseholdNow) => n.savings + n.condo_value - n.condo_loan + n.other;

// The same plan from now on. Income, spending and growth stay as they were.
export function fromToday(c: MarriageProjectionConfig, now: HouseholdNow): MarriageProjectionConfig {
  const growth = { ...c.growth };
  delete growth.loan_annual;
  if (now.loan_annual != null) growth.loan_annual = now.loan_annual;
  return {
    ...c,
    start_month: now.month,
    starting: {
      ...c.starting,
      savings: Math.round(now.savings),
      condo_value: Math.round(now.condo_value),
      condo_loan: Math.round(now.condo_loan),
      other: Math.round(now.other),
    },
    growth,
  };
}

// More than a tenth away from what is owned after debts. `planned` is the
// plan's figure for this month, or its start when it begins later.
export function outOfDate(planned: number, real: number): boolean {
  return Math.abs(planned - real) > Math.abs(real) * 0.1;
}
