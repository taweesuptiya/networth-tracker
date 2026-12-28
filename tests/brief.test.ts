import test from "node:test";
import assert from "node:assert/strict";
import { buildLines, byNeed, type Facts, daysToYearEnd } from "../src/lib/brief.ts";
import { PAGE_GROUPS } from "../src/lib/pages.ts";

const calm: Facts = {
  personal: "Personal",
  worth: { month: "May 2026", change: 100, prices: 10, bought: 90, cash: 0 },
  investments: { now: 1000, prices: 10, since: "January 2026", gain: 50 },
  debt: { total: 500, netWorth: 2000, homeEquity: null },
  bills: { left: 0, next: null, late: 0, overstated: 0 },
  owed: { youOwe: 0, owedToYou: 0, ask: 0 },
  reach: { quick: 900, cash: 600, months: 6, assumed: 0 },
  balances: { due: 0, of: 3 },
  income: { pay: 100, before: null, doubts: 0 },
  spending: { perMonth: 100, change: 0, months: 3, before: null },
  household: { name: "Shared", year: "2026", left: 5, recorded: 4, unsorted: 0 },
  subscriptions: { perMonth: 10, repeating: 1, repeats: 0 },
  work: { open: 0, recent: 0, days: 90 },
  places: { name: "A Shop", total: 10 },
  people: { paid: 10, received: 5, year: 2026 },
  savings: { year: "2026", months: 3, kept: 10, rate: 12.4, unsorted: 0, gaps: [] },
  cash: { lowest: 100, on: "5 May", belowZero: false, perMonth: 300, from: null, undated: 0 },
  budget: { months: 3, year: "2026", left: 10, over: 0, unplanned: 0, most: null, worst: null },
  budgetAhead: { budget: 100, spent: 90, ahead: 3 },
  bigCosts: { perMonth: 10, count: 2 },
  goals: { count: 1, byWorth: 0, perMonth: 10, spare: 5 },
  taxFunds: { year: 2026, daysLeft: null, groups: [{ name: "Thai ESG", bought: 5, guessed: 0, limit: 10 }] },
  heading: { now: 1000, month: "May 2027", onBudget: 1200, asNow: null, drifted: false, noFund: false },
  life: { endAge: 75, real: false, planned: { rise: 4, freeAge: 60, brokeAge: null }, slower: { rise: 2, freeAge: 70, brokeAge: null } },
  categories: { twice: 0 },
  health: { bad: 0, warn: 0 },
};
const line = (f: Partial<Facts>, href: string) => buildLines({ ...calm, ...f }).find((l) => l.href === href)!;

test("nothing asks for attention when all is well", () => {
  assert.deepEqual(buildLines(calm).filter((l) => l.tone !== "ok" || l.action), []);
});

test("every line opens a real tool, once", () => {
  const real = new Set(PAGE_GROUPS.flatMap((g) => g.pages.map((p) => p.href)));
  const hrefs = buildLines(calm).map((l) => l.href);
  assert.ok(hrefs.every((h) => real.has(h)));
  assert.equal(new Set(hrefs).size, hrefs.length);
});

test("a bill counts as something to do only when it is close or late", () => {
  const bills = (days: number, late = 0) => line({ bills: { left: 5, next: { days, amount: 5 }, late, overstated: 0 } }, "/bills");
  assert.equal(bills(8).tone, "ok");
  assert.equal(bills(7).tone, "act");
  assert.equal(bills(0).say, "Next: 5 today.");
  assert.equal(bills(20, 1).say, "1 bill may be late. Next: 5 in 20 days.");
});

test("rising spending, a short goal and a gap in cash stand out", () => {
  assert.equal(line({ spending: { perMonth: 109, change: 9, months: 3, before: null } }, "/spending").tone, "ok");
  assert.equal(line({ spending: { perMonth: 120, change: 20, months: 3, before: null } }, "/spending").tone, "watch");
  assert.equal(line({ goals: { count: 1, byWorth: 0, perMonth: 10, spare: -4 } }, "/goals").say, "Needed a month for 1 goal. You are 4 short.");
  const byWorth = line({ goals: { count: 0, byWorth: 2, perMonth: 0, spare: -4 } }, "/goals");
  assert.deepEqual([byWorth.say, byWorth.value, byWorth.tone, byWorth.action], ["2 goals measured against net worth, after debts.", null, "ok", undefined]);
  assert.equal(line({ cash: { lowest: -1, on: "5 May", belowZero: true, perMonth: 300, from: null, undated: 0 } }, "/cash-ahead").tone, "act");
});

test("names the biggest part of a month's change, whichever way it went", () => {
  const l = line({ worth: { month: "May 2026", change: -50, prices: -60, bought: 10, cash: 0 } }, "/why-changed");
  assert.equal(l.say, "Personal in May 2026. The biggest part was prices, -60.");
  assert.equal(l.tone, "watch");
});

test("what needs doing comes first, and equal lines keep their order", () => {
  const l = [{ id: 1, tone: "ok" }, { id: 2, tone: "act" }, { id: 3, tone: "watch" }, { id: 4, tone: "act" }] as const;
  assert.deepEqual(byNeed([...l]).map((x) => x.id), [2, 4, 3, 1]);
});

test("tax funds say when the year is about to close, in December only", () => {
  assert.equal(daysToYearEnd("2026-11-30"), null);
  assert.equal(daysToYearEnd("2026-12-01"), 30);
  assert.equal(daysToYearEnd("2026-12-31"), 0);
  assert.equal(daysToYearEnd("2027-01-01"), null);
  const say = (daysLeft: number | null) =>
    line({ taxFunds: { year: 2026, daysLeft, groups: [{ name: "Thai ESG", bought: 5, guessed: 0, limit: 10 }] } }, "/tax-funds").say;
  assert.equal(say(null), "2026: Thai ESG 5 of 10.");
  assert.match(say(4), /ends in 4 days,/);
  assert.match(say(1), /ends tomorrow,/);
  assert.match(say(0), /ends today,/);
});

test("cash that gets down to a few days of spending is flagged", () => {
  const cash = (lowest: number) => line({ cash: { lowest, on: "5 May", belowZero: false, perMonth: 300, from: null, undated: 0 } }, "/cash-ahead");
  assert.deepEqual([cash(70).tone, cash(70).say], ["ok", "Lowest point, on 5 May."]);
  assert.deepEqual([cash(45).tone, cash(45).say], ["watch", "Lowest point, on 5 May. That is about 4 days of usual spending."]);
  assert.match(cash(3).say, /less than a day of usual spending/);
});

test("lines about one workspace name it, and a guess is called one", () => {
  for (const href of ["/budget-plan", "/categories", "/budget"]) assert.match(line({}, href).say, /Personal/);
  assert.match(line({ categories: { twice: 2 } }, "/categories").say, /^2 categories in Personal/);
  assert.match(line({ budgetAhead: { budget: 0, spent: 0, ahead: 0 } }, "/budget-plan").say, /for Personal/);
  assert.match(line({ reach: { quick: 900, cash: 600, months: 6, assumed: 250 } }, "/reach").say, /loan payments\. Another 250 is saved as one line, so check how fast it sells\.$/);
  const tax = line({ taxFunds: { year: 2026, daysLeft: null, groups: [{ name: "Fund", bought: 5, guessed: 2, limit: 10 }] } }, "/tax-funds");
  assert.equal(tax.say, "2026: Fund 5 of 10 (2 of it a guess).");
});

test("a shortfall says when unsorted costs could shrink it", () => {
  const home = (left: number, unsorted: number) => line({ household: { name: "Shared", year: "2026", left, recorded: 4, unsorted } }, "/household");
  assert.equal(home(-100, 40).say, "Shared is short for 2026, over 4 full months. 40 of its costs have no category, so it may be less.");
  assert.equal(home(-100, 40).action, "See what to do");
  assert.equal(home(-100, 10).say, "Shared is short for 2026, over 4 full months.");
  assert.deepEqual([home(5, 40).say, home(5, 40).action], ["Shared is ahead for 2026, over 4 full months.", undefined]);
});

test("work costs point at the recent ones first", () => {
  const work = (open: number, recent: number) => line({ work: { open, recent, days: 90 } }, "/work-costs").say;
  assert.equal(work(100, 40), "Work costs with no matching payback. 40 is from the last 90 days, so check that first.");
  assert.equal(work(100, 0), "Work costs with no matching payback.");
  assert.equal(work(0, 0), "Every work cost has a payback.");
});

test("what was kept says when unsorted spending could change it", () => {
  const kept = (unsorted: number) => line({ savings: { year: "2026", months: 3, kept: 100, rate: 10, unsorted, gaps: [] } }, "/savings").say;
  assert.equal(kept(60), "Kept in 2026, 10% of what you earned. 60 of spending has no category, so it may be more.");
  assert.equal(kept(10), "Kept in 2026, 10% of what you earned.");
});

test("money owed to people with no date is named, as no forecast can place it", () => {
  const say = (undated: number) => line({ cash: { ...calm.cash, undated } }, "/cash-ahead").say;
  assert.equal(say(0).includes("Leaves out"), false);
  assert.match(say(500), /^Lowest point, on 5 May\. .*Leaves out 500 you owe people, as it has no date\.$/);
});

test("a month that isn't all saved is named as left out", () => {
  const say = (before: string | null) => line({ spending: { perMonth: 120, change: 20, months: 3, before } }, "/spending").say;
  assert.equal(say(null), "A month, over the last 3. 20 more than before.");
  assert.equal(say("December"), "A month, over the 3 months before December, which isn't all saved yet. 20 more than before.");
});

test("a year with no month to count yet shows no savings figure", () => {
  const l = line({ savings: { year: "2027 before January", months: 0, kept: 0, rate: null, unsorted: 0, gaps: [] } }, "/savings");
  assert.deepEqual([l.say, l.value], ["Nothing to count for 2027 before January yet.", null]);
});

test("the long-term plan is answered in one line, with smaller pay rises beside it", () => {
  const life = (o: Partial<NonNullable<Facts["life"]>>) => line({ life: { ...calm.life!, ...o } }, "/what-if");
  assert.equal(life({}).say, "Personal's money lasts to 75. Returns cover living costs from age 60 if pay rises 4% a year, from age 70 if it rises 2%.");
  const late = life({ real: true, slower: { rise: 2, freeAge: null, brokeAge: 71 } });
  assert.equal(late.say, "Personal's money lasts to 75 at what you really spend. Returns cover living costs from age 60 if pay rises 4% a year, not by 75 if it rises 2%. With the smaller rises, money runs out at 71.");
  assert.equal(late.tone, "watch");
  const broke = life({ planned: { rise: 0, freeAge: null, brokeAge: 66 }, slower: null });
  assert.deepEqual([broke.say, broke.tone], ["Personal's money runs out at 66. Returns don't cover living costs by 75.", "act"]);
  assert.equal(line({ life: null }, "/what-if"), undefined);
});

test("where net worth is heading is said at budget and at real spending", () => {
  const at = (o: Partial<NonNullable<Facts["heading"]>>) => ({ ...calm.heading!, ...o });
  const ok = line({}, "/projection");
  assert.deepEqual([ok.say, ok.value, ok.tone], ["Personal is worth 1,000 before debts. By May 2027 it heads for 1,200 if you keep to your budget.", 1200, "ok"]);
  const falls = line({ heading: at({ asNow: 900 }) }, "/projection");
  assert.deepEqual([falls.value, falls.tone], [900, "watch"]);
  assert.match(falls.say, /, or 900 if you spend as you do now\.$/);
  assert.match(line({ heading: at({ noFund: true }) }, "/projection").say, /budget\. This leaves out the provident fund you probably have\.$/);
  const old = line({ heading: at({ asNow: 900, drifted: true }) }, "/plan-restart");
  assert.deepEqual([old.tone, old.action], ["act", "Restart it"]);
  assert.match(old.say, /Your saved plan is out of date\.$/);
  assert.match(line({ heading: at({ noFund: true, drifted: true }) }, "/plan-restart").say, /probably have, so add that before you restart\. Your saved/);
});

test("being over budget says how much had no budget, and what broke its own", () => {
  const at = (o: Partial<Facts["budget"]>) => line({ budget: { ...calm.budget, left: -50, over: 2, ...o } }, "/budget").say;
  const [most, worst] = [{ name: "Travel", spent: 30 }, { name: "Dining", by: 20 }];
  assert.equal(at({ unplanned: 40, most, worst }), "Personal is over budget for 2026. 40 went on things with no budget, the biggest being Travel at 30. Dining is 20 over its own.");
  assert.equal(at({ worst }), "Personal is over budget for 2026. Dining is 20 over its own.");
  assert.equal(at({}), "Personal is over budget for 2026. 2 categories over.");
  assert.equal(at({ left: 5, unplanned: 40, most, worst }), "Personal is under budget for 2026. 2 categories over.");
});

test("a year that fell short says so, and names the months left out", () => {
  const l = line({ savings: { year: "2026", months: 9, kept: -100, rate: -2, unsorted: 60, gaps: ["May"] } }, "/savings");
  assert.equal(l.say, "Short in 2026: you spent more than you earned. Leaves out May, as records are missing. 60 of spending has no category, so it may be less.");
  assert.deepEqual([l.value, l.tone], [-100, "watch"]);
});
