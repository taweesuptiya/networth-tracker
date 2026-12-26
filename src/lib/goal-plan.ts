// Works out what each goal still needs, when several share one account.
// Pure functions with no imports, so tests can load this file directly.

export type PlanGoal = {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  target_amount: number;
  target_date: string | null;
  asset_id: string | null;
};

export type GoalState = "ready" | "saving" | "late" | "no-date";
export type GoalNeed = {
  goal: PlanGoal;
  saved: number; // this goal's share of the account
  left: number;
  monthsLeft: number | null; // null without a date
  perMonth: number | null; // null when it can't be worked out, or nothing is left
  state: GoalState;
};
export type GoalPlan = {
  goals: GoalNeed[]; // saved for in an account, soonest first
  worth: GoalNeed[]; // measured against net worth instead
  perMonth: number; // every account goal together
};

export function monthsBetween(today: string, target: string): number {
  const [y1, m1] = today.split("-").map(Number);
  const [y2, m2] = target.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

function need(goal: PlanGoal, saved: number, today: string): GoalNeed {
  const left = Math.max(0, Number(goal.target_amount) - saved);
  const monthsLeft = goal.target_date ? monthsBetween(today, goal.target_date) : null;
  const state: GoalState = left < 1 ? "ready" : monthsLeft == null ? "no-date" : monthsLeft < 1 ? "late" : "saving";
  return { goal, saved, left, monthsLeft, perMonth: state === "saving" ? left / monthsLeft! : null, state };
}

// Money in an account goes to the soonest goal first, so it's never counted
// for two goals. keep: left in each account for daily costs.
export function planGoals(input: {
  goals: PlanGoal[];
  balances: Map<string, number>; // by asset id
  netWorth: Map<string, number>; // by workspace id
  keep: number;
  today: string; // YYYY-MM-DD
}): GoalPlan {
  const { goals, balances, netWorth, keep, today } = input;
  const free = new Map([...balances].map(([id, value]) => [id, Math.max(0, value - Math.max(0, keep))]));
  const order = [...goals].sort(
    (a, b) =>
      (a.target_date ?? "9999").localeCompare(b.target_date ?? "9999") ||
      Number(a.target_amount) - Number(b.target_amount) ||
      a.id.localeCompare(b.id)
  );
  const mine: GoalNeed[] = [];
  const worth: GoalNeed[] = [];
  for (const goal of order) {
    // An account that no longer exists can't hold the money.
    if (!goal.asset_id || !balances.has(goal.asset_id)) {
      worth.push(need(goal, Math.min(Number(goal.target_amount), Math.max(0, netWorth.get(goal.workspace_id) ?? 0)), today));
      continue;
    }
    const saved = Math.min(Number(goal.target_amount), free.get(goal.asset_id) ?? 0);
    free.set(goal.asset_id, (free.get(goal.asset_id) ?? 0) - saved);
    mine.push(need(goal, saved, today));
  }
  return { goals: mine, worth, perMonth: mine.reduce((s, g) => s + (g.perMonth ?? 0), 0) };
}
