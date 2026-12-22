import "server-only";
import { latestExtended, type Extended } from "@/lib/session";

// Server-side helpers for Yahoo Finance's public chart, spark and search endpoints.
// Yahoo is unofficial and not licensed for redistribution: fine for the prototype,
// to be replaced by a licensed feed before launch. Results are cached in memory.

const BASE = "https://query1.finance.yahoo.com";
const HEADERS = { "user-agent": "Mozilla/5.0" };

/** Ticker symbols we accept from users: letters, digits, dot and dash (BRK-B, BF.B). */
export const TICKER_RE = /^[A-Z][A-Z0-9.-]{0,15}$/;

/** US exchanges as Yahoo names them (Nasdaq tiers, NYSE, NYSE American, NYSE Arca, Cboe BZX). */
export const US_EXCHANGES = new Set(["NMS", "NGM", "NCM", "NAS", "NYQ", "NYS", "ASE", "PCX", "BTS", "BATS"]);
const TYPES = new Set(["EQUITY", "ETF"]);

/** A tiny time-limited cache with a size cap, so one busy user cannot grow it forever. */
export class TtlCache<T> {
  private map = new Map<string, { at: number; value: T }>();
  constructor(private ttl: number, private max = 500) {}
  get(key: string, allowStale = false): T | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (!allowStale && Date.now() - hit.at > this.ttl) return undefined;
    return hit.value;
  }
  set(key: string, value: T) {
    this.map.delete(key);
    this.map.set(key, { at: Date.now(), value });
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

async function getJson(url: string) {
  const r = await fetch(url, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  return r.json();
}

export type ChartResult = {
  meta: {
    symbol: string;
    currency?: string;
    exchangeName?: string;
    fullExchangeName?: string;
    instrumentType?: string;
    longName?: string;
    shortName?: string;
    gmtoffset?: number;
    regularMarketPrice?: number;
    chartPreviousClose?: number;
  };
  timestamp?: number[];
  indicators: { quote: { open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] }[] };
};

/** Raw chart data for one symbol. */
export async function fetchChart(sym: string, range: string, interval: string): Promise<ChartResult> {
  const url = `${BASE}/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`;
  const body = await getJson(url);
  const res = body?.chart?.result?.[0];
  if (!res?.meta) throw new Error("no data");
  return res as ChartResult;
}

/** True for a US-listed stock or ETF priced in dollars. */
export function isUsListing(meta: ChartResult["meta"]): boolean {
  return meta.currency === "USD" && US_EXCHANGES.has(meta.exchangeName ?? "") && TYPES.has(meta.instrumentType ?? "");
}

export type DailyRow = [string, number, number, number, number, number];

/** Five years of closed daily candles, as [date, open, high, low, close, volume]. */
export async function fetchDaily(sym: string): Promise<{ name: string; rows: DailyRow[] }> {
  const res = await fetchChart(sym, "5y", "1d");
  if (!isUsListing(res.meta)) throw new Error("not a US stock or ETF");
  const q = res.indicators.quote[0];
  const offset = res.meta.gmtoffset ?? -5 * 3600;
  const now = Date.now() / 1000;
  const rows: DailyRow[] = [];
  (res.timestamp ?? []).forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if ([o, h, l, c].some((x) => x == null || !isFinite(x))) return;
    if (ts + 6.5 * 3600 > now) return; // today's candle is still forming
    const day = new Date((ts + offset) * 1000).toISOString().slice(0, 10);
    if (rows.length && rows[rows.length - 1][0] === day) return;
    rows.push([day, +o.toFixed(4), +h.toFixed(4), +l.toFixed(4), +c.toFixed(4), q.volume[i] || 0]);
  });
  return { name: res.meta.longName || res.meta.shortName || sym, rows };
}

export type Quote = { s: string; price: number; prev: number | null; /** when that price was made, in seconds since 1970 */ at: number | null; /** the market is open now */ open: boolean; /** an ETF, which already spreads money over many companies */ fund: boolean; /** latest trade outside regular hours, while the market is closed */ ext: Extended | null };

/**
 * Latest regular price, previous close and any later pre-market or after-hours price, for up
 * to 20 symbols in one request. The 5 minute candles are there for the last of these: they
 * say when the trade was made, which Yahoo's own summary fields do not.
 */
export async function fetchQuotes(symbols: string[]): Promise<Quote[]> {
  const url = `${BASE}/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=1d&interval=5m&includePrePost=true`;
  const body = await getJson(url);
  const out: Quote[] = [], now = Date.now() / 1000;
  for (const r of body?.spark?.result ?? []) {
    const res = r?.response?.[0], m = res?.meta;
    if (!m || typeof m.regularMarketPrice !== "number") continue;
    const hours = m.currentTradingPeriod?.regular;
    out.push({
      s: r.symbol, price: m.regularMarketPrice, prev: typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : null, fund: m.instrumentType === "ETF",
      at: m.regularMarketTime ?? null, open: !!hours && now >= hours.start && now < hours.end,
      ext: m.hasPrePostMarketData && m.regularMarketTime
        ? latestExtended(res.timestamp ?? [], res.indicators?.quote?.[0]?.close ?? [], m.regularMarketTime, hours, now) : null,
    });
  }
  return out;
}

export type Match = { s: string; n: string; x: string };

/** Ticker or company-name search, limited to US stocks and ETFs. */
export async function searchTickers(q: string): Promise<Match[]> {
  const url = `${BASE}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0&listsCount=0&enableFuzzyQuery=false`;
  const body = await getJson(url);
  const out: Match[] = [];
  for (const it of body?.quotes ?? []) {
    if (!TYPES.has(it.quoteType) || !US_EXCHANGES.has(it.exchange)) continue;
    const s = String(it.symbol || "").toUpperCase();
    if (!TICKER_RE.test(s)) continue;
    out.push({ s, n: it.longname || it.shortname || s, x: it.exchDisp || it.exchange });
  }
  return out;
}

export type IntradayRow = [number, number, number, number, number, number];

/** How far back each intraday interval goes, and its length in seconds. */
export const INTRADAY: Record<string, { range: string; secs: number }> = {
  "5m": { range: "60d", secs: 300 },
  "15m": { range: "60d", secs: 900 },
  "1h": { range: "2y", secs: 3600 },
};

/**
 * Closed intraday candles as [time, open, high, low, close, volume]. Time is seconds since
 * 1970 shifted to New York local time, so a chart drawn in UTC shows exchange hours.
 */
export async function fetchIntraday(sym: string, tf: string): Promise<IntradayRow[]> {
  const iv = INTRADAY[tf];
  if (!iv) throw new Error("unknown interval");
  const res = await fetchChart(sym, iv.range, tf);
  if (!res.timestamp) throw new Error("no rows");
  if (!isUsListing(res.meta) && sym !== "BTC-USD") throw new Error("not a US stock or ETF");
  const q = res.indicators.quote[0];
  const offset = res.meta.gmtoffset ?? -5 * 3600;
  const now = Date.now() / 1000;
  const rows: IntradayRow[] = [];
  res.timestamp.forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if ([o, h, l, c].some((x) => x == null || !isFinite(x))) return;
    if (ts + iv.secs > now) return; // still forming
    rows.push([ts + offset, +o.toFixed(4), +h.toFixed(4), +l.toFixed(4), +c.toFixed(4), q.volume[i] || 0]);
  });
  return rows;
}
