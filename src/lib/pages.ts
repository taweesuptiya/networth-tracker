// Every page in the app, by the question it answers. No imports, so tests can
// load this file and check that no page is missing from it.
export type PageEntry = { href: string; name: string; answers: string; words?: string };
// Each group is one main page, at `href`; its pages open from there.
export type PageGroup = { title: string; href: string; name: string; pages: PageEntry[] };

export const PAGE_GROUPS: PageGroup[] = [
  {
    title: "What you have and owe",
    href: "/own",
    name: "Own & owe",
    pages: [
      { href: "/", name: "Dashboard", answers: "What are we worth today, and what should I fix next?", words: "net worth assets home" },
      { href: "/why-changed", name: "Why it changed", answers: "Did prices, purchases or cash change what we own this month?", words: "net worth up down month explain" },
      { href: "/investments", name: "Investments", answers: "Did prices or new money move each holding?", words: "funds shares stocks gain" },
      { href: "/debt", name: "Debt & Equity", answers: "How much do we owe, and how much of the home is ours?", words: "loan mortgage cards condo" },
      { href: "/payoff", name: "Loan payoff", answers: "When does the home loan end, and is a new rate worth it?", words: "mortgage interest extra refinance offer pay more" },
      { href: "/bills", name: "Bills due", answers: "Which bills are due, and are they paid?", words: "card late payment" },
      { href: "/owed", name: "Lent and borrowed", answers: "Who owes me money, and whom do I owe?", words: "loan friend repay gift" },
      { href: "/reach", name: "Money within reach", answers: "How much could we get at quickly?", words: "liquid emergency sell cash fund" },
      { href: "/balances", name: "Check your balances", answers: "Which balances have I not updated lately?", words: "assets old stale update" },
    ],
  },
  {
    title: "Where the money goes",
    href: "/money",
    name: "Money in & out",
    pages: [
      { href: "/income", name: "Income", answers: "Where does our income come from, and did pay change?", words: "salary pay raise bonus source refund" },
      { href: "/spending", name: "Spending", answers: "What changed in our spending?", words: "category compare" },
      { href: "/review", name: "Monthly review", answers: "How did last month go?", words: "income expense" },
      { href: "/year", name: "Year in review", answers: "How did the year go, and what is left to settle?", words: "annual summary" },
      { href: "/places", name: "Places", answers: "Which shops and restaurants get the most?", words: "merchant dining" },
      { href: "/people", name: "People", answers: "Who did I pay, and who paid me back?", words: "friends transfers" },
      { href: "/trip", name: "Trip cost", answers: "What did a trip really cost?", words: "travel holiday" },
      { href: "/subscriptions", name: "Subscriptions", answers: "What do I pay for again and again?", words: "recurring monthly" },
      { href: "/work-costs", name: "Work costs", answers: "Which work costs has my employer not paid back?", words: "business reimbursement claim" },
      { href: "/household", name: "Household", answers: "Who paid in, and did it cover the costs?", words: "marriage share partner" },
    ],
  },
  {
    title: "What comes next",
    href: "/ahead",
    name: "Plan ahead",
    pages: [
      { href: "/savings", name: "Savings", answers: "How much do we keep, and how long would cash last?", words: "rate emergency" },
      { href: "/cash-ahead", name: "Cash ahead", answers: "Will my cash cover the next few weeks?", words: "forecast salary" },
      { href: "/budget", name: "Budget", answers: "Am I over budget?", words: "category left" },
      { href: "/budget-plan", name: "Budget ahead", answers: "Does next year's budget match what I really spend?", words: "change plan" },
      { href: "/big-costs", name: "Big costs", answers: "Which large yearly costs should I put money aside for?", words: "insurance annual" },
      { href: "/goals", name: "Goals", answers: "Will I reach my savings goals in time?", words: "target save" },
      { href: "/projection", name: "Projection", answers: "Where is my net worth heading, month by month?", words: "forecast plan" },
      { href: "/plan-restart", name: "Restart the plan", answers: "How do I start the projection again from today?", words: "projection reset" },
      { href: "/eol", name: "EOL Projection", answers: "Will the money last for life?", words: "retire long term independence" },
      { href: "/what-if", name: "What if", answers: "What happens if my pay, costs or returns change?", words: "scenario retire" },
      { href: "/tax-funds", name: "Tax funds", answers: "How much Thai ESG and RMF did I buy this year?", words: "deduction ssf" },
    ],
  },
  {
    title: "Keep the records right",
    href: "/records",
    name: "Records",
    pages: [
      { href: "/questions", name: "Review queue", answers: "Which records need a quick answer from me?", words: "check questions" },
      { href: "/unsorted", name: "Unsorted", answers: "Which payments have no category?", words: "uncategorized sort" },
      { href: "/categories", name: "Categories", answers: "Is one category saved under two names?", words: "merge rename tidy" },
      { href: "/saved-twice", name: "Saved twice", answers: "Was a payment recorded two times?", words: "duplicate" },
      { href: "/coverage", name: "Missing statements", answers: "Which months have no statement?", words: "gap upload" },
      { href: "/no-account", name: "No account", answers: "Which payments don't say which account they used?", words: "bank card" },
      { href: "/rule-ideas", name: "Rule ideas", answers: "Which payments could sort themselves next time?", words: "automatic import" },
      { href: "/health", name: "Data health", answers: "How complete are my records?", words: "quality" },
      { href: "/transactions", name: "Transactions", answers: "Where is one particular payment?", words: "search edit" },
      { href: "/statements", name: "Upload", answers: "How do I add a bank or card statement?", words: "pdf import gmail" },
      { href: "/accounts", name: "Accounts & rules", answers: "Which accounts and sorting rules are saved?", words: "alias names" },
      { href: "/export", name: "Export", answers: "How do I download my records?", words: "csv backup" },
    ],
  },
];

// The main page a tool opens from, or null for the dashboard and the main pages.
export function mainPageOf(path: string): PageGroup | null {
  if (path === "/") return null;
  return PAGE_GROUPS.find((g) => g.pages.some((p) => p.href === path)) ?? null;
}

// Pages that mention every word typed, in any order.
export function findPages(groups: PageGroup[], query: string): PageGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return groups
    .map((g) => ({
      ...g,
      pages: g.pages.filter((p) => {
        const text = `${p.name} ${p.answers} ${p.words ?? ""}`.toLowerCase();
        return words.every((w) => text.includes(w));
      }),
    }))
    .filter((g) => g.pages.length > 0);
}
