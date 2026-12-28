// Puts the fixes found across the app in one order: what's urgent first, by the
// days left, then what moves the numbers most. Pure functions with no imports, so tests can
// load this file directly.

export type Todo = {
  id: string;
  title: string;
  why: string;
  amount: number | null; // money the fix affects, when known
  urgent: boolean;
  days?: number; // days left for an urgent one, below zero when late
  href: string;
  action: string;
};

export type Findings = {
  bills: { name: string; days: number; left: number; overstated: number }[]; // unpaid, or paid but still counted as debt
  review: { questions: number; rows: number; total: number };
  twice: { charges: number; total: number };
  unsorted: { rows: number; total: number }; // ready to sort, not already in the review queue
  noAccount: { rows: number; months: number }; // months: gaps these rows may fill
  statements: { cardMonths: number; quietMonths: number }; // without the gaps those rows may fill
  leftOver: number; // statements unlocked from Gmail but never checked against the records
  // A provident fund the plan pays into (monthly) but the assets don't have.
  // sign: pay fell by the plan's own share, so there probably is one.
  pension: { monthly: number; sign: { own: number; since: string; payments: number } | null } | null;
  oldValues: string[]; // names of holdings whose value was typed in long ago
  loans: { payments: number; total: number }; // money in that may be a loan
  income: { payments: number; total: number }; // counted as income, but may be a refund or payback
  rules: number; // import rules worth adding
  cashOut: { date: string; days: number; short: number; from: string | null } | null; // when cash would run out at the usual pace; from: the day of an old balance
  // December only. `deadline` is the sentence that says how long is left.
  // `guessed` is the part of `bought` whose order didn't name the fund; `unnamed` could be any fund and isn't in `bought`.
  taxFunds: {
    year: number;
    daysLeft: number;
    deadline: string;
    groups: { name: string; bought: number; guessed: number; limit: number | null }[];
    unnamed: number;
  } | null;
};

export const BILL_SOON_DAYS = 7;
export const TAX_SOON_DAYS = 14; // funds can stop taking orders before the year ends
const full = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const list = (names: string[]) =>
  names.length <= 3 ? names.join(names.length === 2 ? " and " : ", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;

const longMonth = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export function buildTodos(f: Findings): Todo[] {
  const todos: Todo[] = [];
  // Mostly paid bills and bills still to pay are separate jobs, so what is left
  // of one never mixes with the other.
  const soon = (b: Findings["bills"][number]) => b.left >= 1 && b.days <= BILL_SOON_DAYS;
  const settled = f.bills.filter((b) => b.overstated > 0 && (b.overstated > b.left || !soon(b)));
  const owed = f.bills.filter((b) => soon(b) && !settled.includes(b));
  if (settled.length > 0) {
    const paid = settled.reduce((s, b) => s + b.overstated, 0);
    const rest = settled.filter(soon);
    const left = rest.reduce((s, b) => s + b.left, 0);
    todos.push({
      id: "paid-bills",
      title: "Mark a paid bill as paid",
      why:
        left > 0
          ? `${list(settled.map((b) => b.name))}: ${full(paid)} looks paid, but still counts as debt. Check the last ${full(left)} too${rest.some((b) => b.days < 0) ? ", which may be late" : ""}.`
          : `${list(settled.map((b) => b.name))}: paid, but still counted as debt, so your net worth looks too low.`,
      amount: paid,
      urgent: left > 0,
      ...(left > 0 && { days: Math.min(...rest.map((b) => b.days)) }),
      href: "/bills",
      action: left > 0 ? "Fix it" : "Mark it paid",
    });
  }
  if (owed.length > 0)
    todos.push({
      id: "bills",
      title: owed.some((b) => b.days < 0) ? "Check a bill that may be late" : "Pay a bill due soon",
      why:
        `${list(owed.map((b) => b.name))}: no full payment is saved yet.` +
        (owed.some((b) => b.overstated > 0) ? " Some was paid but still counts as debt." : ""),
      amount: owed.reduce((s, b) => s + b.left, 0),
      urgent: true,
      days: Math.min(...owed.map((b) => b.days)),
      href: "/bills",
      action: "Check it",
    });
  if (f.review.rows > 0)
    todos.push({
      id: "review",
      title: `Answer ${count(f.review.questions, "question")}`,
      why: `The tracker wasn't sure about ${count(f.review.rows, "row")}.`,
      amount: f.review.total,
      urgent: false,
      href: "/questions",
      action: "Answer them",
    });
  if (f.twice.charges > 0)
    todos.push({
      id: "twice",
      title: `Fix ${count(f.twice.charges, "charge")} saved twice`,
      why: "They are in both workspaces, so household spending looks too high.",
      amount: f.twice.total,
      urgent: false,
      href: "/saved-twice",
      action: "Choose which to keep",
    });
  if (f.unsorted.rows > 0)
    todos.push({
      id: "unsorted",
      title: `Sort ${count(f.unsorted.rows, "row")} with no category`,
      why: "They count in your totals, but not under any kind of spending or income.",
      amount: f.unsorted.total,
      urgent: false,
      href: "/unsorted",
      action: "Sort them",
    });
  // Comes before uploading: a statement for rows already saved would add them twice.
  if (f.noAccount.rows > 0)
    todos.push({
      id: "no-account",
      title: `Put ${count(f.noAccount.rows, "row")} in ${f.noAccount.rows === 1 ? "its account" : "their accounts"}`,
      why:
        f.noAccount.months > 0
          ? `Do this before uploading old statements. ${count(f.noAccount.months, "month")} that ${f.noAccount.months === 1 ? "looks" : "look"} missing may already be here, and could be saved twice.`
          : "They don't say which card or bank account they came from.",
      amount: null,
      urgent: false,
      href: "/no-account",
      action: "Place them",
    });
  const { cardMonths, quietMonths } = f.statements;
  if (cardMonths + quietMonths > 0)
    todos.push({
      id: "statements",
      title: "Upload missing statements",
      why: [
        cardMonths > 0 && `${count(cardMonths, "card month")} with a bill paid but no purchases saved`,
        quietMonths > 0 && `${count(quietMonths, "month")} with nothing saved for an account`,
      ]
        .filter(Boolean)
        .join(", and ")
        .concat("."),
      amount: null,
      urgent: false,
      href: "/coverage",
      action: "See which",
    });
  if (f.leftOver > 0)
    todos.push({
      id: "left-over",
      title: `Check ${count(f.leftOver, "unlocked statement")}`,
      why: `${f.leftOver === 1 ? "It was" : "They were"} opened from Gmail, but never checked against your records, so transactions may be missing.`,
      amount: null,
      urgent: false,
      href: "/statements",
      action: "Check them",
    });
  if (f.pension != null)
    todos.push({
      id: "pension",
      title: "Add your provident fund",
      why: f.pension.sign
        ? `Your pay fell by ${full(f.pension.sign.own)} a month in ${longMonth(f.pension.sign.since)}, the same as your plan puts into one, so you probably have it. Your part so far is about ${full(f.pension.sign.own * f.pension.sign.payments)}, plus anything your employer adds. None of it is in your net worth.`
        : `Your plan pays ${full(f.pension.monthly)} a month into one, but none is saved in your assets. If you have one, your net worth is too low by its whole balance.`,
      amount: f.pension.sign ? f.pension.sign.own * f.pension.sign.payments : null,
      urgent: false,
      href: "/balances",
      action: "Add it",
    });
  if (f.oldValues.length > 0)
    todos.push({
      id: "values",
      title: "Update values you typed in",
      why: `${list(f.oldValues)} ${f.oldValues.length === 1 ? "hasn't" : "haven't"} changed in a while.`,
      amount: null,
      urgent: false,
      href: "/balances",
      action: "Check them",
    });
  if (f.loans.payments > 0)
    todos.push({
      id: "loans",
      title: `Say what ${count(f.loans.payments, "large payment")} from someone ${f.loans.payments === 1 ? "was" : "were"}`,
      why: "Money you borrowed is a debt, not income. Until you say, your net worth may look too high.",
      amount: f.loans.total,
      urgent: false,
      href: "/owed",
      action: "Answer",
    });
  if (f.income.payments > 0)
    todos.push({
      id: "income",
      title: `Check ${count(f.income.payments, "payment")} counted as income`,
      why: `${f.income.payments === 1 ? "It" : "They"} may be a refund or money paid back, which makes what you earn look higher than it is.`,
      amount: f.income.total,
      urgent: false,
      href: "/income",
      action: "Check them",
    });
  if (f.rules > 0)
    todos.push({
      id: "rules",
      title: `Add ${count(f.rules, "sorting rule")}`,
      why: "You always file these names the same way, so the next upload could do it for you.",
      amount: null,
      urgent: false,
      href: "/rule-ideas",
      action: "See them",
    });
  if (f.cashOut)
    todos.push({
      id: "cash",
      title: "Cash may run out",
      why: `At your usual pace it would run out around ${f.cashOut.date}.${f.cashOut.from ? ` That is a guess from your ${f.cashOut.from} balance, so update it first.` : ""}`,
      amount: f.cashOut.short,
      urgent: true,
      days: f.cashOut.days,
      href: "/cash-ahead",
      action: "See why",
    });
  // Only for someone who buys these funds and has room left. It states the room and leaves the choice open.
  const tax = f.taxFunds;
  if (tax && tax.daysLeft <= TAX_SOON_DAYS && tax.groups.some((g) => g.bought > 0)) {
    const room = tax.groups.filter((g) => g.limit != null && g.limit - g.bought >= 1);
    if (room.length > 0)
      todos.push({
        id: "tax-funds",
        title: `Decide on ${tax.year} tax funds`,
        why: `${tax.deadline} Bought so far: ${room
          .map((g) => `${g.name} ${full(g.bought)} of ${full(g.limit!)}${g.guessed >= 1 ? ` (${full(g.guessed)} of it a guess)` : ""}`)
          .join(", ")}.${tax.unnamed >= 1 ? ` Another ${full(tax.unnamed)} of orders names no fund.` : ""} Your own limit may be lower.`,
        amount: null,
        urgent: true,
        days: tax.daysLeft,
        href: "/tax-funds",
        action: "See the limits",
      });
  }
  // Sort keeps the order above for ties and for fixes with no amount.
  return todos.sort(
    (a, b) => Number(b.urgent) - Number(a.urgent) || (a.days ?? 0) - (b.days ?? 0) || (b.amount ?? -1) - (a.amount ?? -1)
  );
}

export const timeLeft = (days: number) =>
  days < 0 ? "may be late" : days === 0 ? "today" : `${count(days, "day")} left`;
