// What each subscription really costs: the same service is written several ways
// on statements, so rows are grouped by service first. Pure functions with no
// imports, so tests can load this file directly.

export type SubscriptionTx = {
  id: string;
  workspace_id: string;
  account_id: string | null;
  occurred_at: string;
  description: string | null;
  amount: number;
  tx_type: string; // expense, or reimbursement for a refund
};

// Names that statements write in more than one way.
const SERVICES: [RegExp, string][] = [
  [/apple|itunes/i, "Apple"],
  [/netflix/i, "Netflix"],
  [/spotify/i, "Spotify"],
  [/anthropic|claude/i, "Claude"],
  [/beneat/i, "Beneat"],
  [/coway/i, "Coway"],
  [/disney/i, "Disney+"],
  [/kindle/i, "Kindle"],
  [/medium/i, "Medium"],
];

export function serviceName(description: string | null): string {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  for (const [pattern, name] of SERVICES) if (pattern.test(text)) return name;
  const words = text
    .replace(/\([^)]*\)/g, " ")
    .replace(/^(omise|2c2p|paid for|to)\s+/i, "")
    .split(/[\s*]+/)
    .filter((w) => w && !/\d/.test(w))
    .slice(0, 2)
    .join(" ");
  return words || "No description";
}

// Where each service is changed or cancelled.
const MANAGE: Record<string, string> = {
  Apple: "https://apps.apple.com/account/subscriptions",
  Netflix: "https://www.netflix.com/account",
  Spotify: "https://www.spotify.com/account",
  Claude: "https://claude.ai/settings/billing",
  "Disney+": "https://www.disneyplus.com/account",
  Medium: "https://medium.com/me/settings/membership",
};
export const manageLink = (service: string): string | null => MANAGE[service] ?? null;

export const WINDOW_MONTHS = 6;
// Monthly bills drift by a few days; past this with no charge, it has likely stopped.
export const QUIET_AFTER_DAYS = 45;
// A late statement explains this much silence; a card quiet for longer is not in use.
export const STATEMENT_LAG_DAYS = 45;
export const REPEAT_WITHIN_DAYS = 5;

export type SubscriptionStatus = "repeating" | "quiet" | "once";
export type Subscription = {
  service: string;
  status: SubscriptionStatus; // once: charged in a single month, so maybe yearly
  lastYear: number; // the last 12 months, refunds off
  perMonth: number | null; // average over the last full months; null unless repeating
  monthsCharged: number; // of the last 12 months
  lastDate: string;
  lastAmount: number;
};
export type RepeatCharge = {
  service: string;
  amount: number;
  first: string;
  second: string;
  workspaces: [string, string];
};
export type SubscriptionSummary = {
  from: string; // first day of the 12 months
  services: Subscription[]; // repeating first, then costliest
  lastYear: number;
  perMonth: number; // repeating services only
  repeating: number;
  repeats: RepeatCharge[]; // same service and amount again within a few days, newest first
};

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const ORDER: SubscriptionStatus[] = ["repeating", "quiet", "once"];

// The first day of the 12 months ending today.
export function yearStart(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y - 1, m - 1, d + 1)).toISOString().slice(0, 10);
}

// The last day each account's records really reach, by account id, or workspace
// id for rows with no account. A few emailed receipts can come weeks before the
// statement, so a newest month with under a quarter of the rows of the month
// before it doesn't count.
export function recordedDays(
  transactions: { workspace_id: string; account_id: string | null; occurred_at: string }[],
  today: string
): Map<string, string> {
  const months = new Map<string, Map<string, { rows: number; last: string }>>();
  for (const t of transactions) {
    const day = String(t.occurred_at).slice(0, 10);
    if (day > today) continue;
    const key = t.account_id ?? t.workspace_id;
    const mine = months.get(key) ?? new Map<string, { rows: number; last: string }>();
    months.set(key, mine);
    const m = mine.get(day.slice(0, 7)) ?? { rows: 0, last: day };
    mine.set(day.slice(0, 7), { rows: m.rows + 1, last: day > m.last ? day : m.last });
  }
  return new Map(
    [...months].map(([key, mine]) => {
      const newest = [...mine].sort(([x], [y]) => y.localeCompare(x)).map(([, m]) => m);
      let i = 0;
      while (i + 1 < newest.length && newest[i].rows < newest[i + 1].rows / 4) i += 1;
      return [key, newest[i].last] as const;
    })
  );
}

export function summarizeSubscriptions(input: {
  transactions: SubscriptionTx[];
  today: string; // YYYY-MM-DD
  // From recordedDays: a card whose newest statement isn't in yet
  // must not make its subscriptions look stopped.
  recordedTo: Map<string, string>;
}): SubscriptionSummary {
  const { transactions, today, recordedTo } = input;
  const from = yearStart(today);
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const window = new Set(
    Array.from({ length: WINDOW_MONTHS }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7))
  );

  const groups = new Map<string, (SubscriptionTx & { day: string })[]>();
  for (const t of transactions) {
    const day = String(t.occurred_at).slice(0, 10);
    if (day < from || day > today) continue;
    const name = serviceName(t.description);
    groups.set(name, [...(groups.get(name) ?? []), { ...t, amount: Number(t.amount), day }]);
  }

  const services: Subscription[] = [];
  const repeats: RepeatCharge[] = [];
  const signed = (r: SubscriptionTx) => (r.tx_type === "expense" ? r.amount : r.tx_type === "reimbursement" ? -r.amount : 0);
  for (const [service, rows] of groups) {
    const charges = rows
      .filter((r) => r.tx_type === "expense")
      .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
    if (charges.length === 0) continue;
    const last = charges[charges.length - 1];
    const recorded = dayNumber(recordedTo.get(last.account_id ?? last.workspace_id) ?? today);
    const seenTo = Math.max(recorded, dayNumber(today) - STATEMENT_LAG_DAYS);
    const months = [...new Set(charges.map((r) => r.day.slice(0, 7)))].sort();
    const monthsCharged = months.length;
    // One charge after a long gap is a purchase, not a subscription coming back.
    const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
    const steady = monthsCharged > 1 && monthNumber(months[monthsCharged - 1]) - monthNumber(months[monthsCharged - 2]) <= 2;
    const status: SubscriptionStatus =
      monthsCharged < 2 ? "once" : !steady || seenTo - dayNumber(last.day) > QUIET_AFTER_DAYS ? "quiet" : "repeating";
    const inWindow = rows.filter((r) => window.has(r.day.slice(0, 7)));
    services.push({
      service,
      status,
      lastYear: rows.reduce((s, r) => s + signed(r), 0),
      perMonth: status === "repeating" ? inWindow.reduce((s, r) => s + signed(r), 0) / WINDOW_MONTHS : null,
      monthsCharged,
      lastDate: last.day,
      lastAmount: last.amount,
    });

    const previous = new Map<number, (typeof charges)[number]>();
    for (const c of charges) {
      const before = previous.get(c.amount);
      if (before && dayNumber(c.day) - dayNumber(before.day) <= REPEAT_WITHIN_DAYS) {
        repeats.push({
          service,
          amount: c.amount,
          first: before.day,
          second: c.day,
          workspaces: [before.workspace_id, c.workspace_id],
        });
      }
      previous.set(c.amount, c);
    }
  }

  services.sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.lastYear - a.lastYear || a.service.localeCompare(b.service)
  );
  return {
    from,
    services,
    lastYear: services.reduce((s, x) => s + x.lastYear, 0),
    perMonth: services.reduce((s, x) => s + (x.perMonth ?? 0), 0),
    repeating: services.filter((x) => x.status === "repeating").length,
    repeats: repeats.sort((a, b) => b.second.localeCompare(a.second) || b.amount - a.amount),
  };
}
