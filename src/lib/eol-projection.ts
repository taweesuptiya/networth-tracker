export type EolRowInput = {
  year: number;
  event?: string;
  company?: string;
  monthlySalary: number;
  salaryGrowthPct: number;
  cashBonus: number;
  sharesVested: number;
  sharePrice: number;
  monthlyColOverride?: number;
};

export type EolSettings = {
  birthYear: number;
  startYear: number;
  endAge: number;
  startNW: number;
  startLiabilities: number;
  annualLiabPayment: number;
  returnRate: number;
  liabRate: number;
  defaultTaxRate: number;
  defaultMonthlyCoL: number;
  colGrowthRate: number;
  globalMonthlySalary: number;
  globalSalaryUpliftPct: number;
  sharePriceCurrency: string;
};

export type EolConfig = EolSettings & { rows: EolRowInput[] };

export type EolCalcRow = EolRowInput & {
  age: number;
  stockValue: number;
  activeIncome: number;
  passiveIncome: number;
  passivePct: number;
  totalIncome: number;
  tax: number;
  afterTax: number;
  annualCoL: number;
  liabBalance: number;
  liabInterest: number;
  savings: number;
  netWorth: number;
};

export const DEFAULT_EOL_SETTINGS: EolSettings = {
  birthYear: 1995,
  startYear: 2025,
  endAge: 75,
  startNW: 2_000_000,
  startLiabilities: 0,
  annualLiabPayment: 0,
  returnRate: 5,
  liabRate: 2.45,
  defaultTaxRate: 16,
  defaultMonthlyCoL: 60_000,
  colGrowthRate: 0,
  globalMonthlySalary: 0,
  globalSalaryUpliftPct: 5,
  sharePriceCurrency: "USD",
};

export function initRows(settings: EolSettings): EolRowInput[] {
  const rows: EolRowInput[] = [];
  for (let y = settings.startYear; y <= settings.startYear + (settings.endAge - (settings.startYear - settings.birthYear)); y++) {
    rows.push({
      year: y,
      monthlySalary: 0,
      salaryGrowthPct: 0,
      cashBonus: 0,
      sharesVested: 0,
      sharePrice: 0,
    });
  }
  return rows;
}

// Rate that turns one unit of the share price currency into the base currency.
// Only USD and THB are known (same as lib/money.ts); anything else is taken as is.
export function sharePriceFx(shareCurrency: string, baseCurrency: string, usdToThb: number): number {
  const from = (shareCurrency || baseCurrency).toUpperCase();
  const to = baseCurrency.toUpperCase();
  if (from === to) return 1;
  if (from === "USD" && to === "THB") return usdToThb;
  if (from === "THB" && to === "USD") return usdToThb > 0 ? 1 / usdToThb : 1;
  return 1;
}

// shareFx converts sharePrice (in sharePriceCurrency) into the base currency.
export function calculateEol(config: EolConfig, shareFx = 1): EolCalcRow[] {
  const { returnRate, liabRate, defaultTaxRate, defaultMonthlyCoL, colGrowthRate } = config;
  let nw = config.startNW;
  let liab = config.startLiabilities;
  const result: EolCalcRow[] = [];

  for (let i = 0; i < config.rows.length; i++) {
    const row = config.rows[i];
    const age = row.year - config.birthYear;

    const passive = nw * (returnRate / 100);
    const stockValue = row.sharesVested * row.sharePrice * shareFx;
    const active = row.monthlySalary * 12 + row.cashBonus + stockValue;
    const total = active + passive;
    const passivePct = total > 0 ? (passive / total) * 100 : 0;
    const tax = Math.max(0, total) * (defaultTaxRate / 100); // a loss earns no refund
    const afterTax = total - tax;

    const colGrowthMultiplier = Math.pow(1 + colGrowthRate / 100, i);
    const monthlyCoL = row.monthlyColOverride ?? defaultMonthlyCoL * colGrowthMultiplier;
    const annualCoL = monthlyCoL * 12;

    const liabInterest = liab * (liabRate / 100);
    const payment = Math.min(liab, config.annualLiabPayment);
    const newLiab = Math.max(0, liab - Math.max(0, payment - liabInterest));

    const savings = afterTax - annualCoL - liabInterest;
    nw = nw + savings;

    result.push({
      ...row,
      age,
      stockValue,
      activeIncome: active,
      passiveIncome: passive,
      passivePct,
      totalIncome: total,
      tax,
      afterTax,
      annualCoL,
      liabBalance: liab,
      liabInterest,
      savings,
      netWorth: nw,
    });

    liab = newLiab;
  }

  return result;
}

// The age from which returns, after tax, cover living costs every year to the
// end of the plan. Null when they never do.
export function freeAge(rows: EolCalcRow[], taxRate: number): number | null {
  let age: number | null = null;
  for (const r of rows) {
    if (r.passiveIncome * (1 - taxRate / 100) < r.annualCoL) age = null;
    else age ??= r.age;
  }
  return age;
}

// What the plan expects by today: part-way between its figures for the end of
// last year and the end of this one. Null when the plan doesn't cover this year.
export function plannedBy(rows: EolCalcRow[], startNW: number, today: string): number | null {
  const year = Number(today.slice(0, 4));
  const i = rows.findIndex((r) => r.year === year);
  if (i < 0) return null;
  const from = i > 0 ? rows[i - 1].netWorth : startNW;
  const day = (Date.parse(`${today}T00:00:00Z`) - Date.UTC(year, 0, 1)) / 86_400_000;
  const days = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  return from + (rows[i].netWorth - from) * (day / days);
}

// The last year a restarted plan leaves behind: whichever year end is nearer.
export const yearToLeave = (today: string) => Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) <= 6 ? 1 : 0);

export type OwedNow = {
  total: number; // every debt
  loan: number; // debts paid off over years, so not cards
  yearlyPayment: number;
  rate: number | null; // percent a year; null when a loan has no rate saved
};

export function owedNow(
  debts: { debt_type: string; balance: number; interest_rate: number | null; monthly_payment: number | null }[]
): OwedNow {
  const loans = debts.filter((d) => d.debt_type !== "credit_card" && Number(d.balance) > 0);
  const loan = loans.reduce((s, d) => s + Number(d.balance), 0);
  const rated = loan > 0 && loans.every((d) => d.interest_rate != null);
  return {
    total: debts.reduce((s, d) => s + Number(d.balance), 0),
    loan,
    yearlyPayment: loans.reduce((s, d) => s + Number(d.monthly_payment ?? 0) * 12, 0),
    rate: rated ? loans.reduce((s, d) => s + Number(d.balance) * Number(d.interest_rate), 0) / loan : null,
  };
}

// The same plan from the year after lastYear, starting with what is owned now after debts.
// Loans come from the debts on record; with none there, the plan keeps its own.
// Pay and living costs for each year stay as planned.
export function startFromToday(config: EolConfig, lastYear: number, worth: number, owed: OwedNow): EolConfig {
  const first = config.rows.findIndex((r) => r.year > lastYear);
  if (first < 0) return config;
  return {
    ...config,
    startYear: config.rows[first].year,
    startNW: Math.round(worth - owed.total),
    ...(owed.loan > 0 && {
      startLiabilities: Math.round(owed.loan),
      annualLiabPayment: Math.round(owed.yearlyPayment),
      liabRate: owed.rate == null ? config.liabRate : Math.round(owed.rate * 100) / 100,
    }),
    defaultMonthlyCoL: Math.round(config.defaultMonthlyCoL * Math.pow(1 + config.colGrowthRate / 100, first)),
    rows: config.rows.slice(first),
  };
}
