// Looking back on what a member decided: did their reason turn out to be true, and what did the price do
// next to the S&P 500? Pure, so it is easy to test. A price can go someone's way by luck, so the two are
// always told apart. Only decisions recorded at the time come in here, never trades rebuilt from a report: their reason
// and time frame are not known. Not acting counts too: "Don't buy" and "Not yet" are decisions like any other.
import type { RoleId } from "@/lib/hold";
import { readKnown, type Known } from "@/lib/known";
import { ANSWERS, type Sure } from "@/lib/plans";
import { Prices, type Past } from "@/lib/results";

/** A line of plan_log, as the database has it. */
export type LogRow = { id: number; symbol: string; at: string; kind: string; text: string; price: number | string | null; owned: boolean | null; hold_for: string | null; sure: Sure | null; why: string | null; about: number | null; /** what our research showed then, see known.ts */ facts?: unknown };

/** What the price did: the way they decided, the other way, or about the same as the S&P 500. */
export type Way = "with" | "against" | "even";
export type LookBack = {
  id: number; s: string; at: string; what: string; price: number | null; sure: Sure | null;
  /** how long they meant to hold, as it was saved then; null when it was not */ hold: string | null;
  /** in their own words, as it was when they decided; null when they gave none */ reason: string | null;
  /** the day we look back, YYYY-MM-DD */ due: string; ready: boolean;
  /** what the stock and the S&P 500 returned from that day until `due`, or so far; null without a price */ moved: { you: number; index: number; way: Way } | null;
  /** whether their reason turned out to be true, once they said so */ held: string | null;
  /** they decided to own it */ wants: boolean; owned: boolean | null;
  /** their last answer that day to "Is your reason still true?", before they decided */ said: string | null;
  /** what our research showed when they decided; null for decisions from before we saved it */ known: Known | null;
  /** whether they would decide the same with only that, once they said so */ again: string | null;
};

/** How many days after a decision we look back, by how long they planned to hold. */
export const LOOK_BACK: Record<RoleId, number> = { day: 7, short: 30, medium: 91, long: 182 };
/** Closer than this to the S&P 500 is about the same. */
export const EVEN = 0.01;
/** Fewer than this says nothing about how good someone is. */
export const ENOUGH = 5;

const DAY = 86_400_000;
export const nyDay = (at: string | Date) => new Date(at).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const later = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const dueOn = (r: LogRow) => later(nyDay(r.at), LOOK_BACK[r.hold_for as RoleId] ?? LOOK_BACK.medium);

/** Deciding to own it, or not to. "Not yet" keeps things as they are. */
const wantsIt = (r: Pick<LogRow, "text" | "owned">) => ["Keep it", "Buy more", "Buy it"].includes(r.text) || (r.text === "Not yet" && r.owned === true);

/** The decisions that count: the last one of each day for each stock, so changing their mind the same day is not two. */
export function decisions(rows: LogRow[]): LogRow[] {
  const last = new Map<string, LogRow>();
  for (const r of rows.toSorted((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) if (r.kind === "decision") last.set(`${r.symbol} ${nyDay(r.at)}`, r);
  return [...last.values()];
}

/** The reason they go by: what they gave with the decision, or for a stock they want, their reason to own it at that time. */
function reasonOf(d: LogRow, rows: LogRow[]): string | null {
  if (d.why) return d.why;
  return wantsIt(d) ? rows.filter((r) => r.kind === "reason" && r.symbol === d.symbol && r.at <= d.at).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id).at(-1)?.text ?? null : null;
}

/** Whether we still have a question about it. What happened stays hidden until they have answered. */
export const asks = (x: LookBack) => x.ready && (toReplay(x) || (!!x.reason && !x.held));
export const toReplay = (x: LookBack) => !!x.known && !x.again;

/** How many decisions wait for an answer on this day. Needs no prices. */
export const waiting = (rows: LogRow[], today: string) => {
  const done = new Set(rows.filter((r) => r.kind === "review").map((r) => r.about));
  return decisions(rows).filter((d) => dueOn(d) <= today && !done.has(d.id) && reasonOf(d, rows)).length;
};

export function move(d: Pick<LogRow, "price" | "text" | "owned">, from: string, to: string, own: Past | null | undefined, spy: Prices): LookBack["moved"] {
  if (!own?.days.length) return null;
  const prices = new Prices(own), a = prices.close(from), b = prices.close(to), i = spy.close(from), j = spy.close(to);
  if (!a || !b || !i || !j) return null;
  // A ticker can go to another company later. Then these are not the prices of the stock they decided about.
  if (d.price != null) { const ratio = Number(d.price) / (a * prices.grown(from, true)); if (ratio < 0.5 || ratio > 2) return null; }
  const you = (b + prices.dividends(from, to)) / a - 1, index = (j + spy.dividends(from, to)) / i - 1, gap = you - index;
  return { you, index, way: Math.abs(gap) < EVEN ? "even" : gap > 0 === wantsIt(d) ? "with" : "against" };
}

/** Every decision with what came of it, newest first. */
export function lookBack(rows: LogRow[], pasts: Map<string, Past | null>, spyPast: Past): LookBack[] {
  const spy = new Prices(spyPast);
  return decisions(rows).map((d) => {
    const from = nyDay(d.at), due = dueOn(d), ready = due <= spy.last, to = ready ? due : spy.last;
    const last = (kind: string) => rows.filter((r) => r.kind === kind && r.about === d.id).sort((a, b) => a.id - b.id).at(-1)?.text ?? null;
    return {
      id: d.id, s: d.symbol, at: d.at, what: d.text, price: d.price == null ? null : Number(d.price), hold: d.hold_for, sure: d.sure, reason: reasonOf(d, rows),
      due, ready, moved: to > from ? move(d, from, to, pasts.get(d.symbol), spy) : null, held: last("review"), known: readKnown(d.facts), again: last("again"),
      wants: wantsIt(d), owned: d.owned,
      said: rows.filter((r) => r.kind === "answer" && r.symbol === d.symbol && r.at <= d.at && nyDay(r.at) === from).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id).at(-1)?.text ?? null,
    };
  }).sort((a, b) => b.at.localeCompare(a.at));
}

/** What came of a decision, in a few words. */
export function verdict(x: LookBack): string {
  const held = x.held === ANSWERS.yes ? true : x.held === ANSWERS.no ? false : null, way = x.moved?.way;
  if (held == null || !way) return way === "with" ? "The price went your way" : way === "against" ? "The price went the other way" : way ? "About the same as the S&P 500" : held == null ? "No price to compare" : held ? "Your reason held" : "Your reason did not hold";
  if (way === "even") return held ? "Your reason held, the price matched the market" : "Your reason failed, the price matched the market";
  if (way === "with") return held ? "The price went your way, for your reason" : "Your way, but not for your reason";
  return held ? "Your reason held, the price did not follow" : "Neither your reason nor the price held";
}

/** Counts of finished decisions, by whether the reason held and which way the price went. */
export function tally(all: LookBack[]) {
  const done = all.filter((x) => x.ready && (x.held === ANSWERS.yes || x.held === ANSWERS.no)), priced = done.filter((x) => x.moved && x.moved.way !== "even");
  const n = (held: string, way: Way) => priced.filter((x) => x.held === held && x.moved!.way === way).length;
  return {
    finished: priced.length, skill: n(ANSWERS.yes, "with"), luck: n(ANSWERS.no, "with"), unlucky: n(ANSWERS.yes, "against"), wrong: n(ANSWERS.no, "against"),
    sure: (["very", "fairly", "guess"] as Sure[]).map((k) => { const of = done.filter((x) => x.sure === k); return { k, of: of.length, held: of.filter((x) => x.held === ANSWERS.yes).length }; }),
  };
}
