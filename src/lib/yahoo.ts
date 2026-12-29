import "server-only";
import type { Company, Series } from "@/lib/market";
import type { Past } from "@/lib/results";
import { nightPrice } from "@/lib/night.mjs";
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
  events?: { splits?: Record<string, { date: number; numerator: number; denominator: number }> };
  indicators: { quote: { open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] }[] };
};

/** Raw chart data for one symbol. */
export async function fetchChart(sym: string, range: string, interval: string, events = ""): Promise<ChartResult> {
  const url = `${BASE}/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false${events && `&events=${events}`}`;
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
  return { name: res.meta.longName || res.meta.shortName || sym, rows: closedDays(res) };
}

/** Closed daily candles from one day up to, but not including, another, also years ago. Per share as counted today, after all splits. */
export async function fetchDays(sym: string, from: string, to: string): Promise<DailyRow[]> {
  const body = await getJson(`${BASE}/v8/finance/chart/${encodeURIComponent(sym)}?period1=${Date.parse(from) / 1000}&period2=${Date.parse(to) / 1000}&interval=1d&includePrePost=false`);
  const res = body?.chart?.result?.[0];
  if (!res?.meta) throw new Error("no data");
  return closedDays(res);
}

function closedDays(res: ChartResult): DailyRow[] {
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
  return rows;
}

/** Robinhood opened in 2013, so no trade in its reports is older. */
const FIRST_TRADES = Date.UTC(2013, 0, 1) / 1000;

/** Closes since 2013 with splits and dividends. Closes and dividends are per share as counted today, after all splits. */
export async function fetchPast(sym: string): Promise<Past> {
  const body = await getJson(`${BASE}/v8/finance/chart/${encodeURIComponent(sym)}?period1=${FIRST_TRADES}&period2=${Math.floor(Date.now() / 1000)}&interval=1d&includePrePost=false&events=div,splits`);
  const res = body?.chart?.result?.[0];
  if (!res?.meta) throw new Error("no data");
  if (res.meta.currency !== "USD") throw new Error("not priced in dollars");
  const offset = res.meta.gmtoffset ?? -5 * 3600, now = Date.now() / 1000;
  const day = (ts: number) => new Date((ts + offset) * 1000).toISOString().slice(0, 10);
  const out: Past = { days: [], closes: [], splits: [], dividends: [] };
  (res.timestamp ?? []).forEach((ts: number, i: number) => {
    const c = res.indicators.quote[0].close?.[i];
    if (!(c > 0) || ts + 6.5 * 3600 > now || day(ts) === out.days.at(-1)) return;
    out.days.push(day(ts));
    out.closes.push(c);
  });
  type Split = { date: number; numerator: number; denominator: number };
  for (const x of Object.values(res.events?.splits ?? {}) as Split[]) if (x.numerator > 0 && x.denominator > 0) out.splits.push([day(x.date), x.numerator / x.denominator]);
  for (const x of Object.values(res.events?.dividends ?? {}) as { date: number; amount: number }[]) if (x.amount > 0) out.dividends.push([day(x.date), x.amount]);
  out.splits.sort(); out.dividends.sort();
  return out;
}

export type Quote = { s: string; price: number; prev: number | null; /** when that price was made, in seconds since 1970 */ at: number | null; /** the market is open now */ open: boolean; /** an ETF, which already spreads money over many companies */ fund: boolean; /** latest trade outside regular hours, while the market is closed */ ext: Extended | null; /** lowest price of that trading day, and when the day began */ low: { price: number; since: number } | null };

/**
 * Latest regular price, previous close and any later pre-market, after-hours or overnight price, for up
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
    const ext = m.hasPrePostMarketData && m.regularMarketTime
      ? latestExtended(res.timestamp ?? [], res.indicators?.quote?.[0]?.close ?? [], m.regularMarketTime, hours, now) : null;
    const night = m.hasPrePostMarketData ? nightPrice(m.fulldayPrice, m.regularMarketPrice, ext?.price ?? null, now, m.currentTradingPeriod?.pre?.start) : null;
    out.push({
      s: r.symbol, price: m.regularMarketPrice, prev: typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : null, fund: m.instrumentType === "ETF",
      at: m.regularMarketTime ?? null, open: !!hours && now >= hours.start && now < hours.end,
      ext: night == null ? ext : { price: night, at: null, session: "night" },
      low: typeof m.regularMarketDayLow === "number" && hours && hours.start <= (m.regularMarketTime ?? 0) ? { price: m.regularMarketDayLow, since: hours.start } : null,
    });
  }
  return out;
}

export type Closes = {
  /** every trading day up to the last close, oldest first */ days: string[];
  /** day to closing price; a day without a price is left out */ closes: Map<string, number>;
  /** the market is open now */ open: boolean;
  /** when the next session after the last close opens at the earliest, in ms */ nextOpen: number;
};

/** Five years of daily closes for up to 20 symbols in one request. */
export async function fetchCloses(symbols: string[]): Promise<Map<string, Closes>> {
  const body = await getJson(`${BASE}/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=5y&interval=1d`);
  if (!Array.isArray(body?.spark?.result)) throw new Error("no closes");
  const out = new Map<string, Closes>(), now = Date.now() / 1000;
  for (const r of body.spark.result) {
    const res = r?.response?.[0], m = res?.meta, hours = m?.currentTradingPeriod?.regular, close: (number | null)[] = res?.indicators?.quote?.[0]?.close ?? [];
    if (!hours) continue;
    const open = now >= hours.start && now < hours.end, offset = m.gmtoffset ?? -5 * 3600;
    const days: string[] = [], closes = new Map<string, number>();
    (res.timestamp ?? []).forEach((ts: number, i: number, all: number[]) => {
      const last = i === all.length - 1;
      if (last && open && ts >= hours.start) return; // today's candle is still forming
      const day = new Date((ts + offset) * 1000).toISOString().slice(0, 10);
      if (days.at(-1) === day) return;
      days.push(day);
      // For some hours after the close Yahoo has the day without its price, which is then in the summary.
      const c = close[i] ?? (last && m.regularMarketTime >= ts ? m.regularMarketPrice : null);
      if (typeof c === "number" && c > 0) closes.set(day, c);
    });
    if (days.length) out.set(r.symbol, { days, closes, open, nextOpen: (hours.start > now ? hours.start : hours.start + 86_400) * 1000 });
  }
  return out;
}

/** Daily prices, two years unless asked otherwise, for up to 20 symbols of any kind, up to and with the latest price. */
export async function fetchTrends(symbols: string[], range: "2y" | "6mo" = "2y"): Promise<Map<string, Series>> {
  const body = await getJson(`${BASE}/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=${range}&interval=1d`);
  if (!Array.isArray(body?.spark?.result)) throw new Error("no prices");
  const out = new Map<string, Series>(), now = Date.now() / 1000;
  for (const r of body.spark.result) {
    const res = r?.response?.[0], m = res?.meta, close: (number | null)[] = res?.indicators?.quote?.[0]?.close ?? [];
    if (!(m?.regularMarketPrice > 0) || !m.regularMarketTime) continue;
    const day = (ts: number) => new Date((ts + (m.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10), last = day(m.regularMarketTime), hours = m.currentTradingPeriod?.regular;
    const days: string[] = [], prices: number[] = [];
    (res.timestamp ?? []).forEach((ts: number, i: number) => {
      const d = day(ts), c = close[i];
      if (typeof c !== "number" || !(c > 0) || d >= last || d === days.at(-1)) return;
      days.push(d); prices.push(c);
    });
    days.push(last); prices.push(m.regularMarketPrice);
    if (days.length > 1) out.set(r.symbol, { day: last, days, prices, open: !!hours && now >= hours.start && now < hours.end });
  }
  return out;
}

/** The largest US-listed companies of one of Yahoo's sector lists, with their market value and move of the day. */
export async function fetchLargest(list: string): Promise<Company[]> {
  const body = await getJson(`${BASE}/ws/screeners/v1/finance/screener/predefined/saved?scrIds=${list}&count=25&formatted=false&fields=symbol,shortName,marketCap,regularMarketChangePercent`);
  const quotes = body?.finance?.result?.[0]?.quotes;
  if (!Array.isArray(quotes)) throw new Error("no companies");
  return quotes
    .filter((q) => typeof q?.symbol === "string" && q.marketCap > 0 && typeof q.regularMarketChangePercent === "number")
    .map((q) => ({ s: q.symbol, name: String(q.shortName ?? q.symbol), cap: q.marketCap, move: q.regularMarketChangePercent / 100 }));
}

/** The newest headlines that Yahoo files under a symbol of any kind, unsorted by what they are about. */
export async function fetchHeadlines(sym: string): Promise<Headline[]> {
  const body = await getJson(`${BASE}/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=0&newsCount=50&enableFuzzyQuery=false`);
  if (!Array.isArray(body?.news)) throw new Error("no news");
  return body.news
    .map((n: Record<string, unknown>) => ({ title: String(n.title ?? "").trim(), url: String(n.link ?? ""), publisher: String(n.publisher ?? ""), at: Number(n.providerPublishTime) }))
    .filter((n: Headline) => n.title && n.url.startsWith("https://") && n.at > 0);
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

export type Headline = { title: string; publisher: string; url: string; /** seconds since 1970 */ at: number };

/** First words that many company names share, so on their own they do not point at one company. */
const COMMON = new Set(["advanced", "american", "applied", "capital", "energy", "first", "general", "global", "international", "national", "public", "royal", "southern", "united", "western"]);
const FORMS = /^(inc|corp|corporation|company|co|ltd|limited|plc|holdings?|group|trust|the|and|sa|nv|ag)$/i;

/** Whether a headline is about this company, and not one that only lists its ticker among many. */
export function aboutCompany(title: string, tickers: string[], sym: string, name: string): boolean {
  if (tickers[0] === sym || (sym.length > 2 && new RegExp(`\\b${sym.replace(/[.]/g, "\\.")}\\b`).test(title))) return true;
  const words = name.replace(/[,.()]/g, " ").split(/\s+/).filter((w) => w && !FORMS.test(w));
  if (!words.length) return false;
  const short = words[0].length > 3 && !COMMON.has(words[0].toLowerCase()) ? words[0] : words.slice(0, 2).join(" ");
  return short.length > 3 && title.toLowerCase().includes(short.toLowerCase());
}

/**
 * All headlines about one company among the 50 newest that Yahoo files under it. `reach` is how far back
 * those 50 go: only about a day for the largest companies, so before that a missing headline means nothing.
 */
export async function fetchCompanyNews(sym: string, name: string): Promise<{ items: Headline[]; reach: number | null; name: string; /** all 50, also those not about it */ all: Headline[] }> {
  const body = await getJson(`${BASE}/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=1&newsCount=50&enableFuzzyQuery=false`);
  if (!Array.isArray(body?.news)) throw new Error("no news");
  if (!name && body.quotes?.[0]?.symbol === sym) name = String(body.quotes[0].longname ?? ""); // a stock whose name we don't have
  const seen = new Set<string>(), items: Headline[] = [], all: Headline[] = [];
  let reach: number | null = null;
  for (const n of body.news) {
    const title = String(n.title ?? "").trim(), url = String(n.link ?? ""), tickers = Array.isArray(n.relatedTickers) ? n.relatedTickers : [], at = Number(n.providerPublishTime);
    if (!(at > 0)) continue;
    reach = Math.min(reach ?? at, at);
    if (title && url.startsWith("https://")) all.push({ title, url, publisher: String(n.publisher ?? ""), at });
    if (!title || !url.startsWith("https://") || seen.has(title) || !tickers.includes(sym) || !aboutCompany(title, tickers, sym, name)) continue;
    seen.add(title);
    items.push({ title, url, publisher: String(n.publisher ?? ""), at });
  }
  return { items: items.sort((a, b) => b.at - a.at), reach, name, all };
}

/** The newest headlines about one company from the last two weeks, at most three. */
export async function fetchNews(sym: string, name: string): Promise<Headline[]> {
  const since = Date.now() / 1000 - 14 * 86_400;
  return (await fetchCompanyNews(sym, name)).items.filter((n) => n.at >= since).slice(0, 3);
}

/** The sector and industry Yahoo puts a company in. Null for a fund. */
export async function fetchIndustry(sym: string): Promise<{ sector: string; industry: string } | null> {
  const body = await getJson(`${BASE}/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=6&newsCount=0&listsCount=0&enableFuzzyQuery=false`);
  if (!Array.isArray(body?.quotes)) throw new Error("no answer");
  const q = body.quotes.find((x: { symbol?: string }) => x.symbol === sym);
  return q?.sector ? { sector: String(q.sector), industry: String(q.industry ?? "") } : null;
}

const DAY = 86_400_000;

/** The last month in steps of five minutes, before and after hours too. t: when the five minutes start. */
export async function fetchFives(sym: string): Promise<{ t: number; c: number }[]> {
  const r = (await getJson(`${BASE}/v8/finance/chart/${encodeURIComponent(sym)}?range=1mo&interval=5m&includePrePost=true`))?.chart?.result?.[0], c = r?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(r?.timestamp) || !Array.isArray(c)) throw new Error("no data");
  return r.timestamp.flatMap((t: number, i: number) => (c[i] ? [{ t, c: c[i] }] : []));
}

/** Days ("2027-01-28") a company reports earnings between two moments, at most a year apart. Yahoo lists a coming
 * report only once its date is set, so an empty list does not mean that none is close. */
async function reportDays(sym: string, from: number, to: number): Promise<string[]> {
  const body = await getJson(`${BASE}/ws/screeners/v1/finance/calendar-events?modules=earnings&lang=en-US&region=US&startDate=${from}&endDate=${to}&countPerDay=25&tickersFilter=${encodeURIComponent(sym)}`);
  const days = body?.finance?.result?.earnings;
  if (!Array.isArray(days)) throw new Error("no calendar");
  return days.filter((d) => /^\d{4}-\d\d-\d\d$/.test(d?.timestampString) && d.records?.some((r: { ticker?: string }) => r.ticker === sym)).map((d) => d.timestampString);
}

/** The past reports of about two and a half years, oldest first, and the next one if its date is set. */
export async function fetchReports(sym: string): Promise<{ past: string[]; next: string | null }> {
  const now = Date.now(), today = new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  // Yahoo answers for at most a year at a time
  const parts = await Promise.all([[-900, -600], [-600, -300], [-300, 0], [0, 100]].map(([a, b]) => reportDays(sym, now + a * DAY, now + b * DAY)));
  const days = [...new Set(parts.flat())].sort();
  return { past: days.filter((d) => d < today), next: days.find((d) => d >= today) ?? null };
}

/**
 * US economic reports people follow, by how Yahoo names their main figure, in plain words. The
 * order is the order on a day: the ones that say most about the whole economy first. Later
 * revisions of a report ("R MM", "Revised") are left out.
 */
const REPORTS: [RegExp, string][] = [
  [/^FOMC Decision/, "Fed interest rate decision"],
  [/^Non-Farm Payrolls/, "Jobs report"],
  [/^(Core )?CPI (MM|YY)/, "Inflation (CPI)"],
  [/^Core PCE Price Index/, "Inflation the Fed watches (core PCE)"],
  [/^(Personal Income|Consumption, Adjusted)/, "Personal income and spending"],
  [/^GDP (Advance|2nd Estimate|Prelim|Final)/, "Economic growth (GDP)"],
  [/^Retail Sales/, "Retail sales"],
  [/^PPI Final Demand/, "Prices companies charge (PPI)"],
  [/^Durable Goods(?!, R)/, "Durable goods orders"],
  [/^Initial Jobless Clm/, "Weekly jobless claims"],
  [/^JOLTS/, "Job openings (JOLTS)"],
  [/^ADP National Employment/, "Private jobs (ADP)"],
  [/^ISM Manufacturing PMI/, "Factory survey (ISM)"],
  [/^ISM N-Mfg PMI/, "Services survey (ISM)"],
  [/^New Home Sales/, "New home sales"],
  [/^Existing Home Sales/, "Existing home sales"],
  [/^Pending (Homes|Sales)/, "Pending home sales"],
  [/^Housing Starts/, "Housing starts"],
  [/^(Mortgage Market Index|MBA )/, "Mortgage applications (MBA)"],
  [/^Consumer Confidence/, "Consumer confidence"],
  [/^U Mich Sentiment/, "Consumer sentiment (Michigan)"],
  [/^Industrial Production/, "Factory output"],
  [/^Factory Orders/, "Factory orders"],
  [/^Construction Spending/, "Construction spending"],
  [/^International Trade/, "Foreign trade"],
];

export type EconDay = { day: string; names: string[] };

const nyDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * The US economic reports from one day to another, day by day; without days, the next seven days.
 * Yahoo knows them from about a month ago to about three weeks ahead.
 */
export async function fetchEconomic(first = nyDay(Date.now()), last = nyDay(Date.now() + 7 * DAY)): Promise<EconDay[]> {
  const body = await getJson(`${BASE}/ws/screeners/v1/finance/calendar-events?modules=economicEvents&lang=en-US&region=US&startDate=${Date.parse(first) - DAY}&endDate=${Date.parse(last) + 2 * DAY}&countPerDay=100&economicEventsHighImportanceOnly=false&economicEventsRegionFilter=US`);
  // without any events in these days Yahoo leaves the list out
  const days = body?.finance?.result && (body.finance.result.economicEvents ?? []);
  if (!Array.isArray(days)) throw new Error("no calendar");
  return days
    .filter((d) => /^\d{4}-\d\d-\d\d$/.test(d?.timestampString) && d.timestampString >= first && d.timestampString <= last)
    .map((d) => {
      const events: string[] = (d.records ?? []).filter((r: { countryCode?: string }) => r.countryCode === "US").map((r: { event?: string }) => String(r.event ?? ""));
      return { day: d.timestampString as string, names: REPORTS.filter(([re]) => events.some((e) => re.test(e))).map(([, name]) => name) };
    })
    .filter((d) => d.names.length)
    .sort((a, b) => (a.day < b.day ? -1 : 1));
}

export type Report = {
  s: string; name: string; day: string;
  /** before the market opens, after it closes, or not known */ when: "before" | "after" | null;
  /** profit per share, and what analysts expected */ actual: number | null; expected: number | null;
};

/** The earnings reports of these companies from one day to another, at most a year apart. */
export async function fetchReportsOf(symbols: string[], first: string, last: string): Promise<Report[]> {
  const parts = Array.from({ length: Math.ceil(symbols.length / 20) }, (_, i) => symbols.slice(i * 20, i * 20 + 20));
  const bodies = await Promise.all(parts.map((p) => getJson(`${BASE}/ws/screeners/v1/finance/calendar-events?modules=earnings&lang=en-US&region=US&startDate=${Date.parse(first) - DAY}&endDate=${Date.parse(last) + 2 * DAY}&countPerDay=100&tickersFilter=${p.map(encodeURIComponent).join(",")}`)));
  const own = new Set(symbols), num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null), out = new Map<string, Report>();
  for (const body of bodies) {
    const days = body?.finance?.result && (body.finance.result.earnings ?? []);
    if (!Array.isArray(days)) throw new Error("no calendar");
    for (const d of days) {
      const day = String(d?.timestampString);
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || day < first || day > last) continue;
      for (const r of d.records ?? []) if (own.has(r.ticker)) out.set(r.ticker + day, {
        s: r.ticker, name: String(r.companyShortName || r.ticker), day, when: r.startDateTimeType === "BMO" ? "before" : r.startDateTimeType === "AMC" ? "after" : null,
        actual: num(r.epsActual), expected: num(r.epsEstimate),
      });
    }
  }
  return [...out.values()].sort((a, b) => (a.day + a.s < b.day + b.s ? -1 : 1));
}

/** How many shares one share has become since a moment, because of stock splits. 1 without any. */
export async function splitsSince(sym: string, since: Date): Promise<number> {
  const res = await fetchChart(sym, "5y", "1d", "split");
  return Object.values(res.events?.splits ?? {}).filter((x) => x.date * 1000 > since.getTime()).reduce((t, x) => t * (x.numerator / x.denominator), 1);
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
