import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { around, shift, until, withDay } from "@/lib/chart-rules/effects";
import { readRange, WEEK } from "@/lib/chart-rules/events";
import { factsAt } from "@/lib/chart-rules/facts";
import { roleById } from "@/lib/chart-rules/ladder";
import { earningsMove } from "@/lib/chart-rules/risk";
import { addDays } from "@/lib/events";
import type { RoleId } from "@/lib/hold";
import { nyDay, waiting, type LogRow } from "@/lib/look-back";
import type { Holding } from "@/lib/portfolio";
import { getDaily, NoSuchTicker } from "@/lib/prices";
import { getReports } from "@/lib/reports";
import { loadBars } from "@/lib/signal-bars";
import { fetchEconomic, fetchQuotes, fetchReportsOf, TICKER_RE, type EconDay, type Report } from "@/lib/yahoo";
import { nyClock } from "./rules";

// What the weekly email says about one member's stocks: what happened in their plans, what changed since a week
// ago and what is coming up. It uses the prices, rules and wording of the Portfolio and Events pages.
// Directions of a week ago are read again from the candles of that day, so nothing has to be saved.

export type Mover = { s: string; name: string; move: number; /** more than this stock usually moves in a week */ big: boolean; did: string | null };
export type Turn = { s: string; from: string; to: string; better: boolean };
export type Reported = Report & { /** null until the price has had time to react */ move: number | null };
export type Coming = Report & { usual: number | null; /** the direction after a usual fall, when that would be lower than today's */ fall: { from: string; to: string } | null };

export type Week = {
  /** last closes compared: a week ago and now */ from: string; to: string;
  owned: number;
  /** null when no share counts are known */ total: { worth: number; change: number; part: number; /** stocks not counted */ left: number } | null;
  market: number;
  movers: Mover[];
  turns: Turn[];
  /** null when the calendar could not be loaded */ reported: Reported[] | null;
  coming: Coming[] | null;
  economy: EconDay[] | null;
  /** stocks without a price or direction this time */ unchecked: string[];
  /** stocks beyond the most one email covers */ skipped: number;
  holds: string;
  /** what happened this week that they asked us to watch */ plans: { s: string; text: string }[];
  /** decisions of theirs that are ready to look back on */ back: number;
};

/** The most stocks one email covers, those with the most money in them first. */
const MAX = 60, AT_ONCE = 6;
/** The economic reports most people have heard of. The Events page has them all. */
export const MAIN = ["Fed interest rate decision", "Jobs report", "Inflation (CPI)", "Inflation the Fed watches (core PCE)", "Economic growth (GDP)"];

const money = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);

/** The week an email sent now is about: up to Friday on a weekend, up to today on other days. */
export function weekOf(now: Date): { today: string; end: string; start: string } {
  const { date: today, weekday } = nyClock(now);
  const end = addDays(today, weekday === 6 ? -1 : weekday === 0 ? -2 : 0);
  return { today, end, start: addDays(end, -7) };
}

/** What happened this week that a member asked us to watch in their own plans. */
export async function planHits(db: SupabaseClient, userId: string, now: Date): Promise<Week["plans"]> {
  const { data } = await db.from("plan_log").select("symbol, text").eq("user_id", userId).eq("kind", "happened").gte("at", `${weekOf(now).start}T21:00:00Z`).order("at");
  return (data ?? []).map((r) => ({ s: r.symbol as string, text: r.text as string }));
}

/** How many of their decisions are ready to look back on. 0 until its migration has been run. */
export async function planBack(db: SupabaseClient, userId: string, now: Date): Promise<number> {
  const { data } = await db.from("plan_log").select("id, symbol, at, kind, text, price, owned, hold_for, sure, why, about").eq("user_id", userId).in("kind", ["reason", "decision", "review"]).order("id", { ascending: false }).limit(1000);
  return waiting((data ?? []) as LogRow[], nyDay(now));
}

type Fact = { key: string; tone: string; title: string } | null;
type Checked = { h: Holding; name: string; price: number; then: number; big: boolean; now: Fact; before: Fact; fall: (usual: number) => Fact; daily: { t: string; c: number }[] };

/** Runs `fn` over `items`, `AT_ONCE` at a time, and keeps their order. */
async function each<T, R>(items: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => { while (i < items.length) { const n = i++; out[n] = await fn(items[n]); } }));
  return out;
}

/**
 * Everything the email needs. Null when the member owns nothing we can check.
 * With `patient`, it throws when many prices are out of reach, so that a later run can do better.
 */
export async function readWeek(holdings: Holding[], holdFor: RoleId, opts: { now?: Date; patient?: boolean; /** from planHits */ plans: Week["plans"]; /** from planBack */ back?: number }): Promise<Week | null> {
  const now = opts.now ?? new Date(), { today, end, start } = weekOf(now);
  const all = holdings.filter((h) => TICKER_RE.test(h.s) && !h.s.endsWith("-USD"));
  if (!all.length) return null;
  const list = all.toSorted((a, b) => (b.shares ?? 0) * (b.paid ?? 0) - (a.shares ?? 0) * (a.paid ?? 0)).slice(0, MAX);
  // A direction within the day is out of date within the hour, so a weekly look uses the next shortest one.
  const role = roleById[holdFor === "day" ? "short" : holdFor];

  // The S&P 500 fund sets the days to compare. Without this week's prices there is nothing to say.
  const spy = (await getDaily("SPY")).rows.filter((r) => r[0] <= end), last = spy.at(-1), first = spy.findLast((r) => r[0] <= start);
  if (!last || !first || last[0] <= start) throw new Error("no prices for this week yet");
  const from = first[0], to = last[0];
  if (opts.patient) {
    // Yahoo can be hours late with a day's closing price. Wait for it rather than leave Friday out.
    const at = (await fetchQuotes(["SPY"]))[0]?.at, traded = at && nyClock(new Date(at * 1000)).date;
    if (traded && traded > to && traded <= end) throw new Error(`closing prices of ${traded} are not in yet`);
  }

  let later = 0; // stocks that may well work on a next try
  const got = await each(list, async (h): Promise<Checked | string> => {
    try {
      const { name, src: raw, complete } = await loadBars(h.s, role.id as RoleId);
      const src = until(raw, to), daily = src["1d"] as { t: string; c: number }[], then = daily.findLast((b) => b.t <= from);
      const price = daily.at(-1)!;
      if (price.t !== to) { later++; return h.s; } // an old saved copy, or the stock no longer trades
      const read = (x: typeof src): Fact => { const f = factsAt(x, role, money); return f.key === "none" ? null : f; };
      if (!complete) later++;
      const range = then && readRange(daily.filter((b) => b.t <= from), then.c, WEEK, null);
      return {
        h, name, daily, price: price.c, then: then?.c ?? price.c,
        big: !!range && (price.c < range.low || price.c > range.high),
        now: complete ? read(src) : null, before: complete && then ? read(until(src, from)) : null,
        fall: (usual) => read(withDay(src, price.c * (1 - usual))),
      };
    } catch (e) {
      if (!(e instanceof NoSuchTicker)) later++;
      return h.s;
    }
  });
  if (opts.patient && later > list.length / 5) throw new Error(`prices missing for ${later} of ${list.length} stocks`);
  const ok = got.filter((x) => typeof x !== "string");
  if (!ok.length) {
    if (later) throw new Error("no prices for any stock");
    return null;
  }

  // Worth, with today's share counts on both days: buying more is not a gain.
  const counted = ok.filter((x) => x.h.shares), worth = counted.reduce((t, x) => t + x.h.shares! * x.price, 0), was = counted.reduce((t, x) => t + x.h.shares! * x.then, 0);

  // directions that turned up or down
  const turns = ok.flatMap((x): Turn[] => {
    const d = shift(x.before, x.now);
    return d ? [{ s: x.h.s, from: x.before!.title, to: x.now!.title, better: d > 0 }] : [];
  }).sort((a, b) => Number(a.better) - Number(b.better));

  const horizon = addDays(today, 7), symbols = ok.map((x) => x.h.s);
  const [reports, economy] = await Promise.all([
    fetchReportsOf(symbols, addDays(from, 1), horizon).catch(() => null),
    fetchEconomic(addDays(to, 1), horizon).catch(() => null),
  ]);
  const of = (s: string) => ok.find((x) => x.h.s === s)!;
  const reported = reports && reports.filter((r) => r.day <= to).map((r): Reported => {
    const at = around(of(r.s).daily, r.day);
    return { ...r, move: at?.after ? at.after.c / at.before.c - 1 : null };
  });
  const coming = reports && await each(reports.filter((r) => r.day > to), async (r): Promise<Coming> => {
    const x = of(r.s), past = await getReports(r.s).catch(() => null), usual = past && (earningsMove(x.daily, past.past.filter((d) => d < r.day))?.usual ?? null);
    const after = usual && x.now ? x.fall(usual) : null;
    return { ...r, usual, fall: after && (shift(x.now, after) ?? 0) < 0 ? { from: x.now!.title, to: after.title } : null };
  });

  return {
    plans: opts.plans, back: opts.back ?? 0,
    from, to, owned: all.length, holds: role.name.toLowerCase(),
    total: was ? { worth, change: worth - was, part: worth / was - 1, left: all.length - counted.length } : null,
    market: last[4] / first[4] - 1,
    turns, reported, coming,
    movers: ok.filter((x) => x.daily[0].t <= from).map((x) => ({ s: x.h.s, name: x.name, move: x.price / x.then - 1, big: x.big, did: x.now?.title ?? null })).sort((a, b) => Math.abs(b.move) - Math.abs(a.move)),
    economy: economy && economy.map((d) => ({ day: d.day, names: d.names.filter((n) => MAIN.includes(n)) })).filter((d) => d.names.length),
    unchecked: got.flatMap((x) => (typeof x === "string" ? [x] : x.now ? [] : [x.h.s])),
    skipped: all.length - list.length,
  };
}
