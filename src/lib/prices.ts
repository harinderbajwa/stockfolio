import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fetchDaily, fetchIntraday, TtlCache, type DailyRow, type IntradayRow } from "@/lib/yahoo";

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

export const INTRADAY_TTL: Record<string, number> = { "5m": 5 * 60_000, "15m": 10 * 60_000, "1h": 30 * 60_000 };
const intraday = Object.fromEntries(Object.entries(INTRADAY_TTL).map(([k, ttl]) => [k, new TtlCache<IntradayRow[]>(ttl, 300)]));

/** Closed intraday candles for one of the INTRADAY_TTL time frames. */
export async function getIntraday(sym: string, tf: string): Promise<IntradayRow[]> {
  const cache = intraday[tf], hit = cache.get(sym);
  if (hit) return hit;
  try {
    const rows = await fetchIntraday(sym, tf);
    cache.set(sym, rows);
    return rows;
  } catch (e) {
    const old = cache.get(sym, true);
    if (old) return old;
    throw e;
  }
}
