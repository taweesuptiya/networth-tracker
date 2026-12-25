// Transactions as a CSV file that opens cleanly in Excel and Google Sheets.
// Pure functions with no imports, so tests can load this file directly.

export type ExportTx = {
  occurred_at: string;
  description: string | null;
  amount: number;
  currency: string;
  direction: string; // credit is money in
  tx_type: string;
  category: string | null;
  account_id: string | null;
  principal_amount: number | null;
};

const HEAD = ["Date", "Description", "Money in", "Money out", "Currency", "Type", "Category", "Account", "Loan principal"];

// A spreadsheet runs a cell starting with one of these as a formula, and
// descriptions come from outside, so such text gets a leading apostrophe.
const FORMULA = /^[\s]*[=+\-@]|^[\t\r\n]/;

function text(value: string | null | undefined): string {
  const raw = value ?? "";
  const safe = FORMULA.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const amount = (n: number | null) => (n == null ? "" : Number(n).toFixed(2));

export function transactionsToCsv(rows: ExportTx[], accountNames: Map<string, string>): string {
  const lines = rows.map((t) =>
    [
      t.occurred_at.slice(0, 10),
      text(t.description),
      t.direction === "credit" ? amount(t.amount) : "",
      t.direction === "credit" ? "" : amount(t.amount),
      text(t.currency),
      text(t.tx_type),
      text(t.category),
      text(t.account_id ? accountNames.get(t.account_id) : ""),
      amount(t.principal_amount),
    ].join(",")
  );
  // The byte order mark tells Excel the file is UTF-8, so Thai text survives.
  return "\uFEFF" + [HEAD.join(","), ...lines].join("\r\n") + "\r\n";
}

// Plain letters only: the workspace name ends up in a response header.
export function exportFileName(workspace: string, year: string): string {
  const slug = workspace.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
  return `transactions-${slug}-${year}.csv`;
}

export type ExportFile = { workspaceId: string; year: string; count: number; moneyIn: number; moneyOut: number };

export function listExportFiles(
  rows: { workspace_id: string; occurred_at: string; amount: number; direction: string }[]
): ExportFile[] {
  const files = new Map<string, ExportFile>();
  for (const t of rows) {
    const year = t.occurred_at.slice(0, 4);
    const key = `${t.workspace_id}|${year}`;
    const f = files.get(key) ?? { workspaceId: t.workspace_id, year, count: 0, moneyIn: 0, moneyOut: 0 };
    f.count += 1;
    if (t.direction === "credit") f.moneyIn += Number(t.amount);
    else f.moneyOut += Number(t.amount);
    files.set(key, f);
  }
  return Array.from(files.values()).sort((a, b) => b.year.localeCompare(a.year));
}
