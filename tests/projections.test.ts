import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateEol, initRows, sharePriceFx, DEFAULT_EOL_SETTINGS } from "../src/lib/eol-projection.ts";
import { defaultConfig, defaultMarriageConfig, project, projectMarriage } from "../src/lib/projection.ts";

test("share prices in USD are converted to THB", () => {
  assert.equal(sharePriceFx("USD", "THB", 32), 32);
  assert.equal(sharePriceFx("THB", "THB", 32), 1);
  assert.equal(sharePriceFx("usd", "THB", 32), 32);
});

test("EOL: share income uses the converted price", () => {
  const settings = { ...DEFAULT_EOL_SETTINGS, startNW: 0, returnRate: 0, defaultTaxRate: 0, defaultMonthlyCoL: 0 };
  const rows = initRows(settings);
  rows[0] = { ...rows[0], sharesVested: 10, sharePrice: 5 };
  const [first] = calculateEol({ ...settings, rows }, 32);
  assert.equal(first.stockValue, 10 * 5 * 32);
  assert.equal(first.netWorth, 1600);
});

test("EOL: one row per year to the end age", () => {
  const rows = initRows(DEFAULT_EOL_SETTINGS);
  const lastAge = rows[rows.length - 1].year - DEFAULT_EOL_SETTINGS.birthYear;
  assert.equal(lastAge, DEFAULT_EOL_SETTINGS.endAge);
});

test("Personal forecast: one row per month and net worth adds up", () => {
  const cfg = defaultConfig();
  const rows = project(cfg);
  assert.equal(rows.length, cfg.months);
  const r = rows[0];
  const sum = r.saving_balance + r.stock_balance + r.pvd_balance + r.ssf_rmf_balance + r.marriage_balance;
  assert.ok(Math.abs(sum - r.total_networth) < 1e-6);
});

test("Marriage forecast: net worth is savings plus condo equity", () => {
  const cfg = defaultMarriageConfig();
  const rows = projectMarriage(cfg);
  assert.equal(rows.length, cfg.months);
  for (const r of rows.slice(0, 3)) {
    assert.ok(Math.abs(r.saving_balance + r.equity - r.total_networth) < 1e-6);
  }
});
