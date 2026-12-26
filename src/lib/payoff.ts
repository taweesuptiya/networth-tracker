// How long a home loan takes to clear, and what changes it. Interest is worked
// out monthly at a rate that stays the same, so results are estimates.

export type Payoff = {
  months: number;
  interest: number;
  /** Month of the last payment, YYYY-MM. */
  endMonth: string;
};

const cents = (n: number) => Math.round(n * 100) / 100;

/** 100 years: past this, the payment is as good as never clearing the loan. */
const MAX_MONTHS = 1200;

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Month of the next payment: the saved due date, or the month after the balance if that is stale. */
export function firstPaymentMonth(balanceAsOf: string, nextDue: string | null): string {
  if (nextDue && nextDue > balanceAsOf) return nextDue.slice(0, 7);
  return addMonths(balanceAsOf.slice(0, 7), 1);
}

/** Null when the payment would not clear the loan within 100 years. `once` comes off the balance before the first payment. */
export function payoff({
  balance,
  rate,
  payment,
  firstMonth,
  once = 0,
}: {
  balance: number;
  rate: number;
  payment: number;
  firstMonth: string;
  once?: number;
}): Payoff | null {
  let left = cents(Math.max(balance - once, 0));
  let interest = 0;
  let months = 0;
  while (left > 0) {
    const charge = cents((left * rate) / 100 / 12);
    if (payment <= charge || months >= MAX_MONTHS) return null;
    interest += charge;
    left = cents(Math.max(left + charge - payment, 0));
    months += 1;
  }
  return {
    months,
    interest: cents(interest),
    endMonth: addMonths(firstMonth, Math.max(months - 1, 0)),
  };
}

/** Level monthly payment that clears the balance in the given number of months. */
export function paymentFor(balance: number, rate: number, months: number): number | null {
  if (months <= 0) return null;
  const r = rate / 100 / 12;
  if (r === 0) return balance / months;
  return (balance * r) / (1 - Math.pow(1 + r, -months));
}

/** Highest yearly rate at which the payment still covers a month's interest. */
export function breakEvenRate(balance: number, payment: number): number | null {
  return balance > 0 ? (payment * 12 * 100) / balance : null;
}

export type Offer = {
  stay: number; // interest paid over the period at the rate you have
  move: number; // and at the rate offered
  net: number; // what moving keeps, after its costs; below zero it loses
  /** Months until the lower interest has paid back the costs. Null when it doesn't in time. */
  paidBackIn: number | null;
  /** Rates at which the payment doesn't cover the interest, so the loan grows. */
  growsAt: number[];
};

/** Compares two rates over the same months and the same payment. */
export function compareOffer({
  balance,
  payment,
  stayRate,
  offerRate,
  costs,
  months,
}: {
  balance: number;
  payment: number;
  stayRate: number;
  offerRate: number;
  costs: number;
  months: number;
}): Offer {
  const left = [balance, balance];
  const paid = [0, 0];
  let paidBackIn: number | null = null;
  const growsAt = [stayRate, offerRate].filter((rate) => payment < cents((balance * rate) / 100 / 12));
  for (let m = 1; m <= months; m += 1) {
    for (const [i, rate] of [stayRate, offerRate].entries()) {
      const charge = cents((left[i] * rate) / 100 / 12);
      paid[i] += charge;
      left[i] = cents(Math.max(left[i] + charge - payment, 0));
    }
    if (paidBackIn == null && paid[0] > paid[1] && paid[0] - paid[1] >= costs) paidBackIn = m;
  }
  return { stay: cents(paid[0]), move: cents(paid[1]), net: cents(paid[0] - paid[1] - costs), paidBackIn, growsAt };
}

/** The highest offered rate, to 0.01, at which moving doesn't lose money. Null when none does. */
export function worthMovingBelow(input: Omit<Parameters<typeof compareOffer>[0], "offerRate">): number | null {
  for (let r = Math.floor(input.stayRate * 100); r >= 0; r -= 1) {
    if (compareOffer({ ...input, offerRate: r / 100 }).net >= 0) return r / 100;
  }
  return null;
}

/** Reads a typed number between two limits, commas allowed. Null for anything else. */
export function readNumber(text: string | undefined, min: number, max: number): number | null {
  const clean = (text ?? "").replace(/[,\s%]/g, "");
  const n = Number(clean);
  return clean !== "" && Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function yearsAndMonths(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [];
  if (y) parts.push(`${y} ${y === 1 ? "year" : "years"}`);
  if (m || !y) parts.push(`${m} ${m === 1 ? "month" : "months"}`);
  return parts.join(" ");
}
