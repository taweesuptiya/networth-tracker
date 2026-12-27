import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { findPages, mainPageOf, PAGE_GROUPS } from "../src/lib/pages.ts";

const listed = PAGE_GROUPS.flatMap((g) => g.pages.map((p) => p.href));

test("every page is listed once, and every listed page exists", () => {
  const app = new URL("../src/app/", import.meta.url);
  const real = readdirSync(app, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/page.tsx`, app)))
    .map((d) => `/${d.name}`)
    .filter((p) => p !== "/login" && p !== "/pages");
  const main = PAGE_GROUPS.map((g) => g.href);
  assert.deepEqual([...listed, ...main].sort(), ["/", ...real].sort());
});

test("fewer than five main pages, and every tool opens from one", () => {
  assert.ok(PAGE_GROUPS.length < 5);
  for (const href of listed.filter((h) => h !== "/")) assert.ok(mainPageOf(href), href);
  assert.equal(mainPageOf("/"), null);
  assert.equal(mainPageOf("/own"), null);
});

test("finds a page by any words, in any order", () => {
  const hrefs = (q: string) => findPages(PAGE_GROUPS, q).flatMap((g) => g.pages.map((p) => p.href));
  assert.ok(hrefs("Loan end").includes("/payoff"));
  assert.ok(hrefs("DUPLICATE").includes("/saved-twice"));
  assert.deepEqual(hrefs("zzz"), []);
  assert.equal(hrefs("  ").length, listed.length);
});
