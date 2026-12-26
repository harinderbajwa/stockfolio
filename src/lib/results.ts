// "How did I do?": a member's trades next to the S&P 500. Pure, so it is easy to test.
//
// Every purchase is compared with putting the same money in an S&P 500 fund (SPY) on the same day
// and taking it out on the day the shares were sold. Nothing has to be guessed about money that
// moved in or out of the account, which the trades do not show. Dividends count on both sides, as cash.
import type { Piece } from "@/lib/brokers/trades";

/** Prices of one stock, oldest first. Closes and dividends are per share as counted today, after all splits. */
export type Past = { days: string[]; closes: number[]; splits: [string, number][]; dividends: [string, number][] };

/** What some of the money made, and what it would have made in the S&P 500. */
export type Sum = { put: number; you: number; index: number };
export type StockResult = Sum & { s: string; owns: boolean };
export type HabitId = "quick" | "patient" | "jump" | "drop" | "auto" | "soldUp" | "soldDown";
export type Verdict = "cost" | "helped" | "even" | "one" | "few";
/** For the two selling habits `you` is what the sold shares made afterwards, so a higher number is worse. */
export type Habit = Sum & { id: HabitId; verdict: Verdict; /** purchases, or sales */ times: number; stocks: number; /** the stock most of the difference comes from */ one?: string };
export type Results = Sum & {
  from: string; to: string;
  /** Gains so far at days spread over the whole time. */
  line: { day: string; you: number; index: number }[];
  stocks: StockResult[]; habits: Habit[];
  /** Still owned or without a price, and no market price to be found. */
  unpriced: string[];
};

const DAY = 86_400_000;
export const QUICK_DAYS = 31, PATIENT_DAYS = 365, MOVE = 0.15, MOVE_DAYS = 21;
/** Sales need this long before we look at what the stock did next. */
const AFTER_DAYS = 30;
const MIN_TIMES = 5, MIN_STOCKS = 3, EVEN = 0.01;
const POINTS = 120;

const apart = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY;
const later = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

/** Index of the last day at or before `d`; -1 when there is none. */
function upTo(days: string[], d: string): number {
  let lo = 0, hi = days.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (days[mid] <= d) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

/** A past with quick look-ups. */
export class Prices {
  private paidDays: string[]; private paid: number[] = [];
  readonly last: string;
  constructor(readonly p: Past) {
    this.paidDays = p.dividends.map(([d]) => d);
    let sum = 0;
    for (const [, n] of p.dividends) this.paid.push((sum += n));
    this.last = p.days.at(-1) ?? "";
  }
  index(d: string) { return upTo(this.p.days, d); }
  /** The close on a day, or the last one before it if the market was shut. */
  close(d: string): number | null {
    const i = this.index(d);
    return i < 0 || apart(this.p.days[i], d) > 10 ? null : this.p.closes[i];
  }
  /** Dividends per share for someone who bought on `from` and still had the share on `to`. */
  dividends(from: string, to: string) { return this.before(to) - this.before(from); }
  private before(d: string) { const i = upTo(this.paidDays, d); return i < 0 ? 0 : this.paid[i]; }
  /** Whether a price paid that day can be of this stock: a ticker can go to another company later. */
  fits(day: string, price: number | null): boolean {
    const c = this.close(day);
    if (c === null) return false;
    const ratio = price == null ? 1 : price / (c * this.grown(day, true));
    return ratio > 0.5 && ratio < 2;
  }
  /** How many shares one share of that day is today. */
  grown(after: string, all = false) { return this.p.splits.reduce((n, [d, r]) => (d > after && (all || plain(r)) ? n * r : n), 1); }
}

/** Yahoo also writes a spin-off as a split, with an odd ratio such as 1.281. The number of shares stays the same then. */
function plain(ratio: number) {
  const r = ratio < 1 ? 1 / ratio : ratio;
  return [1, 2, 3, 4].some((d) => Math.abs(r * d - Math.round(r * d)) < 1e-6);
}

/** Splits after this day are not in the number of shares yet. Brokers can book one some days late, so for shares still held a little is added. */
const counted = (p: Piece) => (p.to ? p.on : later(p.on, 5));

/** Whether the prices are of the stock that was traded: a ticker can go to another company later. */
function same(prices: Prices, pieces: Piece[]): boolean {
  let ok = 0, bad = 0;
  const look = (d: string, price: number | null, countedOn: string) => {
    if (price == null) return;
    const c = prices.close(d);
    if (c == null) { bad++; return; }
    const ratio = price / (c * prices.grown(countedOn, true));
    if (ratio > 0.5 && ratio < 2) ok++; else bad++;
  };
  for (const p of pieces) { look(p.from, p.paid, counted(p)); if (p.to) look(p.to, p.got, counted(p)); }
  return ok >= bad;
}

type Done = { p: Piece; put: number; you: number; index: number; to: string; /** shares as counted today */ n: number; prices: Prices | null };

/** Works it all out, or null when there is nothing to compare. `pasts` holds null for a stock without prices. */
export function compare(all: Piece[], pasts: Map<string, Past | null>, spyPast: Past): Results | null {
  const spy = new Prices(spyPast), today = spy.last;
  const bySymbol = new Map<string, Piece[]>();
  for (const p of all) {
    if (p.from > today) continue; // bought after the last close we have
    const list = bySymbol.get(p.symbol);
    if (list) list.push(p); else bySymbol.set(p.symbol, [p]);
  }

  const done: Done[] = [], unpriced: string[] = [];
  for (const [s, pieces] of bySymbol) {
    const past = pasts.get(s);
    let prices = past?.days.length ? new Prices(past) : null;
    if (prices && !same(prices, pieces)) prices = null;
    const mine: Done[] = [];
    let missing = false;
    for (const p of pieces) {
      const sold = p.to && p.to <= today ? p.to : null, to = sold ?? today;
      const n = p.shares * (prices?.grown(counted(p)) ?? 1);
      // Shares that came or went without a price, such as transfers, count at that day's price.
      const market = (d: string) => { const c = prices?.close(d); return c == null ? null : c * n; };
      const put = p.paid != null ? p.paid * p.shares : market(p.from);
      const end = sold && p.got != null ? p.got * p.shares : market(to);
      const start = spy.close(p.from), stop = spy.close(to);
      if (put == null || end == null || !start || !stop) { missing = true; continue; }
      const units = put / start;
      mine.push({
        p, put, to, n, prices,
        you: end - put + n * (prices?.dividends(p.from, to) ?? 0),
        index: units * (stop - start + spy.dividends(p.from, to)),
      });
    }
    // Part of a stock would give a wrong picture, so it is all or nothing.
    if (missing) unpriced.push(s); else for (const d of mine) done.push(d);
  }
  if (!done.length) return null;

  const stocks = new Map<string, StockResult>();
  const total: Sum = { put: 0, you: 0, index: 0 };
  let from = today;
  for (const d of done) {
    const s = stocks.get(d.p.symbol) ?? { s: d.p.symbol, owns: false, put: 0, you: 0, index: 0 };
    stocks.set(s.s, s);
    if (d.to === today && !(d.p.to && d.p.to <= today)) s.owns = true;
    for (const t of [s, total]) { t.put += d.put; t.you += d.you; t.index += d.index; }
    if (d.p.from < from) from = d.p.from;
  }
  return {
    ...total, from, to: today, line: line(done, spy, from),
    stocks: [...stocks.values()].sort((a, b) => a.you - a.index - (b.you - b.index)),
    habits: habits(done, spy, today), unpriced: unpriced.sort(),
  };
}

/** What both sides had gained by each of up to 120 days. */
function line(done: Done[], spy: Prices, from: string): Results["line"] {
  const days = spy.p.days.slice(Math.max(0, spy.index(from))), step = Math.max(1, (days.length - 1) / (POINTS - 1));
  const picked = [...new Set(Array.from({ length: Math.min(POINTS, days.length) }, (_, i) => days[Math.min(days.length - 1, Math.round(i * step))]))];
  const out = picked.map((day) => ({ day, you: 0, index: 0 }));
  const look = (p: Prices) => picked.map((d) => ({ c: p.close(d), paid: p.dividends("", d) }));
  const index = look(spy), seen = new Map<Prices, ReturnType<typeof look>>();
  for (const d of done) {
    if (d.prices && !seen.has(d.prices)) seen.set(d.prices, look(d.prices));
    const at = d.prices && seen.get(d.prices)!, start = spy.close(d.p.from)!, paid = d.prices?.dividends("", d.p.from) ?? 0, spyPaid = spy.dividends("", d.p.from);
    for (let i = upTo(picked, d.p.from); i < picked.length; i++) {
      if (i < 0 || picked[i] < d.p.from) continue;
      if (picked[i] >= d.to) { out[i].you += d.you; out[i].index += d.index; continue; }
      const c = at?.[i].c;
      if (c != null) out[i].you += d.n * (c + at![i].paid - paid) - d.put;
      out[i].index += (d.put / start) * (index[i].c! + index[i].paid - spyPaid) - d.put;
    }
  }
  return out;
}

type Entry = Sum & { s: string; when: string };

/** A few things people do, each with what that part of the money made. One purchase can be in several. */
function habits(done: Done[], spy: Prices, today: string): Habit[] {
  const groups: Record<HabitId, Entry[]> = { quick: [], patient: [], jump: [], drop: [], auto: [], soldUp: [], soldDown: [] };
  for (const d of done) {
    const { p, prices } = d, entry: Entry = { s: p.symbol, when: p.from, put: d.put, you: d.you, index: d.index };
    const held = apart(p.from, d.to), sold = p.to != null && p.to <= today && p.got != null;
    if (sold && held <= QUICK_DAYS) groups.quick.push(entry);
    if (held > PATIENT_DAYS) groups.patient.push(entry);
    if (p.auto) groups.auto.push(entry);
    else if (prices && p.paid != null) {
      // Up to the close before the purchase: all that was known when buying.
      const i = prices.index(p.from) - (prices.p.days[prices.index(p.from)] === p.from ? 1 : 0);
      const move = i >= MOVE_DAYS ? prices.p.closes[i] / prices.p.closes[i - MOVE_DAYS] - 1 : 0;
      if (move >= MOVE) groups.jump.push(entry);
      if (move <= -MOVE) groups.drop.push(entry);
    }
    // After a sale: the sold shares, next to the same money in the S&P 500. A stock that stopped trading counts until its last day.
    if (sold && prices && p.paid != null) {
      const end = prices.last < today ? prices.last : today, now = prices.close(end), a = spy.close(p.to!), b = spy.close(end), got = p.got! * p.shares;
      if (now != null && a && b && apart(p.to!, end) >= AFTER_DAYS) {
        groups[p.got! >= p.paid ? "soldUp" : "soldDown"].push({
          s: p.symbol, when: p.to!, put: got,
          you: d.n * (now + prices.dividends(p.to!, end)) - got,
          index: (got / a) * (b - a + spy.dividends(p.to!, end)),
        });
      }
    }
  }
  return (Object.entries(groups) as [HabitId, Entry[]][]).filter(([, list]) => list.length).map(([id, list]) => judge(id, list));
}

/** Whether a habit cost money next to the S&P 500. Not said when it is too few trades, or all down to one stock. */
function judge(id: HabitId, list: Entry[]): Habit {
  const sum: Sum = { put: 0, you: 0, index: 0 }, stocks = new Map<string, number>();
  const sign = id === "soldUp" || id === "soldDown" ? -1 : 1; // sold shares that did well are a loss
  for (const e of list) {
    sum.put += e.put; sum.you += e.you; sum.index += e.index;
    stocks.set(e.s, (stocks.get(e.s) ?? 0) + sign * (e.you - e.index));
  }
  const gap = sign * (sum.you - sum.index), times = new Set(list.map((e) => `${e.s} ${e.when}`)).size;
  const [one, most] = [...stocks].reduce((a, b) => (Math.sign(gap) * b[1] > Math.sign(gap) * a[1] ? b : a));
  const rest = gap - most;
  let verdict: Verdict = gap < 0 ? "cost" : "helped";
  if (times < MIN_TIMES) verdict = "few";
  else if (Math.abs(gap) < EVEN * sum.put) verdict = "even";
  else if (stocks.size < MIN_STOCKS) verdict = "few";
  else if (Math.sign(rest) !== Math.sign(gap)) verdict = "one";
  return { id, ...sum, verdict, times, stocks: stocks.size, ...(verdict === "one" || (rest / gap < 0.5 && (verdict === "cost" || verdict === "helped")) ? { one } : {}) };
}

/** How far a habit put them ahead of the S&P 500; negative when it cost them. */
export const gapOf = (h: Habit) => (h.id === "soldUp" || h.id === "soldDown" ? h.index - h.you : h.you - h.index);
