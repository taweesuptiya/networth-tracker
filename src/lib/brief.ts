// One line per feature for the four main pages and the dashboard: the answer,
// how it stands, and what to do. Wording only; the figures come from the same
// calculations the full tools use (see brief-load.ts). Pure, no imports, so
// tests can load this file directly.

export type Tone = "act" | "watch" | "ok";
export type Line = {
  href: string;
  say: string;
  value: number | null;
  signed?: boolean; // show a plus on a rise
  tone: Tone;
  action?: string; // the button's words when there is something to do
};

// rise: pay rise, percent a year. Null ages: not by the end of the plan.
export type LifeAnswer = { rise: number; freeAge: number | null; brokeAge: number | null };

export type Facts = {
  personal: string; // the workspace the one-workspace pages open on
  worth: { month: string; change: number; prices: number; bought: number; cash: number } | null;
  investments: { now: number; prices: number; since: string | null; gain: number | null };
  debt: { total: number; netWorth: number; homeEquity: number | null };
  bills: { left: number; next: { days: number; amount: number } | null; late: number; overstated: number };
  owed: { youOwe: number; owedToYou: number; ask: number };
  reach: { quick: number; cash: number; months: number | null; assumed: number }; // assumed: one typed line that may sell in days, not in quick
  balances: { due: number; of: number };
  income: { pay: number | null; before: number | null; doubts: number };
  spending: { perMonth: number; change: number; months: number; before: string | null }; // before: a month left out as it isn't all saved
  household: { name: string; year: string; left: number; recorded: number; unsorted: number }; // unsorted: costs with no category
  subscriptions: { perMonth: number; repeating: number; repeats: number };
  work: { open: number; recent: number; days: number }; // recent: from the last so many days, so likely still claimable
  places: { name: string; total: number } | null;
  people: { paid: number; received: number; year: number };
  savings: { year: string; months: number; kept: number; rate: number | null; unsorted: number; gaps: string[] }; // unsorted: spending with no category; gaps: months left out, by name
  cash: { lowest: number; on: string; belowZero: boolean; perMonth: number; from: string | null; undated: number }; // perMonth: usual spending; undated: owed to people with no date; from: the day of an old balance
  // What put it over, the biggest budgeted and the biggest with no budget.
  budget: { months: number; year: string; left: number; over: number; unplanned: number; most: { name: string; spent: number } | null; worst: { name: string; by: number } | null };
  budgetAhead: { budget: number; spent: number; ahead: number };
  bigCosts: { perMonth: number; count: number };
  goals: { count: number; byWorth: number; perMonth: number; spare: number | null }; // count: saved for in an account
  taxFunds: { year: number; daysLeft: number | null; groups: { name: string; bought: number; guessed: number; limit: number | null }[] };
  // Where net worth is in about a year, before debts. drifted: the saved plan is
  // far from what is owned, so these come from one started today. asNow: the same
  // at real spending; null when that is close to the plan's.
  heading: { now: number; month: string; onBudget: number; asNow: number | null; drifted: boolean; noFund: boolean } | null; // noFund: leaves out a provident fund there probably is
  // The long-term plan from what is owned now, at real spending. Null: no plan saved.
  life: { endAge: number; real: boolean; planned: LifeAnswer; slower: LifeAnswer | null } | null; // slower: pay rises half as big
  categories: { twice: number };
  health: { bad: number; warn: number } | null; // null: not asked for
};

const full = (n: number) => {
  const text = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  return n < 0 && text !== "0" ? `-${text}` : text;
};
const count = (n: number, one: string, many = `${one}s`) => `${full(n)} ${n === 1 ? one : many}`;
const BILL_SOON = 7;
const UNSURE = 0.25; // unsorted costs of at least this share of a result could change it
const THIN_DAYS = 7; // a lowest point under a week of usual spending is worth a look
export const RISE = 0.1; // spending up by a tenth is worth a look

// Days until 31 December, in December only: that is when tax fund orders for
// the year stop counting.
export const daysToYearEnd = (today: string): number | null =>
  today.slice(5, 7) === "12" ? 31 - Number(today.slice(8, 10)) : null;
export const yearEndText = (days: number) =>
  `The tax year ends ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}, and funds may stop taking orders before then.`;

export function buildLines(f: Facts): Line[] {
  const lines: Line[] = [];
  const add = (l: Line) => lines.push(l);

  if (f.worth) {
    const parts: [string, number][] = [["things you bought", f.worth.bought], ["cash", f.worth.cash], ["prices", f.worth.prices]];
    const main = parts.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    add({
      href: "/why-changed",
      say: `${f.personal} in ${f.worth.month}. The biggest part was ${main[0]}, ${main[1] > 0 ? "+" : ""}${full(main[1])}.`,
      value: f.worth.change,
      signed: true,
      tone: f.worth.change < 0 ? "watch" : "ok",
    });
  }
  add({
    href: "/investments",
    say:
      `Prices moved it ${f.investments.prices > 0 ? "+" : ""}${full(f.investments.prices)}${f.investments.since ? ` since ${f.investments.since}` : ""}.` +
      (f.investments.gain == null ? "" : ` ${full(Math.abs(f.investments.gain))} ${f.investments.gain < 0 ? "below" : "above"} what you paid.`),
    value: f.investments.now,
    tone: f.investments.prices < 0 ? "watch" : "ok",
  });
  add({
    href: "/debt",
    say:
      `${f.debt.total > 0 ? "This is what you owe. " : ""}You own ${full(f.debt.netWorth)} after debts.` +
      (f.debt.homeEquity == null ? "" : ` ${full(f.debt.homeEquity)} of the home is yours.`),
    value: f.debt.total,
    tone: "ok",
  });
  const b = f.bills;
  add({
    href: "/bills",
    say:
      [
        b.late > 0 && `${count(b.late, "bill")} may be late.`,
        b.next && `Next: ${full(b.next.amount)} ${b.next.days === 0 ? "today" : `in ${count(b.next.days, "day")}`}.`,
      ]
        .filter(Boolean)
        .join(" ") || (b.overstated > 0 ? `${full(b.overstated)} was paid but still counts as debt.` : "Nothing is due."),
    value: b.left,
    tone: b.late > 0 || (b.next && b.next.days <= BILL_SOON) ? "act" : b.overstated > 0 ? "watch" : "ok",
    action: b.late > 0 || b.next || b.overstated > 0 ? "Check the bill" : undefined,
  });
  add({
    href: "/owed",
    say: `${f.owed.youOwe > 0 ? "You owe people this much" : "You owe people nothing"}. They owe you ${full(f.owed.owedToYou)}.${f.owed.ask > 0 ? ` ${count(f.owed.ask, "large payment")} may be a loan.` : ""}`,
    value: f.owed.youOwe > 0 ? f.owed.youOwe : null,
    tone: f.owed.ask > 0 ? "act" : "ok",
    action: f.owed.ask > 0 ? "Say what it was" : undefined,
  });
  add({
    href: "/reach",
    say: `Cash plus what sells in days. Cash alone is ${full(f.reach.cash)}${f.reach.months == null ? "" : `, about ${f.reach.months.toFixed(1)} months of spending and loan payments`}.${f.reach.assumed > 0 ? ` Another ${full(f.reach.assumed)} is saved as one line, so check how fast it sells.` : ""}`,
    value: f.reach.quick,
    tone: f.reach.months != null && f.reach.months < 3 ? "watch" : "ok",
  });
  add({
    href: "/balances",
    say: f.balances.due > 0 ? `${full(f.balances.due)} of ${count(f.balances.of, "typed value")} ${f.balances.due === 1 ? "needs" : "need"} a check.` : "Typed values are up to date.",
    value: null,
    tone: f.balances.due > 0 ? "act" : "ok",
    action: f.balances.due > 0 ? "Update them" : undefined,
  });

  const { perMonth, change } = f.spending;
  const before = perMonth - change;
  add({
    href: "/spending",
    say: `A month, over the ${f.spending.before ? `${full(f.spending.months)} months before ${f.spending.before}, which isn't all saved yet` : `last ${full(f.spending.months)}`}. ${Math.abs(change) < 1 ? "No change." : `${full(Math.abs(change))} ${change > 0 ? "more" : "less"} than before.`}`,
    value: perMonth,
    tone: before > 0 && change / before > RISE ? "watch" : "ok",
  });
  add({
    href: "/income",
    say:
      (f.income.pay == null
        ? "Not enough months of pay to compare yet."
        : `Usual monthly pay now${f.income.before == null ? "" : `, ${full(f.income.before)} before`}.`) +
      (f.income.doubts > 0 ? ` ${count(f.income.doubts, "payment")} may not be income.` : ""),
    value: f.income.pay,
    tone: f.income.doubts > 0 ? "act" : f.income.pay != null && f.income.before != null && f.income.pay < f.income.before ? "watch" : "ok",
    action: f.income.doubts > 0 ? "Check them" : undefined,
  });
  const h = f.household;
  // Costs with no category can be card bills, which would count their purchases twice.
  const unsure = h.left < 0 && h.unsorted >= -h.left * UNSURE;
  add({
    href: "/household",
    say: h.recorded === 0 ? `No full month saved in ${h.name} for ${h.year} yet.` : `${h.name} is ${h.left < 0 ? "short" : "ahead"} for ${h.year}, over ${count(h.recorded, "full month")}.${unsure ? ` ${full(h.unsorted)} of its costs have no category, so it may be less.` : ""}`,
    value: h.recorded === 0 ? null : h.left,
    tone: h.left < 0 ? "watch" : "ok",
    action: h.left < 0 ? "See what to do" : undefined,
  });
  add({
    href: "/subscriptions",
    say: `A month, for ${count(f.subscriptions.repeating, "service")}.${f.subscriptions.repeats > 0 ? ` ${count(f.subscriptions.repeats, "charge")} may be a repeat.` : ""}`,
    value: f.subscriptions.perMonth,
    tone: f.subscriptions.repeats > 0 ? "act" : "ok",
    action: f.subscriptions.repeats > 0 ? "Check charges" : undefined,
  });
  add({
    href: "/work-costs",
    say:
      f.work.open <= 0
        ? "Every work cost has a payback."
        : f.work.recent > 0
          ? `Work costs with no matching payback. ${full(f.work.recent)} is from the last ${f.work.days} days, so check that first.`
          : "Work costs with no matching payback.",
    value: f.work.open,
    tone: f.work.open > 0 ? "act" : "ok",
    action: f.work.open > 0 ? "Claim or sort" : undefined,
  });
  if (f.places) add({ href: "/places", say: `${f.places.name} took the most in 12 months.`, value: f.places.total, tone: "ok" });
  add({
    href: "/people",
    say: `Sent to people in ${f.people.year}. ${full(f.people.received)} came back.`,
    value: f.people.paid,
    tone: "ok",
  });

  const cover = !f.cash.belowZero && f.cash.perMonth > 0 ? Math.floor(f.cash.lowest / (f.cash.perMonth / 30)) : null;
  const old = f.cash.from ? ` A guess from your ${f.cash.from} balance.` : "";
  const undated = f.cash.undated >= 1 ? ` Leaves out ${full(f.cash.undated)} you owe people, as it has no date.` : "";
  const thin = cover != null && cover < THIN_DAYS;
  add({
    href: "/cash-ahead",
    say: f.cash.belowZero
      ? `Cash could run out. Lowest on ${f.cash.on}.${old}${undated}`
      : `Lowest point, on ${f.cash.on}.${thin ? ` That is ${cover < 1 ? "less than a day" : `about ${count(cover, "day")}`} of usual spending.` : ""}${old}${undated}`,
    value: f.cash.lowest,
    tone: f.cash.belowZero ? "act" : thin ? "watch" : "ok",
    action: f.cash.belowZero ? "See when" : undefined,
  });
  add({
    href: "/savings",
    say: f.savings.months === 0 ? `Nothing to count for ${f.savings.year} yet.` : `${f.savings.kept < 0 ? `Short in ${f.savings.year}: you spent more than you earned` : `Kept in ${f.savings.year}${f.savings.rate == null ? "" : `, ${Math.round(f.savings.rate)}% of what you earned`}`}.${f.savings.gaps.length > 0 ? ` Leaves out ${f.savings.gaps.join(" and ")}, as records are missing.` : ""}${f.savings.unsorted > 0 && f.savings.unsorted >= Math.abs(f.savings.kept) * UNSURE ? ` ${full(f.savings.unsorted)} of spending has no category, so it may be ${f.savings.kept < 0 ? "less" : "more"}.` : ""}`,
    value: f.savings.months === 0 ? null : f.savings.kept,
    tone: f.savings.kept < 0 ? "watch" : "ok",
  });
  // Being over is mostly one of two things, and each has its own fix.
  const { unplanned, most, worst } = f.budget;
  const noPlan = unplanned > 0 && most ? ` ${full(unplanned)} went on things with no budget, the biggest being ${most.name} at ${full(most.spent)}.` : "";
  const whyOver =
    f.budget.left < 0 && (noPlan || worst)
      ? `${noPlan}${worst ? ` ${worst.name} is ${full(worst.by)} over its own.` : ""}`
      : ` ${count(f.budget.over, "category", "categories")} over.`;
  add({
    href: "/budget",
    say:
      f.budget.months === 0
        ? "No full month with a budget yet."
        : `${f.personal} is ${f.budget.left < 0 ? "over" : "under"} budget for ${f.budget.year}.${whyOver}`,
    value: f.budget.months === 0 ? null : f.budget.left,
    tone: f.budget.months > 0 && f.budget.left < 0 ? "watch" : "ok",
  });
  const p = f.budgetAhead;
  const low = p.ahead > 0 && p.spent > p.budget;
  add({
    href: "/budget-plan",
    say: p.ahead === 0 ? `No budget is saved for ${f.personal} for the months ahead.` : `${f.personal}'s budget a month from here. It really spends ${full(p.spent)}.`,
    value: p.ahead === 0 ? null : p.budget,
    tone: low ? "watch" : "ok",
    action: low ? "Fix the budget" : undefined,
  });
  add({
    href: "/big-costs",
    say: `Set aside a month to cover ${count(f.bigCosts.count, "large cost")} like last year's.`,
    value: f.bigCosts.perMonth,
    tone: "ok",
  });
  add({
    href: "/goals",
    say:
      f.goals.count === 0
        ? f.goals.byWorth === 0
          ? "No goals saved yet."
          : `${count(f.goals.byWorth, "goal")} measured against net worth, after debts.`
        : `Needed a month for ${count(f.goals.count, "goal")}.${f.goals.spare == null ? "" : f.goals.spare < 0 ? ` You are ${full(-f.goals.spare)} short.` : " You keep enough."}`,
    value: f.goals.count === 0 ? null : f.goals.perMonth,
    tone: f.goals.count > 0 && (f.goals.spare ?? 0) < 0 ? "watch" : "ok",
    action: f.goals.count + f.goals.byWorth === 0 ? "Set a goal" : undefined,
  });
  add({
    href: "/tax-funds",
    say: `${f.taxFunds.year}: ${f.taxFunds.groups.map((g) => `${g.name} ${full(g.bought)}${g.limit == null ? "" : ` of ${full(g.limit)}`}${g.guessed >= 1 ? ` (${full(g.guessed)} of it a guess)` : ""}`).join(", ")}.${f.taxFunds.daysLeft == null ? "" : ` ${yearEndText(f.taxFunds.daysLeft)}`}`,
    value: null,
    tone: "ok",
  });

  if (f.heading) {
    const { now, month, onBudget, asNow, drifted, noFund } = f.heading;
    const falls = Math.min(onBudget, asNow ?? onBudget) < now;
    const fund = noFund ? ` This leaves out the provident fund you probably have${drifted ? ", so add that before you restart" : ""}.` : "";
    add({
      // A plan that has drifted is no answer until it is restarted.
      href: drifted ? "/plan-restart" : "/projection",
      say: `${f.personal} is worth ${full(now)} before debts. By ${month} it heads for ${full(onBudget)} if you keep to your budget${asNow == null ? "" : `, or ${full(asNow)} if you spend as you do now`}.${fund}${drifted ? " Your saved plan is out of date." : ""}`,
      value: asNow ?? onBudget,
      tone: drifted ? "act" : falls ? "watch" : "ok",
      action: drifted ? "Restart it" : undefined,
    });
  }

  if (f.life) {
    const { endAge, real, planned, slower } = f.life;
    const free = (a: LifeAnswer) => (a.freeAge == null ? `not by ${endAge}` : `from age ${a.freeAge}`);
    const first = planned.brokeAge == null ? `${f.personal}'s money lasts to ${endAge}` : `${f.personal}'s money runs out at ${planned.brokeAge}`;
    const cover =
      slower == null
        ? `Returns ${planned.freeAge == null ? `don't cover living costs by ${endAge}` : `cover living costs ${free(planned)}`}.`
        : `Returns cover living costs ${free(planned)} if pay rises ${planned.rise}% a year, ${free(slower)} if it rises ${slower.rise}%.`;
    const worse = planned.brokeAge == null && slower?.brokeAge != null ? ` With the smaller rises, money runs out at ${slower.brokeAge}.` : "";
    add({
      href: "/what-if",
      say: `${first}${real ? " at what you really spend" : ""}. ${cover}${worse}`,
      value: null,
      tone: planned.brokeAge != null ? "act" : worse ? "watch" : "ok",
      action: planned.brokeAge != null ? "See what helps" : undefined,
    });
  }

  add({
    href: "/categories",
    say: f.categories.twice > 0 ? `${count(f.categories.twice, "category", "categories")} in ${f.personal} may be saved under two names.` : `No category in ${f.personal} is saved twice.`,
    value: null,
    tone: f.categories.twice > 0 ? "act" : "ok",
    action: f.categories.twice > 0 ? "Join them" : undefined,
  });
  if (f.health)
    add({
      href: "/health",
      say:
        f.health.bad + f.health.warn === 0
          ? "Every check passes."
          : [f.health.bad > 0 && `${count(f.health.bad, "check")} failing`, f.health.warn > 0 && `${full(f.health.warn)} to look at`].filter(Boolean).join(", ") + ".",
      value: null,
      tone: f.health.bad > 0 ? "act" : f.health.warn > 0 ? "watch" : "ok",
      action: f.health.bad > 0 ? "See which" : undefined,
    });
  return lines;
}

const ORDER: Record<Tone, number> = { act: 0, watch: 1, ok: 2 };
// What needs doing first; otherwise the order given.
export const byNeed = <T extends { tone: Tone }>(lines: T[]): T[] => [...lines].sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
