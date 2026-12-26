// Categories saved under more than one name, which split totals and miss the
// budget line. Pure functions with no imports, so tests can load this directly.

export const JOIN_TYPES = ["expense", "reimbursement"];
// Undo sends every moved row back, so one move is kept to a sensible size.
export const MAX_ROWS = 300;

export type JoinTx = { workspace_id: string; amount: number; tx_type: string; category: string | null };
export type JoinAlias = { workspace_id: string; alias: string; category: string };
export type CategoryRow = {
  name: string;
  rows: number;
  spent: number; // after money paid back
  budgeted: boolean;
  into: string | null; // the name it should probably have
  why: "alias" | "spelling" | null;
};

const key = (s: string) => s.trim().toLowerCase();
// "Bills" and "bill" are one word; "Joint dining" and "Dining" aren't.
export const sameWord = (a: string, b: string) => key(a).replace(/s$/, "") === key(b).replace(/s$/, "");

export function categoryRows(input: {
  workspaceId: string;
  transactions: JoinTx[]; // every workspace
  aliases: JoinAlias[];
  budgetLabels: string[]; // of this workspace
}): CategoryRow[] {
  const { workspaceId, transactions, aliases, budgetLabels } = input;
  const mine = new Map<string, { rows: number; spent: number }>();
  const everywhere = new Map<string, number>();
  for (const t of transactions) {
    const name = t.category?.trim();
    if (!name || !JOIN_TYPES.includes(t.tx_type)) continue;
    everywhere.set(name, (everywhere.get(name) ?? 0) + 1);
    if (t.workspace_id !== workspaceId) continue;
    const c = mine.get(name) ?? { rows: 0, spent: 0 };
    c.rows += 1;
    c.spent += t.tx_type === "expense" ? Number(t.amount) : -Number(t.amount);
    mine.set(name, c);
  }
  const budgets = new Set(budgetLabels.map(key));
  const aliasOf = (name: string) =>
    aliases.find((a) => a.workspace_id === workspaceId && key(a.alias) === key(name))?.category.trim() ?? null;

  return [...mine]
    .map(([name, c]): CategoryRow => {
      const row = { name, ...c, budgeted: budgets.has(key(name)), into: null, why: null };
      const alias = aliasOf(name);
      if (alias && alias !== name) return { ...row, into: alias, why: "alias" };
      if (row.budgeted) return row;
      // A budget line's name wins, then the name used most.
      const label = budgetLabels.find((l) => sameWord(l, name));
      if (label) return { ...row, into: label.trim(), why: "spelling" };
      const used = [...everywhere]
        .filter(([other, n]) => other !== name && sameWord(other, name) && n > (everywhere.get(name) ?? 0) && !aliasOf(other))
        .sort((a, b) => b[1] - a[1])[0];
      return used ? { ...row, into: used[0], why: "spelling" } : row;
    })
    .sort((a, b) => Number(!a.into) - Number(!b.into) || a.rows - b.rows || a.name.localeCompare(b.name));
}

// Why one name can't become another, or null when it can.
export function joinError(from: string, into: string, aliases: { alias: string; category: string }[], budgeted: boolean): string | null {
  if (!from.trim() || !into.trim()) return "Choose the category to use.";
  if (from === into) return "Choose a different category.";
  const points = aliases.find((a) => key(a.alias) === key(into));
  if (points && key(points.category) !== key(into)) return `${into} is itself renamed to ${points.category}. Choose that one.`;
  const saved = aliases.find((a) => key(a.alias) === key(from));
  if (saved && key(saved.category) !== key(into)) return `${from} is already set to become ${saved.category}. Change that on Accounts first.`;
  if (budgeted && !saved) return `${from} has its own budget line, so it stays.`;
  return null;
}
