import "server-only";
import { FUND_LIST } from "@/lib/chart-rules/group.js";
import { readingOf, resultOf, SPANS } from "@/lib/chart-rules/record.js";
import { getCompanyRating } from "@/lib/company-rating";
import { beforeResearch, makeResearch, saveResearch, type NewRecord } from "@/lib/research";
import { inTurn } from "@/lib/in-turn";
import { reportsOf, STOCKS } from "@/lib/scorecard";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCloses, fetchDaily, fetchIntraday, TICKER_RE } from "@/lib/yahoo";

// The daily record: every reading of every stock we follow, for every holding time, saved after the close
// and compared with what happened 1 to 252 trading days later. The rows are made in chart-rules/record.js,
// the totals in the database (migration 20261226000000_daily_record.sql), the page is /admin/record.

/** Raise this when any formula or rule that ends up in the record changes, so old and new can be told apart. */
export const RECORD_VERSION = 2; // 2: since December 27, 2026 it keeps the direction instead of what we told owners and others to do

const MARKET = "SPY";
const FUNDS = [...new Set([MARKET, "QQQ", "VOO", "VTI", "DIA", "IWM", ...FUND_LIST])];
/** Stocks worked on together, and stocks saved together. */
const AT_ONCE = 6, SAVE = 18;
/** Stop when the database is this full: Supabase's free plan has room for 500 MB, and the rest of the site needs some. */
export const FULL = 420e6;
/** Yahoo refusing this many stocks in a row means it wants us to stop. */
const REFUSED = 12;

type Row = Record<string, unknown>;
type Due = { symbol: string; made_on: string; span: number; side: number | null; aim: number | null; stop: number | null; own_aim: number | null; own_stop: number | null /* from version 1 only */ };
type Bar = { t: string | number; o: number; h: number; l: number; c: number; v: number };
type Db = ReturnType<typeof createAdminClient>;

const toBars = (rows: (string | number)[][]) => rows.map((a) => ({ t: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] }) as Bar);

/** All candles of one stock. `gone` when Yahoo answers that it has no such stock, as opposed to not answering. */
async function candles(sym: string): Promise<{ src: Record<string, Bar[]> | null; name: string; gone: boolean }> {
  try {
    const [d, ...rest] = await Promise.all([fetchDaily(sym), ...["1h", "15m", "5m"].map((tf) => fetchIntraday(sym, tf).catch((e) => { if (refused(e)) throw e; return []; }))]);
    return { src: { "1d": toBars(d.rows), "1h": toBars(rest[0]), "15m": toBars(rest[1]), "5m": toBars(rest[2]) }, name: d.name, gone: false };
  } catch (e) {
    return { src: null, name: sym, gone: !refused(e) };
  }
}
const refused = (e: unknown) => !(e instanceof Error && /^upstream 40[04]|^no data|^not a US/.test(e.message));

/** Every stock any member follows, owns or gets emails about. Only the tickers: who it was is not kept. */
export async function membersStocks(db: Db): Promise<string[]> {
  const out = new Set<string>();
  const read = async (table: string, col: string) => {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(table).select(col).range(from, from + 999);
      if (error) return; // a part of the site that is not set up
      for (const r of data as unknown as Record<string, string | string[]>[]) for (const s of [r[col]].flat()) if (TICKER_RE.test(s) && !s.endsWith("-USD")) out.add(s);
      if (data.length < 1000) return;
    }
  };
  await Promise.all([read("watchlists", "symbols"), read("holdings", "symbol"), read("broker_holdings", "symbol"), read("alerts", "symbol")]);
  return [...out];
}

async function call<T>(db: Db, name: string, args?: Row): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(/PGRST202|42883/.test(error.code) ? "The daily record is not set up yet. Run supabase/migrations/20261226000000_daily_record.sql in Supabase." : error.message);
  return data as T;
}

export type RecordResult = { day: string; saved: number; scored: number; left: number; /** new research records (src/lib/research.ts), how many could not be made, and why the last one could not */ research?: number; missed?: number; why?: string; note: string };

/**
 * Saves the last close's readings for every stock that does not have them yet and checks the older ones whose
 * time is over. It stops by itself after `seconds`; the next run goes on where it stopped.
 */
export async function runRecord(seconds = 240): Promise<RecordResult> {
  const until = Date.now() + seconds * 1000, db = createAdminClient();
  const market = (await fetchCloses([MARKET])).get(MARKET);
  if (!market) throw new Error("No market prices.");
  const days = market.days, day = days.at(-1)!;
  const { done, all } = await call<{ done: string[]; all: string[] }>(db, "record_symbols", { day });
  if ((await call<number>(db, "record_room")) > FULL) return { day, saved: 0, scored: 0, left: 0, note: "Nothing was saved: the database is almost full. Get a larger Supabase plan, or raise FULL in src/lib/record.ts if you already have one." };
  if (market.open) return { day, saved: 0, scored: 0, left: 0, note: "The market is open. Readings are saved after the close." };

  const spy = await fetchDaily(MARKET), spyBars = toBars(spy.rows) as (Bar & { t: string })[];
  // For some hours after the close Yahoo has the day without its price.
  if (spyBars.at(-1)?.t !== day) return { day, saved: 0, scored: 0, left: 0, note: `Yahoo does not have the final prices of ${day} yet. The next run tries again.` };

  const have = new Set(done), funds = new Set(FUNDS);
  const todo = [...new Set([...FUNDS, ...STOCKS.map(([s]) => s), ...(await membersStocks(db)), ...all])].filter((s) => !have.has(s));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const due = SPANS.map((span) => ({ span, until: days.at(-1 - span) })).filter((x) => x.until);

  const miss = (n: number) => (e: unknown) => { missed += n; why = e instanceof Error ? e.message : "unknown"; return null; };
  let saved = 0, scored = 0, research = 0, missed = 0, why: string | undefined, at = 0, bad = 0, note = "";
  while (at < todo.length && !note) {
    if (Date.now() > until) { note = "Out of time. The next run goes on from here."; break; }
    const part = todo.slice(at, at + SAVE);
    const [reports, open, before] = await Promise.all([
      reportsOf(part.filter((s) => !funds.has(s)), today).catch(() => null),
      call<Due[]>(db, "record_due", { symbols: part, due }),
      beforeResearch(db, part, day).catch(miss(part.length)),
    ]);
    const readings: Row[] = [], signals: Row[] = [], results: Row[] = [], records: NewRecord[] = [];
    await inTurn(part, Math.ceil(SAVE / AT_ONCE), async (few) => {
      for (const symbol of few) {
        const { src, name, gone } = await candles(symbol);
        if (!src && !gone) { bad++; continue; }
        bad = 0;
        for (const d of open) if (d.symbol === symbol) { const r = resultOf(d, days, src); if (r) results.push(r); }
        if (!src || src["1d"].at(-1)?.t !== day || src["1d"].length < 2) continue;
        const rating = await getCompanyRating(symbol).catch(() => null);
        const x = readingOf({ symbol, src, market: spyBars, fund: funds.has(symbol), reports: reports?.get(symbol) ?? null, letter: rating?.letter ?? rating?.group ?? null, place: rating?.place == null ? null : Math.round(rating.place), version: RECORD_VERSION });
        readings.push(x.reading); signals.push(...x.signals);
        // a stock whose research can't be made is still part of the daily record
        const known = reports?.get(symbol), made = before && (await makeResearch({ symbol, name, src, market: spyBars, fund: funds.has(symbol), rating, reports: known ?? null, before }).catch(miss(1)));
        if (made) records.push(made);
      }
    });
    // The time may have come close to the next opening while loading.
    if (Date.now() >= market.nextOpen) { note = "The market has opened. Readings are saved after the close."; break; }
    saved += await call<number>(db, "record_save", { readings, signals, results });
    scored += results.length;
    research += (await saveResearch(db, records).catch(miss(records.length))) ?? 0;
    at += part.length;
    if (bad >= REFUSED) note = "Yahoo stopped answering. The next run goes on from here.";
  }
  while (Date.now() < until + 30_000 && (await call<number>(db, "record_totals")) > 0);
  return { day, saved, scored, left: Math.max(0, todo.length - at), research, missed, why, note: note || `Saved ${saved} stocks and checked ${scored} earlier readings.${todo.length > saved ? ` ${todo.length - saved} had no prices for this day.` : ""}` };
}

export type Total = { span: number; kind: string; role: number; part: string; /** starting days */ days: number; n: number; a: number; b: number | null; c: number | null };
export type RecordReport = {
  days: number; first: string | null; last: string | null; stocks: number; results: number; missing: number; bytes: number; database: number;
  totals: Total[];
  daily: { day: string; n: number; a: number; b: number; c: number }[];
  surprises: { symbol: string; made_on: string; end_on: string; ended: number; steps: number; report: boolean | null }[];
};

/** Everything the page shows. Null before the migration is run. */
export async function getRecord(): Promise<RecordReport | null> {
  const { data, error } = await createAdminClient().rpc("record_report");
  if (!error) return data as RecordReport;
  if (["PGRST202", "42883"].includes(error.code)) return null;
  throw new Error(error.message);
}
