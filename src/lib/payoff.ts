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

export function yearsAndMonths(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [];
  if (y) parts.push(`${y} ${y === 1 ? "year" : "years"}`);
  if (m || !y) parts.push(`${m} ${m === 1 ? "month" : "months"}`);
  return parts.join(" ");
}
