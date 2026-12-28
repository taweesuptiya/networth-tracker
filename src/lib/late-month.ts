// Spots a finished month whose statements are not all saved yet, so its low
// totals aren't read as a drop in spending. Pure functions with no imports, so
// tests can load this file directly.

export type MonthTx = { workspace_id: string; occurred_at: string };
export type LateMonth = { workspaceId: string; month: string; saved: number; usual: number };

export const LOOK_BACK_MONTHS = 6;
const LATE_BELOW = 0.6;
const ENOUGH = 5; // with fewer payments a month, a small one says nothing

export const monthsBefore = (today: string, n: number) => {
  const [y, m] = today.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
};
const middle = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length === 0 ? 0 : s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// Payments are counted, not added up: one large payment can hide a missing card.
export function lateMonths(spending: MonthTx[], today: string): LateMonth[] {
  const month = monthsBefore(today, 1);
  const first = monthsBefore(today, LOOK_BACK_MONTHS);
  const counts = new Map<string, Map<string, number>>();
  for (const t of spending) {
    const m = t.occurred_at.slice(0, 7);
    if (m < first || m > month) continue;
    const c = counts.get(t.workspace_id) ?? new Map<string, number>();
    counts.set(t.workspace_id, c.set(m, (c.get(m) ?? 0) + 1));
  }
  return [...counts].flatMap(([workspaceId, c]) => {
    const saved = c.get(month) ?? 0;
    const usual = Math.round(middle([...c].filter(([m]) => m !== month).map(([, n]) => n)));
    return usual >= ENOUGH && saved < usual * LATE_BELOW ? [{ workspaceId, month, saved, usual }] : [];
  });
}

export const MOST_LEFT_OUT = 2;

// The day to compare full months from: the start of the oldest month that is
// still late, so an unfinished month never looks like a drop. `leftOut` lists
// those months, newest first.
export function settledDay(spending: MonthTx[], today: string): { day: string; leftOut: string[] } {
  const leftOut: string[] = [];
  let day = today;
  while (leftOut.length < MOST_LEFT_OUT && lateMonths(spending, day).length > 0) {
    leftOut.push(monthsBefore(day, 1));
    day = `${leftOut[leftOut.length - 1]}-01`;
  }
  return { day, leftOut };
}

const longMonth = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

// What the note says on a page that can leave late months out, with the link
// that switches. `href` takes whether the late months should be counted.
export function lateChoice(leftOut: string[], counted: boolean, href: (counted: boolean) => string) {
  const them = leftOut.length > 1 ? "them" : "it";
  return counted
    ? { text: "It is counted here, so the totals are off until its statements are in.", href: href(false), label: `Leave ${them} out` }
    : { text: `So the totals here leave ${[...leftOut].reverse().map(longMonth).join(" and ")} out.`, href: href(true), label: `Count ${them} anyway` };
}

// "2026", or "2026 before December" when its last months are left out.
export function yearCounted(year: string, leftOut: string[]): string {
  const oldest = leftOut.filter((m) => m.startsWith(year)).sort()[0];
  return oldest ? `${year} before ${longMonth(oldest)}` : year;
}
