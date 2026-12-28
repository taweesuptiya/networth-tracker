// When the plan reaches each round-number net worth. Pure functions with no
// imports, so tests can load this file directly.

export type PlanRow = { month: string; total_networth: number };
// month: null when the plan ends before getting there.
export type Milestone = { amount: number; month: string | null };

export const MILESTONES_SHOWN = 4;
// How far ahead a plan restarted from today is followed.
export const YEARS_AHEAD = 5;

// The targets still above what is owned, each with the first month the plan
// passes it. The first one out of reach is kept, so the list never just stops.
export function milestones(rows: PlanRow[], targets: number[], owned: number): Milestone[] {
  const list = targets
    .filter((t) => t > owned)
    .map((amount) => ({ amount, month: rows.find((r) => r.total_networth >= amount)?.month ?? null }));
  const firstOut = list.findIndex((m) => m.month === null);
  return (firstOut < 0 ? list : list.slice(0, firstOut + 1)).slice(0, MILESTONES_SHOWN);
}

// The plan's months from now on, moved to start from what is really owned.
export function movedToToday(rows: PlanRow[], thisMonth: string, owned: number): PlanRow[] {
  const now = rows.find((r) => r.month === thisMonth);
  if (!now) return [];
  return rows
    .filter((r) => r.month >= thisMonth)
    .map((r) => ({ month: r.month, total_networth: r.total_networth - now.total_networth + owned }));
}

// The first target that other rows reach in an earlier month, or null.
export function firstSooner(shown: Milestone[], rows: PlanRow[]): { amount: number; month: string } | null {
  for (const m of shown) {
    const month = rows.find((r) => r.total_networth >= m.amount)?.month;
    if (month && (m.month === null || month < m.month)) return { amount: m.amount, month };
  }
  return null;
}
