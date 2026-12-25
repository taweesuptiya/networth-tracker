import { test } from "node:test";
import assert from "node:assert/strict";
import { exportFileName, listExportFiles, transactionsToCsv, type ExportTx } from "../src/lib/export-csv.ts";

const tx = (o: Partial<ExportTx> = {}): ExportTx => ({ occurred_at: "2026-11-02", description: "Shop", amount: 1234.5, currency: "THB", direction: "debit", tx_type: "expense", category: "Dining", account_id: null, principal_amount: null, ...o });
const line = (o: Partial<ExportTx>) => transactionsToCsv([tx(o)], new Map([["a1", "Card, main"]])).split("\r\n")[1];

test("money in and out get their own columns, with account name and principal", () => {
  assert.equal(line({}), "2026-11-02,Shop,,1234.50,THB,expense,Dining,,");
  assert.equal(line({ direction: "credit", category: null }), "2026-11-02,Shop,1234.50,,THB,expense,,,");
  assert.equal(line({ account_id: "a1", principal_amount: 80 }), '2026-11-02,Shop,,1234.50,THB,expense,Dining,"Card, main",80.00');
  assert.equal(line({ account_id: "gone" }).endsWith("Dining,,"), true);
});

test("commas, quotes, line breaks and Thai text survive", () => {
  assert.match(line({ description: 'A "B", C' }), /,"A ""B"", C",/);
  assert.ok(transactionsToCsv([tx({ description: "ร้านกาแฟ\nสาขา 2" })], new Map()).includes('"ร้านกาแฟ\nสาขา 2"'));
  assert.equal(transactionsToCsv([], new Map()).charCodeAt(0), 0xfeff);
});

test("text that a spreadsheet would run is made plain", () => {
  for (const d of ["=1+1", "+66 81", "-5", "@SUM(A1)", " =1", "\t=1"]) assert.match(line({ description: d }), /^2026-11-02,"?'/, d);
  assert.match(line({ category: "=1" }), /,'=1,/);
});

test("file names are plain and files are counted by workspace and year", () => {
  assert.equal(exportFileName('Our "home"\r\n', "2026"), "transactions-our-home-2026.csv");
  assert.equal(exportFileName("บ้าน", "2026"), "transactions-workspace-2026.csv");
  const row = (workspace_id: string, occurred_at: string, direction: string) => ({ workspace_id, occurred_at, direction, amount: 5 });
  assert.deepEqual(listExportFiles([row("p", "2025-12-31", "debit"), row("p", "2026-01-01", "credit"), row("p", "2026-01-02", "debit")]), [
    { workspaceId: "p", year: "2026", count: 2, moneyIn: 5, moneyOut: 5 },
    { workspaceId: "p", year: "2025", count: 1, moneyIn: 0, moneyOut: 5 },
  ]);
});
