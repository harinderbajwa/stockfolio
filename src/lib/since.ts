// "Since your last visit": what changed in a member's stocks, and nothing that is ordinary. Pure, so the rules are
// easy to test and the page can share the types. It only says what happened, never what to do about it.
import type { Filing } from "@/lib/filings";
import { neat, usd } from "@/lib/plans";
import { partOfDay } from "@/lib/chart-rules/timing";
import type { Report } from "@/lib/yahoo";

export type Source = { name: string; url: string };
export type Change = { kind: "watch" | "report" | "filing" | "price"; text: string; /** a second line, in smaller type */ more?: string; source?: Source; /** an email about it has already gone out */ mailed?: boolean };
export type Stock = {
  s: string; owned: boolean; /** the reason they wrote, "" without one */ why: string;
  changes: Change[]; /** return since then, null without a price */ move: number | null; /** filings that say little by themselves */ routine: { words: string; url: string }[];
};
export type Briefing = {
  /** what we compare with, as a moment */ since: string; /** they have been here before, and did not pick a number of days */ visit: boolean;
  /** what the S&P 500 did in that time, null when no trading day closed */ market: number | null; /** and that is unusual for it */ wild: boolean;
  /** most important first */ changed: Stock[]; /** checked in full, and nothing of note */ same: Stock[];
  /** an unusual move, but only along with the whole market */ along: Stock[];
  coming: { s: string; day: string }[];
  /** what could not be checked this time, and for which stocks */ gaps: { what: string; stocks: string[]; /** trying again may help */ retry: boolean }[];
  /** companies whose SEC filings we do not read, such as some foreign ones; funds are not named */ noFilings: string[];
  /** stocks beyond the most we check */ skipped: number;
  /** the migration that remembers visits has not been run */ missing?: boolean;
};

/** The most changes that are open at first. The rest is one tap away. */
export const SHOWN = 5;
/** Coming back within this time is the same visit. The same number is in note_visit() in the database. */
export const SAME_VISIT = 4 * 3_600_000;
/** An unusual move beats this share of the moves of equal length in the year before, and is at least this big. */
export const UNUSUAL = 0.95, SMALLEST = 0.02;
const DAY = 86_400_000, YEAR = 250, HALF = 125;
/** Further back than this, filings and comparisons get thin. */
export const FARTHEST = 90;

/** Since when changes are new to them. */
export function sinceWhen(visit: { since: string | null; seen_at: string } | null, now: Date): { since: Date; visit: boolean } {
  const last = !visit ? null : now.getTime() - Date.parse(visit.seen_at) > SAME_VISIT ? visit.seen_at : visit.since;
  return last ? { since: new Date(Math.max(Date.parse(last), now.getTime() - FARTHEST * DAY)), visit: true } : { since: new Date(now.getTime() - 7 * DAY), visit: false };
}

/** The last close they can have seen: that of the day itself after the market shut, else the one before. */
const baseOf = (days: string[], since: Date) => { const { day, part } = partOfDay(since.getTime() / 1000); return days.findLastIndex((d) => (part === "after" ? d <= day : d < day)); };

export type Series = { days: string[]; closes: number[] };
export type Move = { move: number; /** trading days */ n: number; /** share of equally long moves in the year before that were smaller, null with too few */ beats: number | null };
/** What a price did since then. Null when no trading day came after it, or without prices. */
export function moveSince(days: string[], closes: number[], since: Date): Move | null {
  const at = baseOf(days, since), n = days.length - 1 - at;
  if (at < 0 || !n) return null;
  const move = closes.at(-1)! / closes[at] - 1, past: number[] = [];
  for (let i = at; i - n >= 0 && i > at - YEAR; i--) past.push(Math.abs(closes[i] / closes[i - n] - 1));
  return { move, n, beats: past.length < HALF ? null : past.filter((m) => m < Math.abs(move)).length / past.length };
}
/** The same for how far a price went apart from the S&P 500, on days both have. */
export function apartSince(price: Series, spy: Series, since: Date): Move | null {
  const other = new Map(spy.days.map((d, i) => [d, spy.closes[i]])), both = price.days.flatMap((d, i) => (other.has(d) ? [{ d, c: price.closes[i], o: other.get(d)! }] : []));
  const days = both.map((x) => x.d), at = baseOf(days, since), n = days.length - 1 - at;
  if (at < 0 || !n) return null;
  const gap = (i: number) => both[i].c / both[i - n].c - both[i].o / both[i - n].o, move = gap(days.length - 1), past: number[] = [];
  for (let i = at; i - n >= 0 && i > at - YEAR; i--) past.push(Math.abs(gap(i)));
  return { move, n, beats: past.length < HALF ? null : past.filter((m) => m < Math.abs(move)).length / past.length };
}
export const isUnusual = (m: Move) => Math.abs(m.move) >= SMALLEST && (m.beats === null ? Math.abs(m.move) >= 0.1 : m.beats >= UNUSUAL);

const pct = (v: number) => `${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
export const went = (v: number) => (Math.abs(v) < 0.0005 ? "unchanged" : `${v < 0 ? "down" : "up"} ${pct(v)}`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const perShare = (v: number) => usd(Math.abs(v));

/** Whether a report came out after that moment. The calendar has a day, and sometimes whether it was after the close. */
export function reportedSince(r: Report, since: Date, results: Filing | undefined): boolean {
  const { day, part } = partOfDay(since.getTime() / 1000);
  return r.actual !== null && (r.day > day || (r.day === day && (!!results || (r.when === "after" && part !== "after"))));
}
export function reportText(r: Report): string {
  const a = r.actual!, e = r.expected, made = a < 0 ? "loss" : "profit";
  if (e === null) return `Reported a ${made} of ${perShare(a)} a share`;
  const near = Math.abs(a - e) < 0.005, was = a < 0 === e < 0 ? perShare(e) : `a ${e < 0 ? "loss" : "profit"} of ${perShare(e)}`;
  return `Reported a ${made} of ${perShare(a)} a share, ${near ? "as expected" : `${was} expected`}`;
}

export type Input = {
  s: string; owned: boolean; why: string; since: Date;
  price: Series | null;
  spy: Series | null;
  /** what they asked us to watch and has happened since */ hits: { kind: string; text: string; url: string | null; mailed: boolean }[];
  reports: Report[]; /** since then, newest first */ filings: Filing[];
  /** growth of sales in the newest quarter, when that report came after it */ sales: number | null;
};
const yahoo = (s: string) => ({ name: "Prices", url: `https://finance.yahoo.com/quote/${encodeURIComponent(s)}/history/` });
export const calendarOf = (s: string) => ({ name: "Earnings calendar", url: `https://finance.yahoo.com/calendar/earnings?symbol=${encodeURIComponent(s)}` });
const SEC = "SEC filing";

export function readStock(x: Input): Stock & { weight: number; /** an unusual move, but much like that of the S&P 500 */ along: boolean } {
  const spy = x.spy && moveSince(x.spy.days, x.spy.closes, x.since), market = spy?.move ?? null;
  const changes: Change[] = [], results = x.filings.find((f) => f.results), report = x.reports.findLast((r) => reportedSince(r, x.since, results));
  for (const h of x.hits) changes.push({ kind: "watch", text: h.text, mailed: h.mailed || undefined, more: "You asked us to watch this.", source: h.url ? { name: SEC, url: h.url } : h.kind === "below" || h.kind === "above" ? yahoo(x.s) : undefined });
  if (report || results) changes.push({
    kind: "report", text: report ? `${reportText(report)}.` : "Reported its earnings results.", more: x.sales === null ? undefined : `Sales of the quarter: ${went(x.sales)} on a year ago.`,
    source: results ? { name: SEC, url: results.url } : calendarOf(x.s),
  });
  const told = new Set(x.hits.map((h) => h.url));
  for (const f of x.filings) if (!f.routine && !f.results && !told.has(f.url)) changes.push({ kind: "filing", text: `Told the SEC about ${f.words}.`, source: { name: SEC, url: f.url } });
  const m = x.price && moveSince(x.price.days, x.price.closes, x.since), big = !!m && isUnusual(m);
  // When the whole market moved a lot, a stock that did the same has no news of its own.
  const gap = big && spy && isUnusual(spy) ? apartSince(x.price!, x.spy!, x.since) : null, along = !!gap && !isUnusual(gap), unusual = big && !along;
  if (unusual) changes.push({
    kind: "price", text: `${cap(went(m.move))} in ${m.n} trading day${m.n === 1 ? "" : "s"}, to ${neat(+x.price!.closes.at(-1)!.toFixed(2))}.`,
    more: `${m.beats === null ? "Too new to compare with its past." : m.beats === 1 ? `Its biggest ${m.n === 1 ? "day" : `${m.n}-day move`} in a year.` : `Bigger than ${Math.floor(m.beats * 100)}% of its ${m.n === 1 ? "days" : `${m.n}-day moves`} in the past year.`}${market === null ? "" : ` S&P 500: ${went(market)}.`}`,
    source: yahoo(x.s),
  });
  return {
    along, s: x.s, owned: x.owned, why: x.why, changes, move: m?.move ?? null, routine: x.filings.filter((f) => f.routine).map((f) => ({ words: f.words, url: f.url })),
    // what they asked for, then stocks with a reason of theirs, then the rest; within each the bigger news first
    weight: (x.hits.length ? 1000 : 0) + (x.why ? 100 : 0) + (report || results ? 20 : 0) + (unusual ? 10 + Math.min(9, Math.abs(m.move) * 20) : 0) + Math.min(5, changes.length),
  };
}
