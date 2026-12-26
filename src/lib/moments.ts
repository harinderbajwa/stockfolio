// "When you buy and sell": what was known at the moments they chose, counted, each beside how common the same thing
// was on any day of the year before. Pure. Says nothing about what came of it, and nothing about what to do.
import { ENOUGH } from "@/lib/look-back";
import type { Choice } from "@/lib/replay";
import type { Past, Prices } from "@/lib/results";

export type MomentId = "report" | "high" | "low" | "market";
export const MOMENTS: Record<MomentId, string> = {
  report: "Earnings report within a week",
  high: "Close to its high of the year",
  low: "Far below its high of the year",
  market: "S&P 500 well below its high",
};
/** `n` of `of` choices, and the share of days in the year before them on which the same was true. */
export type Moment = { id: MomentId; n: number; of: number; any: number };
export type Side = { kind: "buy" | "sell"; choices: number; stocks: number; /** how many of them they recorded when they decided; the others come from a report */ noted: number; list: Moment[] };

const DAY = 86_400_000, YEAR = 252, HALF = 126, WEEK = 7;
export const NEAR = 0.05, FAR = 0.2, MARKET_FAR = 0.1;
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / a.length;

/** How far each close is below the highest close of the year up to it; null with less than half a year before it. */
export function below(p: Past): (number | null)[] {
  const top: number[] = []; // places of closes that can still be the highest, highest first
  return p.closes.map((c, i) => {
    while (top.length && p.closes[top.at(-1)!] <= c) top.pop();
    top.push(i);
    if (top[0] <= i - YEAR) top.shift();
    return i < HALF ? null : 1 - c / p.closes[top[0]];
  });
}

type Seen = { then: boolean; any: number };
/** Whether it was so at the close before the day, and on what share of the year before that. */
function atClose(days: string[], far: (number | null)[], day: string, test: (x: number) => boolean): Seen | null {
  const i = days.findLastIndex((d) => d < day), now = far[i];
  if (now == null || Date.parse(day) - Date.parse(days[i]) > 10 * DAY) return null;
  const year = far.slice(Math.max(0, i - YEAR), i).filter((x) => x != null);
  return year.length >= HALF ? { then: test(now), any: year.filter(test).length / year.length } : null;
}

/** Whether a report came on that day or in the week after, and on what share of the year before. Null for a fund, or without reports in that year. */
function atReport(reports: string[] | undefined, day: string): Seen | null {
  const at = Date.parse(day), on = (reports ?? []).map((d) => (Date.parse(d) - at) / DAY), soon = (d: number) => on.some((r) => r >= d && r <= d + WEEK);
  if (!on.some((r) => r < 0 && r >= -365)) return null;
  return { then: soon(0), any: Array.from({ length: 365 }, (_, i) => soon(i - 365)).filter(Boolean).length / 365 };
}

/**
 * @param reports days of earnings reports by stock, or null when they could not be loaded
 */
export function moments(choices: Choice[], pasts: Map<string, Prices | null>, spy: Prices, reports: Map<string, string[]> | null): Side[] {
  const far = new Map<string, (number | null)[]>(), market = below(spy.p);
  return (["buy", "sell"] as const).flatMap((kind) => {
    const own = choices.filter((c) => c.kind === kind && pasts.get(c.s)?.fits(c.day, c.price));
    const seen = own.map((c): Record<MomentId, Seen | null> => {
      const p = pasts.get(c.s)!.p;
      if (!far.has(c.s)) far.set(c.s, below(p));
      const f = far.get(c.s)!;
      return {
        report: reports && atReport(reports.get(c.s), c.day),
        high: atClose(p.days, f, c.day, (x) => x <= NEAR), low: atClose(p.days, f, c.day, (x) => x >= FAR),
        market: atClose(spy.p.days, market, c.day, (x) => x >= MARKET_FAR),
      };
    });
    const list = (Object.keys(MOMENTS) as MomentId[]).flatMap((id): Moment[] => {
      const got = seen.map((s) => s[id]).filter((x) => x !== null);
      return got.length < ENOUGH ? [] : [{ id, n: got.filter((x) => x.then).length, of: got.length, any: mean(got.map((x) => x.any)) }];
    });
    return list.length ? [{ kind, choices: own.length, stocks: new Set(own.map((c) => c.s)).size, noted: own.filter((c) => c.noted).length, list }] : [];
  });
}
