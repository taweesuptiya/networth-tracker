// Thai fund NAV from the SEC Thailand open data API (v2, api.sec.or.th).
//
// Used as a second source when Finnomena refuses the server's request.
// Turned on only when the SEC_API_KEY environment variable is set (a free key
// from secopendata.sec.or.th). The key goes in the Ocp-Apim-Subscription-Key
// header and is never logged or put in a URL.
//
// Endpoints:
//   GET /v2/fund/general-info/profiles?project_info=<fund code>   -> proj_id
//   GET /v2/fund/daily-info/nav?proj_id=..&start_nav_date=..&end_nav_date=..
//
// The SEC has not published response samples where we could read them, so the
// parser accepts the field names the v1 API used (proj_abbr_name, last_val,
// nav_date) and a few likely v2 names. When it can't find a NAV it reports the
// field names it did see (never values), so a mismatch is quick to fix.

export type SecNavResult =
  | { price: number; currency: string; source: string; asOf?: string }
  | { error: string };

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const ABBR_FIELDS = [
  "proj_abbr_name",
  "abbr_name",
  "fund_abbr_name",
  "class_abbr_name",
  "fund_class_abbr_name",
  "class_name",
  "fund_class_name",
  "share_class",
];
const CLASS_FIELDS = ["class_abbr_name", "fund_class_abbr_name", "class_name", "fund_class_name", "share_class"];
const NAV_FIELDS = ["last_val", "nav_per_unit", "nav_value", "nav", "value"];
const DATE_FIELDS = ["nav_date", "date", "as_of_date"];
const INACTIVE = new Set(["CA", "LI", "SE", "EX", "CANCELLED", "LIQUIDATED"]);

const projCache = new Map<string, { projId: string; cls?: string }>();

function rowsOf(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json as Record<string, unknown>[];
  if (json && typeof json === "object") {
    const o = json as Record<string, unknown>;
    for (const k of ["data", "items", "results", "records", "value"]) {
      const v = o[k];
      if (Array.isArray(v)) return v as Record<string, unknown>[];
      if (v && typeof v === "object") {
        const inner = rowsOf(v);
        if (inner.length) return inner;
      }
    }
  }
  return [];
}

function keysOf(json: unknown): string {
  const rows = rowsOf(json);
  const top = json && typeof json === "object" && !Array.isArray(json) ? Object.keys(json).join(",") : "array";
  const row = rows[0] ? Object.keys(rows[0]).join(",") : "none";
  return `top=[${top}] row=[${row}]`;
}

const norm = (s: unknown) => String(s ?? "").trim().toUpperCase();

function firstNumber(row: Record<string, unknown>, fields: string[]): number | null {
  for (const f of fields) {
    const n = Number(row[f]);
    if (row[f] != null && row[f] !== "" && Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function firstDate(row: Record<string, unknown>): string | null {
  for (const f of DATE_FIELDS) {
    const v = row[f];
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  }
  return null;
}

// Pick the fund (and class, if the code names a class) from a profiles search.
export function pickProject(json: unknown, code: string): { projId: string; cls?: string } | null {
  const want = norm(code);
  const rows = rowsOf(json);
  const matches: { projId: string; cls?: string; active: boolean }[] = [];
  const consider = (row: Record<string, unknown>, parentId?: string) => {
    const projId = row.proj_id ?? row.project_id ?? parentId;
    if (projId == null) return;
    for (const f of ABBR_FIELDS) {
      if (norm(row[f]) === want) {
        const status = norm(row.fund_status ?? row.status);
        matches.push({
          projId: String(projId),
          cls: CLASS_FIELDS.includes(f) ? String(row[f]) : undefined,
          active: !INACTIVE.has(status),
        });
        return;
      }
    }
    // Some responses nest the share classes under the fund.
    for (const k of ["classes", "fund_classes", "class_list"]) {
      const list = row[k];
      if (Array.isArray(list)) for (const c of list) consider(c as Record<string, unknown>, String(projId));
    }
  };
  for (const r of rows) consider(r);
  if (matches.length === 0) return null;
  const best = matches.find((m) => m.active) ?? matches[0];
  return { projId: best.projId, cls: best.cls };
}

// Latest NAV in a daily-info response, for the class when one is given.
export function pickLatestNav(json: unknown, cls?: string): { price: number; asOf: string } | null {
  let rows = rowsOf(json);
  if (cls) {
    const withClass = rows.filter((r) => CLASS_FIELDS.some((f) => r[f] != null));
    if (withClass.length) rows = withClass.filter((r) => CLASS_FIELDS.some((f) => norm(r[f]) === norm(cls)));
  }
  let best: { price: number; asOf: string } | null = null;
  for (const r of rows) {
    const price = firstNumber(r, NAV_FIELDS);
    const asOf = firstDate(r);
    if (price == null || !asOf) continue;
    if (!best || asOf > best.asOf) best = { price, asOf };
  }
  return best;
}

function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}

export async function fetchSecNav(
  code: string,
  opts: { apiKey?: string; base?: string; fetcher?: Fetcher; today?: Date } = {}
): Promise<SecNavResult> {
  const apiKey = opts.apiKey ?? process.env.SEC_API_KEY;
  if (!apiKey) return { error: "SEC_API_KEY not set" };
  const base = (opts.base ?? process.env.SEC_API_BASE ?? "https://api.sec.or.th").replace(/\/$/, "");
  const doFetch: Fetcher = opts.fetcher ?? ((u, i) => fetch(u, i));
  const init: RequestInit = {
    headers: { "Ocp-Apim-Subscription-Key": apiKey, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  };

  try {
    let proj = projCache.get(norm(code));
    if (!proj) {
      const res = await doFetch(`${base}/v2/fund/general-info/profiles?project_info=${encodeURIComponent(code)}`, init);
      if (!res.ok) return { error: `SEC profiles HTTP ${res.status} for ${code}` };
      const json = await res.json().catch(() => null);
      const found = pickProject(json, code);
      if (!found) return { error: `SEC has no fund named ${code} (${keysOf(json)})` };
      proj = found;
      projCache.set(norm(code), proj);
    }

    const today = opts.today ?? new Date();
    const start = new Date(today.getTime() - 10 * 86_400_000);
    const qs = new URLSearchParams({ proj_id: proj.projId, start_nav_date: ymd(start), end_nav_date: ymd(today) });
    const res = await doFetch(`${base}/v2/fund/daily-info/nav?${qs}`, init);
    if (res.status === 204) return { error: `SEC has no NAV in the last 10 days for ${code}` };
    if (!res.ok) return { error: `SEC nav HTTP ${res.status} for ${code}` };
    const json = await res.json().catch(() => null);
    const nav = pickLatestNav(json, proj.cls);
    if (!nav) return { error: `Could not read SEC NAV for ${code} (${keysOf(json)})` };
    return { price: nav.price, currency: "THB", source: "sec", asOf: nav.asOf };
  } catch (e) {
    return { error: `SEC ${code}: ${e instanceof Error ? e.message : String(e)}` };
  }
}
