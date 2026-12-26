import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { findPages, PAGE_GROUPS } from "../src/lib/pages.ts";

const listed = PAGE_GROUPS.flatMap((g) => g.pages.map((p) => p.href));

test("every page is listed once, and every listed page exists", () => {
  const app = new URL("../src/app/", import.meta.url);
  const real = readdirSync(app, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/page.tsx`, app)))
    .map((d) => `/${d.name}`)
    .filter((p) => p !== "/login" && p !== "/pages");
  assert.deepEqual([...listed].sort(), ["/", ...real].sort());
});

test("finds a page by any words, in any order", () => {
  const hrefs = (q: string) => findPages(PAGE_GROUPS, q).flatMap((g) => g.pages.map((p) => p.href));
  assert.ok(hrefs("Loan end").includes("/payoff"));
  assert.ok(hrefs("DUPLICATE").includes("/saved-twice"));
  assert.deepEqual(hrefs("zzz"), []);
  assert.equal(hrefs("  ").length, listed.length);
});
