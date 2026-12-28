import "server-only";
import { createClient } from "@supabase/supabase-js";
import stocks from "../../data/scorecard/stocks.json";
import { MONTH, readRange, WEEK } from "@/lib/chart-rules/events.js";
import { QUARTER, readRisk } from "@/lib/chart-rules/risk.js";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";
import { saveFound } from "@/lib/find";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCloses, fetchReportsOf, TtlCache, type Closes } from "@/lib/yahoo";

// The public scorecard: once a week the ranges of the "How bumpy is it?" card are saved for a fixed
// list of stocks, and each is compared with the price when its time is over. The rules are written
// out on /scorecard; if one changes here, change it there too.

/** Raise this when the range formula (readRisk or readRange) changes, so old and new can be told apart. */
export const RANGE_VERSION = 1;
export const SPANS = [WEEK, MONTH, QUARTER] as const;
export type Span = (typeof SPANS)[number];
/** The stocks we keep score for, as [ticker, name]. Fixed, so nobody can pick the ones that went well. */
export const STOCKS = stocks as [string, string][];

const MARKET = "SPY";
/** Save nothing when prices for more than a tenth of the stocks are missing: better a day later than a skewed week. */
const ENOUGH = 0.9;
/** Trading days to keep looking for the last price of a stock before counting it as "no price". */
const PATIENCE = 10;
const DAY = 86_400_000;

export type SavedRange = { symbol: string; made_on: string; span: Span; low: number; high: number; ride: number; report: "yes" | "no" | "unknown" | null; version: number };
export type Outcome = { symbol: string; made_on: string; span: number; end_on: string; ended: number | null };

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
/** The Monday of a day's week. */
export const weekOf = (day: string) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
const round = (v: number) => Math.round(v * 1e5) / 1e5;

/** The ranges the app gives for one stock at its last close. `reports` is null when they could not be loaded. */
export function rangesFor(symbol: string, daily: { t: string; c: number }[], reports: { past: string[]; next: string | null } | null): SavedRange[] {
  const last = daily.at(-1), risk = last && readRisk(daily, last.c);
  if (!last || !risk) return [];
  const row = (span: Span, r: { low: number; high: number }, report: SavedRange["report"]): SavedRange =>
    ({ symbol, made_on: last.t, span, low: round(r.low / last.c), high: round(r.high / last.c), ride: risk.step, report, version: RANGE_VERSION });
  const out = [row(QUARTER, risk, null)];
  if (reports) for (const span of [WEEK, MONTH] as const) {
    const r = readRange(daily, last.c, span, reports);
    if (r) out.push(row(span, r, r.report ? "yes" : r.sure ? "no" : "unknown"));
  }
  return out;
}

/**
 * How one saved range ended, or null when it is too early to say. Both prices come from the same
 * list, fetched now, so a stock split in between does not matter.
 * @param days every trading day up to the last close, oldest first
 */
export function outcome(r: { symbol: string; made_on: string; span: number }, days: string[], closes: Map<string, number> | undefined): Outcome | null {
  const from = days.indexOf(r.made_on), end = from + r.span;
  if (from < 0 || end >= days.length) return null;
  const a = closes?.get(r.made_on), b = closes?.get(days[end]);
  if (!a || !b) return days.length - 1 - end < PATIENCE ? null : { ...pick(r), end_on: days[end], ended: null };
  return { ...pick(r), end_on: days[end], ended: round(b / a) };
}
const pick = (r: { symbol: string; made_on: string; span: number }) => ({ symbol: r.symbol, made_on: r.made_on, span: r.span });

/** Loads many symbols in parts of `size`, a few parts at a time. */
export async function inTurn<T>(symbols: string[], size: number, load: (part: string[]) => Promise<T>): Promise<T[]> {
  const parts = Array.from({ length: Math.ceil(symbols.length / size) }, (_, i) => symbols.slice(i * size, i * size + size)), out: T[] = [];
  // a few at a time, and once more for a part that failed
  for (let i = 0; i < parts.length; i += 4) out.push(...(await Promise.all(parts.slice(i, i + 4).map((p) => load(p).catch(() => load(p))))));
  return out;
}

/** Five years of daily closes for many stocks. A part that fails twice stops the job, which then runs again the next day. */
async function closesOf(symbols: string[]): Promise<Map<string, Closes>> {
  return new Map((await inTurn(symbols, 20, fetchCloses)).flatMap((m) => [...m]));
}

/** Past reports of the last two and a half years and the next one, as in fetchReports, for many stocks. */
export async function reportsOf(symbols: string[], today: string) {
  const out = new Map(symbols.map((s) => [s, { past: [] as string[], next: null as string | null }]));
  const spans = [[-900, -601], [-600, -301], [-300, -1], [0, 100]].map(([a, b]) => [addDays(today, a), addDays(today, b)]);
  for (const [first, last] of spans) {
    for (const r of (await inTurn(symbols, 20, (p) => fetchReportsOf(p, first, last))).flat().sort((a, b) => (a.day < b.day ? -1 : 1))) {
      const x = out.get(r.s);
      if (!x) continue;
      if (r.day < today) x.past.push(r.day); else x.next ??= r.day;
    }
  }
  return out;
}

export type RunResult = { day: string; scored: number; saved: number; note: string };

/** The daily job, after the close: checks the ranges whose time is over, then saves this week's if that is still to do. */
export async function runScorecard(): Promise<RunResult> {
  const db = createAdminClient();
  const market = (await fetchCloses([MARKET])).get(MARKET);
  if (!market) throw new Error("No market prices.");
  const days = market.days, day = days.at(-1)!;

  let closes: Map<string, Closes> | null = null;
  let scored = 0;
  for (const span of SPANS) {
    const until = days.at(-1 - span);
    if (!until) continue;
    const open: { symbol: string; made_on: string; span: number }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("saved_ranges").select("symbol, made_on, span").eq("span", span).is("scored_at", null).lte("made_on", until)
        .order("made_on").order("symbol").range(from, from + 999);
      if (error) throw new Error(error.message);
      open.push(...data);
      if (data.length < 1000) break;
    }
    if (!open.length) continue;
    closes ??= await closesOf([...new Set([...STOCKS.map(([s]) => s), ...open.map((r) => r.symbol)])]);
    const results = open.map((r) => outcome(r, days, closes!.get(r.symbol)?.closes)).filter((r) => r !== null);
    if (!results.length) continue;
    const { data, error } = await db.rpc("score_ranges", { results });
    if (error) throw new Error(error.message);
    scored += data as number;
  }

  // Ranges start from a close and are saved before the next session opens, so nothing after that close is known.
  const done = (saved: number, note: string) => ({ day, scored, saved, note });
  if (market.open) return done(0, "The market is open. Ranges are saved after the close.");
  const { data: latest, error } = await db.from("saved_ranges").select("made_on").order("made_on", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (latest && weekOf(latest.made_on) === weekOf(day)) return done(0, "This week’s ranges are already saved.");

  const symbols = STOCKS.map(([s]) => s);
  closes ??= await closesOf(symbols);
  const ready = symbols.filter((s) => closes!.get(s)?.closes.has(day));
  if (ready.length < symbols.length * ENOUGH) throw new Error(`Only ${ready.length} of ${symbols.length} stocks have a price for ${day}. Nothing was saved.`);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const reports = await reportsOf(ready, today);
  const rows = ready.flatMap((s) => {
    const r = reports.get(s)!;
    // no past report at all means the calendar does not know this company
    return rangesFor(s, [...closes!.get(s)!.closes].map(([t, c]) => ({ t, c })), r.past.length ? r : null);
  });
  // The time may have come close to the next opening while loading.
  if (Date.now() >= market.nextOpen) return done(0, "The market has opened. Ranges are saved after the close.");
  const { error: failed } = await db.from("saved_ranges").upsert(rows, { onConflict: "symbol,made_on,span", ignoreDuplicates: true });
  if (failed) throw new Error(failed.message);
  // The lists of "Find stocks" for the same day, so that they can be scored with the same results.
  const lists = await saveFound(day, Object.fromEntries(rows.filter((r) => r.span === QUARTER).map((r) => [r.symbol, r.ride]))).then((n) => (n ? " Saved the lists of Find stocks." : ""), () => " The lists of Find stocks could not be saved.");
  return done(rows.length, `Saved ${rows.length} ranges for ${ready.length} stocks.${lists}`);
}

export type Group = {
  by: "all" | "ride" | "report" | "week"; span: Span; ride: number | null; report: SavedRange["report"]; made_on: string | null;
  saved: number; inside: number; above: number; below: number; missing: number; first: string; last: string;
  /** starting days with a result */ weeks: number;
  /** the middle range, as parts of the starting price */ low: number; high: number;
};
export type Miss = { symbol: string; made_on: string; span: Span; low: number; high: number; ended: number; end_on: string; result: "above" | "below" };
export type Scorecard = { groups: Group[]; misses: Miss[] };
export type StockRange = Pick<SavedRange, "made_on" | "span" | "low" | "high" | "report"> & { ended: number | null; end_on: string | null; result: "inside" | "above" | "below" | "missing" | null };

// Read as a visitor, without anyone's session: everyone sees the same page.
const visitor = () => createClient(supabaseUrl(), supabasePublishableKey(), { auth: { autoRefreshToken: false, persistSession: false } });
const totals = new TtlCache<Scorecard>(5 * 60_000, 1);

/** The totals, at most five minutes old. Null when they cannot be read, for example before the migration is run. */
export async function getScorecard(): Promise<Scorecard | null> {
  const hit = totals.get("all");
  if (hit) return hit;
  const { data, error } = await visitor().rpc("scorecard");
  if (error) return totals.get("all", true) ?? null;
  // An empty scorecard is not kept, so that the first ranges show at once.
  if (data.groups.length) totals.set("all", data);
  return data;
}

/** Saved ranges shown for one stock: about three months of them. */
export const STOCK_ROWS = 39;

/** The latest saved ranges of one stock, newest first. Null when they cannot be read. */
export async function getStockRanges(symbol: string): Promise<StockRange[] | null> {
  const { data, error } = await visitor().from("saved_ranges").select("made_on, span, low, high, report, ended, end_on, result")
    .eq("symbol", symbol).order("made_on", { ascending: false }).order("span").limit(STOCK_ROWS);
  return error ? null : (data as StockRange[]);
}
