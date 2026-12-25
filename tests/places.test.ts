import { test } from "node:test";
import assert from "node:assert/strict";
import { placeWords, summarizePlaces, type PlaceTx } from "../src/lib/places.ts";

let n = 0;
const tx = (description: string | null, amount: number, o: Partial<PlaceTx> = {}): PlaceTx => ({ id: `t${String(++n).padStart(3, "0")}`, workspace_id: "p", occurred_at: "2026-03-09", description, amount, category: "Dining", ...o });
const names = (rows: PlaceTx[]) => summarizePlaces(rows).places.map((p) => [p.name, p.visits, p.total]);

test("cuts payment companies, city and branch off a name", () => {
  assert.deepEqual(placeWords("LPE*MACHRI BANGKOK"), ["machri"]);
  assert.deepEqual(placeWords("OMISE*MACHRI BANGKOK"), ["machri"]);
  assert.deepEqual(placeWords("WWW.GRAB.COM BANGKOK"), ["grab"]);
  assert.deepEqual(placeWords("GRABTAXI"), ["grab"]);
  assert.deepEqual(placeWords("CQK MALA HOTPOT(THONGL BANGKOK"), ["cqk", "mala"]);
  assert.deepEqual(placeWords("Paid for LinePay(ร้านกาแฟ สาขา 2)"), ["ร้านกาแฟ", "สาขา"]);
});

test("people, transfers and bills are not places", () => {
  for (const d of ["To SCB X41 SOMEONE", "Transfer out (X)", "Payment (MORPSW) 011", "Pay bill - electricity", "Pay for goods/services", "Cash Withdrawal ATM", "1234", null]) assert.deepEqual(placeWords(d), [], String(d));
  assert.deepEqual(placeWords("TOPS-CENTRAL PARK"), ["tops", "central"]);
  assert.deepEqual(summarizePlaces([tx("To SOMEONE", 70), tx("SHOP", 30)]).notPlaces, { count: 1, total: 70 });
});

test("longer names join the short one, but only on a whole word", () => {
  assert.deepEqual(names([tx("GIGLIO BANGKOK", 10), tx("GIGLIO CO", 20), tx("GIGLIO TRATTORIA FIORE", 5)]), [["Giglio", 3, 35]]);
  assert.deepEqual(names([tx("SILO BANGKOK", 10), tx("SILOM GRILL", 20)]), [["Silom Grill", 1, 20], ["Silo", 1, 10]]);
  assert.equal(names([tx("CHARM EATERY CO.,LTD.", 10), tx("CHARMEATERY AND BAR", 20)]).length, 1);
});

test("a charge saved in both workspaces is one visit", () => {
  const s = summarizePlaces([tx("SHOP", 50), tx("SHOP", 50, { workspace_id: "m", occurred_at: "2026-03-10" }), tx("SHOP", 50, { workspace_id: "m", occurred_at: "2026-03-20", category: "Travel" }), tx("SHOP", 50)]);
  assert.deepEqual([s.visits, s.total, s.savedTwice], [3, 150, 1]);
  assert.deepEqual([s.places[0].average, s.places[0].last, s.places[0].category], [50, "2026-03-20", "Dining"]);
  assert.deepEqual(summarizePlaces([]).places, []);
});
