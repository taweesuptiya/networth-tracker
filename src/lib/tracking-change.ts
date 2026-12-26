// A month's change in net worth, split into what really moved and a change in
// what is tracked. Pure functions with no imports.

export type Snapshot = { recorded_at: string; total_value: number };
export type MonthMove = {
  moved: number; // last minus first, without the steps below
  steps: { date: string; amount: number }[]; // an asset added, removed or corrected
};

// Snapshots are at most a day or two apart. Prices and spending don't move a
// whole net worth by this much between two of them.
const STEP = 0.2;

export function monthMoves(snapshots: Snapshot[]): Map<string, MonthMove> {
  const months = new Map<string, MonthMove>();
  let before: Snapshot | null = null;
  for (const s of [...snapshots].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))) {
    const month = s.recorded_at.slice(0, 7);
    const at = months.get(month) ?? { moved: 0, steps: [] };
    months.set(month, at);
    if (before && before.recorded_at.slice(0, 7) === month) {
      const change = s.total_value - before.total_value;
      if (Math.abs(change) > STEP * Math.max(Math.abs(before.total_value), Math.abs(s.total_value)))
        at.steps.push({ date: s.recorded_at.slice(0, 10), amount: change });
      else at.moved += change;
    }
    before = s;
  }
  return months;
}
