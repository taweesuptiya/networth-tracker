import YahooFinance from "yahoo-finance2";
import { FINNOMENA_HEADERS } from "./finnomena-headers";
import { fetchSecNav } from "./sec-nav";

const yahoo = new YahooFinance();

export type PriceResult =
  // asOf: the date the price is for (YYYY-MM-DD), when the source says so (fund NAV date).
  | { price: number; currency: string; source: string; asOf?: string }
  | { error: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchYahoo(symbol: string): Promise<PriceResult> {
  try {
    const q = (await yahoo.quote(symbol)) as {
      regularMarketPrice?: number;
      currency?: string;
    } | undefined;
    const price = q?.regularMarketPrice;
    const currency = q?.currency ?? "USD";
    if (typeof price !== "number") return { error: `No price for ${symbol}` };
    return { price, currency, source: "yahoo" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function fetchUsdToThb(): Promise<number | null> {
  const res = await fetchYahoo("THB=X");
  if ("error" in res) return null;
  return res.price;
}

// Thai mutual fund NAV via finnomena's public API.
// Response: { status, data: { fund_id, short_code, navs: [{ date, value, amount }, ...] } }
// Finnomena sometimes refuses or rate-limits server requests, so retry with backoff
// and report the HTTP status, which shows up in the cron's response and logs.
export async function fetchThaiFundNav(code: string): Promise<PriceResult> {
  const url = `https://www.finnomena.com/fn3/api/fund/v2/public/funds/${encodeURIComponent(code)}/nav/q?range=1M`;
  let lastErr = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(1500 * attempt);
    try {
      const res = await fetch(url, {
        headers: FINNOMENA_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        lastErr = `finnomena HTTP ${res.status} for ${code}`;
        if (res.status === 404) break; // wrong fund code: retrying won't help
        continue;
      }
      const json = await res.json().catch(() => null);
      const navs = json?.data?.navs;
      if (!Array.isArray(navs) || navs.length === 0) {
        lastErr = `No NAV data returned for ${code}`;
        break;
      }
      const last = navs[navs.length - 1];
      const price = Number(last?.value);
      if (!Number.isFinite(price) || price <= 0) {
        lastErr = `Could not parse NAV value for ${code}`;
        break;
      }
      const asOf = typeof last?.date === "string" ? last.date.slice(0, 10) : undefined;
      return { price, currency: "THB", source: "finnomena", asOf };
    } catch (e) {
      lastErr = `${code}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { error: lastErr || `NAV fetch failed for ${code}` };
}

// Thai fund NAV: the SEC's open data API first when SEC_API_KEY is set (it is
// made for servers), then Finnomena. Without the key this is Finnomena alone.
export async function fetchThaiFund(code: string): Promise<PriceResult> {
  if (!process.env.SEC_API_KEY) return fetchThaiFundNav(code);
  const sec = await fetchSecNav(code);
  if (!("error" in sec)) return sec;
  const fin = await fetchThaiFundNav(code);
  if (!("error" in fin)) return fin;
  return { error: `${sec.error}; ${fin.error}` };
}

export async function fetchPriceForSource(
  source: string,
  symbol: string | null
): Promise<PriceResult> {
  if (!symbol) return { error: "No symbol" };
  if (source === "yahoo") return fetchYahoo(symbol);
  if (source === "finnomena") return fetchThaiFund(symbol);
  return { error: `Unsupported source: ${source}` };
}
