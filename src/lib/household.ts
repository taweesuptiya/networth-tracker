// Who paid into a shared workspace this year, and whether it covered the
// costs there. Pure functions with no imports, so tests can load this file.

export type HouseholdTx = {
  workspace_id: string;
  occurred_at: string;
  amount: number;
  direction: string;
  tx_type: string;
  category: string | null;
  linked_tx_id: string | null;
  target_workspace_id: string | null;
};

export const NO_NAME = "No name saved";
export const OTHER = "Other money in";

export type Source = { name: string; payments: number; paidIn: number; sentBack: number; net: number; share: number };
export type HouseholdMonth = {
  month: string;
  paidIn: number; // from contributors, less money sent back
  other: number;
  costs: number;
  left: number;
  empty: boolean; // no records at all
};
export type HouseholdSummary = {
  sources: Source[]; // contributors only, biggest first
  paidIn: number;
  other: number; // interest, refunds and the like
  costs: number; // whole loan payments, after money paid back
  noCategoryCosts: number;
  left: number;
  cardBills: number; // left out of costs: the purchases are counted instead
  // Payments with no name whose amount only one named person has ever sent.
  likely: { name: string; payments: number; total: number }[];
  months: HouseholdMonth[]; // newest first
  // Full months with records only: a month still running, or not all saved, has
  // costs before the money that pays them, so it can't say what a month needs.
  settled: { months: number; left: number; noCategoryCosts: number };
};

// In January the year has barely begun, so look back at the one just finished.
export function reviewYear(today: string): string {
  const year = Number(today.slice(0, 4));
  return String(today.slice(5, 7) === "01" ? year - 1 : year);
}

// The workspace the others send money to most often.
export function sharedWorkspace(targets: (string | null)[], workspaceIds: string[]): string {
  const count = (id: string) => targets.filter((t) => t === id).length;
  return [...workspaceIds].sort((a, b) => count(b) - count(a))[0];
}

const personIn = (category: string | null) => /^transfer from (.+)$/i.exec(category?.trim() ?? "")?.[1].trim() ?? null;

export function summarizeHousehold(input: {
  transactions: HouseholdTx[]; // rows of the shared workspace
  otherName: string; // what to call money from the owner's other workspaces
  today: string;
  leaveOut?: string[]; // months not all saved yet
}): HouseholdSummary {
  const { transactions, otherName, today, leaveOut = [] } = input;
  const full = (month: string) => month < today.slice(0, 7) && !leaveOut.includes(month);
  const year = reviewYear(today);
  const sources = new Map<string, { payments: number; paidIn: number; sentBack: number }>();
  const months = new Map<string, HouseholdMonth>();
  const lastMonth = year === today.slice(0, 4) ? Number(today.slice(5, 7)) : 12;
  for (let m = 1; m <= lastMonth; m++) {
    const month = `${year}-${String(m).padStart(2, "0")}`;
    months.set(month, { month, paidIn: 0, other: 0, costs: 0, left: 0, empty: true });
  }
  const add = (name: string, amount: number, back = false) => {
    const s = sources.get(name) ?? { payments: 0, paidIn: 0, sentBack: 0 };
    if (back) s.sentBack += amount;
    else {
      s.payments += 1;
      s.paidIn += amount;
    }
    sources.set(name, s);
  };
  const senders = new Map<number, Set<string>>(); // amount -> who sent it
  const nameless: number[] = [];
  let cardBills = 0;
  let noCategoryCosts = 0;
  let settledNoCategory = 0;

  for (const t of transactions) {
    const month = months.get(String(t.occurred_at).slice(0, 7));
    if (!month) continue;
    month.empty = false;
    const amount = Number(t.amount);
    if (t.direction === "debit" && t.target_workspace_id) {
      add(otherName, amount, true);
      month.paidIn -= amount;
    } else if (t.tx_type === "transfer_in" && t.linked_tx_id) {
      add(otherName, amount);
      senders.set(amount, (senders.get(amount) ?? new Set()).add(otherName));
      month.paidIn += amount;
    } else if (t.tx_type === "income" || t.tx_type === "transfer_in") {
      const person = personIn(t.category);
      if (person) {
        add(person, amount);
        senders.set(amount, (senders.get(amount) ?? new Set()).add(person));
        month.paidIn += amount;
      } else if (!t.category?.trim()) {
        add(NO_NAME, amount);
        nameless.push(amount);
        month.paidIn += amount;
      } else month.other += amount;
    } else if (t.tx_type === "reimbursement") month.costs -= amount;
    else if (t.tx_type === "expense" || (t.tx_type === "auto" && t.direction === "debit")) {
      month.costs += amount;
      if (!t.category?.trim()) {
        noCategoryCosts += amount;
        if (full(month.month)) settledNoCategory += amount;
      }
    } else if (t.tx_type === "cc_payment") cardBills += amount;
  }

  // The owner's own transfers are already matched to a sender, so a nameless
  // payment can only be from somebody else.
  const likely = new Map<string, { name: string; payments: number; total: number }>();
  for (const amount of nameless) {
    const who = [...(senders.get(amount) ?? [])].filter((n) => n !== otherName);
    if (who.length !== 1) continue;
    const l = likely.get(who[0]) ?? { name: who[0], payments: 0, total: 0 };
    likely.set(who[0], { ...l, payments: l.payments + 1, total: l.total + amount });
  }

  const list = [...months.values()].map((m) => ({ ...m, left: m.paidIn + m.other - m.costs })).reverse();
  const sum = (pick: (m: HouseholdMonth) => number) => list.reduce((s, m) => s + pick(m), 0);
  const settled = list.filter((m) => !m.empty && full(m.month));
  const paidIn = sum((m) => m.paidIn);
  return {
    sources: [...sources]
      .map(([name, s]) => {
        const net = s.paidIn - s.sentBack;
        return { name, ...s, net, share: paidIn > 0 ? (net / paidIn) * 100 : 0 };
      })
      .sort((a, b) => b.net - a.net),
    paidIn,
    other: sum((m) => m.other),
    costs: sum((m) => m.costs),
    noCategoryCosts,
    left: sum((m) => m.left),
    cardBills,
    likely: [...likely.values()],
    months: list,
    settled: { months: settled.length, left: settled.reduce((s, m) => s + m.left, 0), noCategoryCosts: settledNoCategory },
  };
}
