import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Past } from "@/lib/results";
import { fetchDaily, fetchIntraday, fetchPast, TtlCache, type DailyRow, type IntradayRow } from "@/lib/yahoo";

// Candles with their caches, shared by the chart routes and the portfolio so both always
// read the same prices. A few main tickers also have a saved snapshot on disk, used when
// Yahoo cannot be reached (and for BTC-USD, which is not a US stock).

const DIR = path.join(process.cwd(), "data", "prices");

export type Daily = { name: string; rows: DailyRow[] };
const daily = new TtlCache<Daily>(60 * 60_000, 300);
const saved = new TtlCache<Daily>(10 * 60_000, 50);
const misses = new TtlCache<true>(10 * 60_000, 1000);

/** The ticker is not one we have prices for, as opposed to prices being out of reach right now. */
export class NoSuchTicker extends Error {}

export const snapshotIndex = () => readFile(path.join(DIR, "index.json"), "utf8");

async function snapshot(sym: string): Promise<Daily | null> {
  try {
    const rows = JSON.parse(await readFile(path.join(DIR, `${sym}.json`), "utf8")) as DailyRow[];
    const names = JSON.parse(await snapshotIndex()) as { s: string; n: string }[];
    return { name: names.find((x) => x.s === sym)?.n ?? sym, rows };
  } catch {
    return null;
  }
}

/** Five years of closed daily candles. `sym` must already match TICKER_RE. */
export async function getDaily(sym: string): Promise<Daily> {
  const hit = daily.get(sym) ?? saved.get(sym);
  if (hit) return hit;
  if (misses.get(sym)) throw new NoSuchTicker(sym);
  try {
    const got = await fetchDaily(sym);
    if (got.rows.length < 2) throw new Error("too short");
    daily.set(sym, got);
    return got;
  } catch (e) {
    const old = daily.get(sym, true) ?? (await snapshot(sym));
    if (old) {
      saved.set(sym, old); // do not ask Yahoo again for a while
      return old;
    }
    if (e instanceof Error && /^upstream (5|429)|timeout|fetch failed/i.test(e.message)) throw e;
    misses.set(sym, true);
    throw new NoSuchTicker(sym);
  }
}

const pasts = new TtlCache<Past | null>(60 * 60_000, 600);

/** Everything since 2013, for looking back at trades. Null when there are no prices for this ticker; throws when they are out of reach right now. */
export async function getPast(sym: string): Promise<Past | null> {
  const hit = pasts.get(sym);
  if (hit !== undefined) return hit;
  try {
    const got = await fetchPast(sym);
    pasts.set(sym, got);
    return got;
  } catch (e) {
    const old = pasts.get(sym, true);
    if (old) return old;
    // Yahoo answers 404 for a ticker it does not know, and 400 for one without prices in these years
    if (!(e instanceof Error && /^upstream 40[04]|^no data|^not priced/.test(e.message))) throw e;
    pasts.set(sym, null);
    return null;
  }
}

/** How often a new candle can close, in ms. Hours count from 9:30, so theirs close on the half hour. */
export const INTRADAY_CLOSES: Record<string, number> = { "5m": 5 * 60_000, "15m": 15 * 60_000, "1h": 30 * 60_000 };
const YAHOO_DELAY = 10_000; // time for Yahoo to have a candle that just closed
type Bars = { rows: IntradayRow[]; /** which stretch between two closes they were fetched in */ slot: number };
const intraday = Object.fromEntries(Object.keys(INTRADAY_CLOSES).map((k) => [k, new TtlCache<Bars>(30 * 60_000, 300)]));

/** Closed intraday candles for one of the INTRADAY_CLOSES time frames, fetched again once a new one may have closed. */
export async function getIntraday(sym: string, tf: string): Promise<IntradayRow[]> {
  const cache = intraday[tf], hit = cache.get(sym), slot = Math.floor((Date.now() - YAHOO_DELAY) / INTRADAY_CLOSES[tf]);
  if (hit?.slot === slot) return hit.rows;
  try {
    const rows = await fetchIntraday(sym, tf);
    cache.set(sym, { rows, slot });
    return rows;
  } catch (e) {
    const old = cache.get(sym, true);
    if (old) return old.rows;
    throw e;
  }
}
