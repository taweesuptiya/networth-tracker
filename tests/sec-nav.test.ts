import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchSecNav, pickLatestNav, pickProject } from "../src/lib/sec-nav.ts";

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status });

function fakeFetch(routes: Record<string, () => Response>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error(`unexpected ${url}`);
    return routes[key]();
  };
  return { fetcher, calls };
}

const today = new Date("2026-12-21T03:00:00Z");

test("finds the active fund by its short name and prefers it over a closed one", () => {
  const profiles = {
    data: [
      { proj_id: "M0001_2550", proj_abbr_name: "K-FIRMF", fund_status: "CA" },
      { proj_id: "M0002_2560", proj_abbr_name: "K-FIRMF", fund_status: "RG" },
      { proj_id: "M0003_2560", proj_abbr_name: "K-FIXED", fund_status: "RG" },
    ],
  };
  assert.deepEqual(pickProject(profiles, "k-firmf"), { projId: "M0002_2560", cls: undefined });
});

test("finds a share class nested under its fund", () => {
  const profiles = [
    { proj_id: "M0100_2563", proj_abbr_name: "TAIRMF", classes: [{ class_abbr_name: "TAIRMF-A" }, { class_abbr_name: "TAIRMF-B" }] },
  ];
  assert.deepEqual(pickProject(profiles, "TAIRMF-A"), { projId: "M0100_2563", cls: "TAIRMF-A" });
});

test("latest NAV wins, and only the asked-for class counts", () => {
  const nav = {
    data: [
      { nav_date: "2026-12-17", class_abbr_name: "TAIRMF-A", last_val: 14.2 },
      { nav_date: "2026-12-18", class_abbr_name: "TAIRMF-B", last_val: 9.9 },
      { nav_date: "2026-12-18", class_abbr_name: "TAIRMF-A", last_val: "14.31" },
    ],
  };
  assert.deepEqual(pickLatestNav(nav, "TAIRMF-A"), { price: 14.31, asOf: "2026-12-18" });
});

test("reads other likely NAV field names", () => {
  assert.deepEqual(pickLatestNav([{ nav_date: "2026-12-18T00:00:00", nav_per_unit: 11.6644 }]), {
    price: 11.6644,
    asOf: "2026-12-18",
  });
});

test("full fetch: sends the key in the header, never in the URL, and returns the NAV", async () => {
  const { fetcher, calls } = fakeFetch({
    "/v2/fund/general-info/profiles": () => json([{ proj_id: "P1", proj_abbr_name: "SCBSFF" }]),
    "/v2/fund/daily-info/nav": () => json([{ nav_date: "2026-12-18", last_val: 21.7392 }]),
  });
  const r = await fetchSecNav("SCBSFF", { apiKey: "k-123", fetcher, today, base: "https://api.example" });
  assert.deepEqual(r, { price: 21.7392, currency: "THB", source: "sec", asOf: "2026-12-18" });
  assert.equal(calls.length, 2);
  for (const c of calls) {
    assert.equal(c.headers["Ocp-Apim-Subscription-Key"], "k-123");
    assert.ok(!c.url.includes("k-123"));
  }
  assert.ok(calls[1].url.includes("proj_id=P1"));
  assert.ok(calls[1].url.includes("start_nav_date=2026-12-11"));
  assert.ok(calls[1].url.includes("end_nav_date=2026-12-21"));
});

test("no key: does nothing", async () => {
  const saved = process.env.SEC_API_KEY;
  delete process.env.SEC_API_KEY;
  const r = await fetchSecNav("X", { fetcher: async () => { throw new Error("should not fetch"); } });
  assert.deepEqual(r, { error: "SEC_API_KEY not set" });
  if (saved) process.env.SEC_API_KEY = saved;
});

test("errors name the HTTP status, and unknown fields are listed without values", async () => {
  const denied = fakeFetch({ "/profiles": () => json({ message: "denied" }, 401) });
  assert.deepEqual(await fetchSecNav("AAA", { apiKey: "k", fetcher: denied.fetcher, today }), {
    error: "SEC profiles HTTP 401 for AAA",
  });

  const odd = fakeFetch({
    "/profiles": () => json([{ proj_id: "P9", proj_abbr_name: "BBB" }]),
    "/nav": () => json({ data: [{ when: "2026-12-18", amount: 5 }] }),
  });
  const r = await fetchSecNav("BBB", { apiKey: "k", fetcher: odd.fetcher, today });
  assert.ok("error" in r && r.error.includes("row=[when,amount]"));
  assert.ok("error" in r && !r.error.includes("2026-12-18"));
});

test("no NAV in range (204) is reported", async () => {
  const { fetcher } = fakeFetch({
    "/profiles": () => json([{ proj_id: "P7", proj_abbr_name: "CCC" }]),
    "/nav": () => json(null, 204),
  });
  assert.deepEqual(await fetchSecNav("CCC", { apiKey: "k", fetcher, today }), {
    error: "SEC has no NAV in the last 10 days for CCC",
  });
});
