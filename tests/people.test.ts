import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePerson, summarizePeople, type PersonTx } from "../src/lib/people.ts";

let n = 0;
const row = (description: string, amount: number, direction = "debit", occurred_at = "2026-05-01"): PersonTx => ({
  id: String(++n).padStart(3, "0"),
  description,
  amount,
  direction,
  occurred_at,
});
const words = (d: string) => parsePerson(d)?.words.join(" ") ?? null;

test("strips banks, account numbers, titles and bank notes", () => {
  assert.equal(words("From X1111 MR. SOMCHAI JAID++ Transfer"), "somchai jaid");
  assert.equal(words("To SCB X2222 นางสาว สมหญิง ใจ++ Transfer"), "สมหญิง ใจ");
  assert.equal(words("From น.ส. สมหญิง ใจดี (KBank stmt)"), "สมหญิง ใจดี");
  assert.equal(words("To PromptPay X3333 MISSSOMSRI RAK++ Transfer"), "somsri rak");
  assert.equal(words("To MR SOMCHAI JAID"), "somchai jaid");
  assert.equal(words("Transfer from BAY นาย สมชาย ใจ"), "สมชาย ใจ");
});

test("ignores businesses, bare banks and other rows", () => {
  assert.equal(words("To X4444 SOME WALLET CO.,LTD++ X"), null);
  assert.equal(words("From TTB"), null);
  assert.equal(words("COFFEE SHOP BANGKOK"), null);
  assert.equal(words("Tokyo Ramen"), null);
});

test("joins cut-short names but keeps different surnames apart", () => {
  const s = summarizePeople([
    row("To SOMCHAI JAID", 100),
    row("From MR. SOMCHAI JAIDEE", 40, "credit", "2026-06-01"),
    row("To SOMCHAI", 10),
    row("To MALEE ONE", 5),
    row("To MALEE TWO", 6),
    row("To MALEE", 7),
  ]);
  assert.deepEqual(
    s.people.map((p) => [p.name, p.paid, p.received, p.times, p.last]),
    [
      ["Somchai Jaidee", 110, 40, 3, "2026-06-01"],
      ["Malee", 7, 0, 1, "2026-05-01"],
      ["Malee Two", 6, 0, 1, "2026-05-01"],
      ["Malee One", 5, 0, 1, "2026-05-01"],
    ]
  );
  assert.equal(s.paid - s.received, 88);
});

test("joins a surname spelled two ways, with the bare first name", () => {
  const s = summarizePeople([
    row("To MALEE KAMOLR", 1),
    row("From MALEE KAMONRAT", 2, "credit"),
    row("To MALEE", 4),
  ]);
  assert.deepEqual(s.people.map((p) => [p.name, p.paid, p.received]), [["Malee Kamonrat", 5, 2]]);
});

test("one account under a Thai and an English name is one person", () => {
  const s = summarizePeople([
    row("To SCB X2222 SOMYING JAI++ Transfer", 100),
    row("From SCB X2222 นางสาว สมหญิง ใจ++ Transfer", 30, "credit"),
    row("From นางสาว สมหญิง ใจดี (KBank stmt)", 20, "credit"),
  ]);
  assert.deepEqual(s.people.map((p) => [p.name, p.paid, p.received]), [["Somying Jai", 100, 50]]);
});

test("leaves out transfers to yourself", () => {
  assert.equal(summarizePeople([row("To SOMCHAI JAID", 100)], "somchai").people.length, 0);
});
