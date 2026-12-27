import { test } from "node:test";
import assert from "node:assert/strict";
import { manageLink, recordedDays, serviceName, summarizeSubscriptions, yearStart, type SubscriptionTx } from "../src/lib/subscriptions.ts";

let n = 0;
const tx = (occurred_at: string, description: string, amount: number, tx_type = "expense"): SubscriptionTx => ({ id: `t${++n}`, workspace_id: "p", account_id: "card", occurred_at, description, amount, tx_type });
const run = (transactions: SubscriptionTx[], recorded = "2026-12-23") =>
  summarizeSubscriptions({ transactions, today: "2026-12-25", recordedTo: new Map([["card", recorded]]) });

test("one service, however the statement writes it", () => {
  for (const d of ["APPLE.COM/BILL", "APPLE.COM/BILL CORK", "APPLE.COM/BILL ITUNES.COM"]) assert.equal(serviceName(d), "Apple");
  assert.equal(serviceName("ANTHROPIC* CLAUDE SUB"), serviceName("CLAUDE.AI SUBSCRIPTION SAN FRANCISCO"));
  assert.equal(serviceName("OMISE beneat.co"), serviceName("BENEAT CO"));
  assert.equal(serviceName("Paid for STORYLOG"), "STORYLOG");
  assert.equal(serviceName("To X3925 LINE PAY (THAILAND)"), "LINE PAY");
  assert.equal(serviceName(null), "No description");
});

test("last 12 months in full, and a six-month average with refunds off", () => {
  assert.equal(yearStart("2026-12-25"), "2025-12-26");
  assert.equal(yearStart("2026-12-31"), "2026-01-01");
  const s = run([tx("2026-06-14", "NETFLIX", 419), tx("2026-11-14", "Netflix.com", 419), tx("2026-11-20", "NETFLIX refund", 119, "reimbursement"), tx("2026-12-14", "NETFLIX", 419), tx("2026-05-31", "NETFLIX", 100), tx("2025-12-25", "NETFLIX", 9999)]);
  const [x] = s.services;
  assert.equal(x.lastYear, 1238);
  assert.equal(x.perMonth, 719 / 6);
  assert.deepEqual([x.status, x.monthsCharged, x.lastDate, x.lastAmount], ["repeating", 4, "2026-12-14", 419]);
});

test("a yearly bill is one charge, never spread into a monthly average", () => {
  const s = run([tx("2026-07-18", "DIVEASSURE ASSOCIATION", 5148)]);
  assert.deepEqual([s.services[0].status, s.services[0].perMonth, s.lastYear, s.perMonth], ["once", null, 5148, 0]);
});

test("no recent charge: judged against that card's last recorded day, not today", () => {
  const rows = [tx("2026-10-05", "Spotify", 249), tx("2026-11-05", "Spotify", 249)];
  assert.equal(run(rows).services[0].status, "quiet"); // 48 days by 23 Dec
  assert.equal(run(rows, "2026-12-01").services[0].status, "repeating");
  // A card with nothing since March can't keep a March charge looking alive.
  const old = [tx("2026-02-05", "Disney PLUS", 263), tx("2026-03-05", "Disney PLUS", 2290)];
  assert.equal(run(old, "2026-03-26").services[0].status, "quiet");
  const noAccount = rows.map((r) => ({ ...r, account_id: null }));
  const s = summarizeSubscriptions({ transactions: noAccount, today: "2026-12-25", recordedTo: new Map([["p", "2026-12-08"]]) });
  assert.equal(s.services[0].status, "repeating");
});

test("flags the same amount again within five days, across workspaces too", () => {
  const s = run([tx("2026-11-12", "APPLE.COM/BILL", 399), tx("2026-11-16", "APPLE.COM/BILL CORK", 399), tx("2026-10-16", "APPLE.COM/BILL", 399), tx("2026-11-17", "APPLE.COM/BILL", 149), { ...tx("2026-03-05", "Disney PLUS", 2290), workspace_id: "m" }, tx("2026-03-04", "Disney PLUS", 2290)]);
  assert.deepEqual(s.repeats.map((r) => [r.service, r.first, r.second, r.workspaces.join()]), [["Apple", "2026-11-12", "2026-11-16", "p,p"], ["Disney+", "2026-03-04", "2026-03-05", "p,m"]]);
});

test("nothing recorded", () => {
  const s = run([]);
  assert.deepEqual([s.services.length, s.lastYear, s.perMonth, s.repeats.length], [0, 0, 0, 0]);
});

test("known services link to their account page, others don't", () => {
  assert.match(manageLink(serviceName("NETFLIX.COM SINGAPORE")) ?? "", /^https:\/\/www\.netflix\.com\//);
  assert.equal(manageLink("STORYLOG"), null);
});

test("a few early receipts don't make a card look up to date", () => {
  const month = (m: string, rows: number) => Array.from({ length: rows }, (_, i) => tx(`${m}-${String(i + 1).padStart(2, "0")}`, "Shop", 1));
  const early = [...month("2026-10", 20), ...month("2026-11", 24), tx("2026-12-25", "Receipt", 1), tx("2026-12-26", "Receipt", 1)];
  assert.equal(recordedDays(early, "2026-12-28").get("card"), "2026-11-24");
  assert.equal(recordedDays([...early, ...month("2026-12", 10)], "2026-12-28").get("card"), "2026-12-26");
  assert.equal(recordedDays(early, "2026-12-28").get("other"), undefined);
  // Rows after today, and rows with no account, which go by workspace.
  assert.equal(recordedDays([tx("2027-01-01", "x", 1), { ...tx("2026-12-01", "x", 1), account_id: null }], "2026-12-28").get("p"), "2026-12-01");
  const paid = [tx("2026-10-05", "Spotify", 249), tx("2026-11-05", "Spotify", 249)];
  const status = (rows: SubscriptionTx[]) =>
    summarizeSubscriptions({ transactions: paid, today: "2026-12-28", recordedTo: recordedDays(rows, "2026-12-28") }).services[0].status;
  assert.equal(status(early), "repeating");
  assert.equal(status([...early, ...month("2026-12", 10)]), "quiet");
});

test("one charge after a long gap is not a subscription again", () => {
  const status = (...days: string[]) => run(days.map((d) => tx(d, "Kindle", 100))).services[0].status;
  assert.equal(status("2026-04-05", "2026-04-15", "2026-12-04"), "quiet");
  assert.equal(status("2026-10-04", "2026-12-04"), "repeating"); // every second month
  assert.equal(run([tx("2025-12-28", "Kindle", 1), tx("2026-01-28", "Kindle", 1)], "2026-02-01").services[0].status, "quiet"); // long ago
});
