// Payees you always file the same way, which the import rules would file
// differently or not at all. Pure functions with no imports, so tests can load
// this file directly.

export type FiledTx = {
  id: string;
  workspace_id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: "credit" | "debit";
  tx_type: string;
  category: string | null;
  linked_tx_id: string | null;
  target_workspace_id: string | null;
  principal_amount: number | null;
};
// What the current rules do with a description; null when none matches.
export type Outcome = { tx_type: string; category: string | null; priority: number } | null;
export type RuleIdea = {
  key: string;
  workspaceId: string;
  pattern: string; // text the description contains
  direction: "credit" | "debit";
  txType: string;
  category: string;
  priority: number;
  times: number;
  lastDate: string;
  now: { tx_type: string; category: string | null } | null; // what the rules do today
};

export const MIN_TIMES = 3;
export const RECENT_DAYS = 180;
const PRIORITY = 200; // where the app's own one-shop rules sit
const MIN_LETTERS = 4;

const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000;
// The part that stays the same: no bracketed note, reference number or spacing.
const base = (d: string | null) => (d ?? "").split("(")[0].replace(/\s+/g, " ").trim();
const payee = (d: string | null) => base(d).toLowerCase().replace(/[\d*#]+/g, " ").replace(/\s+/g, " ").trim();
const letters = (s: string) => s.replace(/[^\p{L}]/gu, "").length;
const same = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

// The longest start every description shares.
function sharedStart(list: string[]): string {
  let start = list[0];
  for (const s of list) {
    let i = 0;
    while (i < start.length && i < s.length && start[i].toLowerCase() === s[i].toLowerCase()) i += 1;
    start = start.slice(0, i);
  }
  return start.trim();
}

export function findRuleIdeas<T extends FiledTx>(
  transactions: T[],
  today: string,
  outcome: (tx: T) => Outcome
): RuleIdea[] {
  const groups = new Map<string, T[]>();
  for (const t of transactions) {
    const name = payee(t.description);
    if (letters(name) < MIN_LETTERS) continue;
    const key = `${t.workspace_id}|${t.direction}|${name}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const ideas: RuleIdea[] = [];
  for (const [key, rows] of groups) {
    const [first] = rows;
    const settled =
      rows.length >= MIN_TIMES &&
      !!first.category?.trim() &&
      first.tx_type !== "auto" &&
      // Moves between workspaces and loan payments split into interest need
      // more than a category to be right.
      rows.every(
        (t) =>
          !t.linked_tx_id &&
          !t.target_workspace_id &&
          t.principal_amount == null &&
          t.tx_type === first.tx_type && same(t.category, first.category)
      );
    if (!settled) continue;
    const lastDate = rows.reduce((d, t) => (t.occurred_at > d ? t.occurred_at : d), "").slice(0, 10);
    if (day(today) - day(lastDate) > RECENT_DAYS) continue;

    const pattern = sharedStart(rows.map((t) => base(t.description)));
    if (letters(pattern) < MIN_LETTERS) continue;
    // Never suggest text that would also catch a payment filed another way.
    const clash = transactions.some(
      (t) =>
        t.workspace_id === first.workspace_id &&
        t.direction === first.direction &&
        (t.description ?? "").toLowerCase().includes(pattern.toLowerCase()) &&
        (t.tx_type !== first.tx_type || !same(t.category, first.category))
    );
    if (clash) continue;

    const now = rows.map(outcome);
    if (now.every((o) => o && o.tx_type === first.tx_type && same(o.category, first.category))) continue;
    const matched = now.filter((o): o is NonNullable<Outcome> => !!o);
    ideas.push({
      key,
      workspaceId: first.workspace_id,
      pattern,
      direction: first.direction,
      txType: first.tx_type,
      category: first.category!.trim(),
      // Rules run lowest number first, so go just ahead of the one that differs.
      priority: Math.min(PRIORITY, ...matched.map((o) => o.priority - 1)),
      times: rows.length,
      lastDate,
      now: matched[0] ? { tx_type: matched[0].tx_type, category: matched[0].category } : null,
    });
  }
  return ideas.sort((a, b) => b.times - a.times || a.key.localeCompare(b.key));
}
