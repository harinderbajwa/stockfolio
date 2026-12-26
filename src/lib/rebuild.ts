import "server-only";
import type { Facts } from "@/components/plans/facts";
import { compareDrop } from "@/lib/chart-rules/decide";
import { groupFor } from "@/lib/chart-rules/group";
import { barsFor, readFrame, readLadder, roleById } from "@/lib/chart-rules/ladder";
import { figuresBefore } from "@/lib/chart-rules/newer";
import { readRisk } from "@/lib/chart-rules/risk";
import { getCompanyFigures } from "@/lib/company-rating";
import { getAllFacts } from "@/lib/filings";
import type { RoleId } from "@/lib/hold";
import { knownNow, type Known } from "@/lib/known";
import { keep } from "@/lib/newest-figures";
import { getPast } from "@/lib/prices";
import { Prices } from "@/lib/results";
import { fetchDays, fetchIndustry, fetchReportsOf, TtlCache } from "@/lib/yahoo";

// What our research would have shown just before a trade, made now from what was public then: prices up to the close
// before it, figures from reports filed before it, and earnings announced before it. Nothing from the day of the
// trade or later may get in. What we can't put back is left out and said so.

const DAY = 86_400_000, later = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
type Bar = { t: string; o: number; h: number; l: number; c: number; v: number };
const done = new TtlCache<Known | null>(24 * 60 * 60_000), industries = new TtlCache<Awaited<ReturnType<typeof fetchIndustry>>>(24 * 60 * 60_000);
const bars = new TtlCache<Bar[]>(60 * 60_000, 60);

/** Candles of ten years up to and including a day, in the prices of the time of `scale`. */
const upTo = async (sym: string, last: string, scale = 1) => (await keep(bars, `${sym} ${last}`, async () =>
  (await fetchDays(sym, later(last, -3653), later(last, 1))).filter(([t]) => t <= last).map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }))))
  .map((b) => ({ ...b, o: b.o * scale, h: b.h * scale, l: b.l * scale, c: b.c * scale }));

/** Our signals need candles within the day for shorter times, and those are not kept for long. So we read months, or years for someone who holds longer. */
export const roleThen = (role: RoleId): RoleId => (role === "long" ? "long" : "medium");

/**
 * Null when there are no prices from before that day, or the ticker belonged to another company.
 * @param price what was paid or got for a share, to notice another company's prices
 */
export async function factsBefore(sym: string, day: string, price: number | null, hold: RoleId) {
  const past = await getPast(sym);
  if (!past) return null;
  const prices = new Prices(past), before = past.days.findLast((d) => d < day);
  if (!before || Date.parse(day) - Date.parse(before) > 10 * DAY) return null;
  const scale = prices.grown(before, true), split = Math.abs(scale - 1) > 1e-9; // prices as they were, not as counted today
  const close = prices.close(before)! * scale;
  if (price != null && (price / close < 0.5 || price / close > 2)) return null;

  const failed: string[] = [], part = <T,>(name: string, get: Promise<T>) => get.catch(() => { failed.push(name); return null; });
  const [daily, market, about, company, calendar] = await Promise.all([
    upTo(sym, before, scale), upTo("SPY", before),
    part("industry", keep(industries, sym, () => fetchIndustry(sym))),
    part("figures", (async () => {
      const own = await getCompanyFigures(sym);
      return own?.figures ? { cik: own.cik, figures: own.figures, then: figuresBefore(await getAllFacts(own.cik), own.figures, day) } : null;
    })()),
    part("report", fetchReportsOf([sym], later(day, -120), later(day, 100))),
  ]);
  if (!daily.length) return null;
  const group = about && groupFor(about.sector, about.industry), fund = group && (await part("industry", upTo(group.fund, before)));
  // a fund has no sector, and no company behind it
  const isFund = !about && !failed.includes("industry") && !company, role = roleById[roleThen(hold)], rules = { ...role, trigger: "1d" };
  const src = { "1d": daily }, frame = (tf: string) => readFrame(barsFor(tf, src), tf), frames = { bias: frame(rules.bias), setup: frame(rules.setup), trigger: frame(rules.trigger) };
  const now = daily.at(-1)!.c, L = readLadder(frames, role, {});
  const told = calendar?.findLast((r) => r.day < day && r.actual !== null) ?? null, next = calendar?.find((r) => r.day >= day)?.day ?? null;
  const then = company?.then, f = then ? { ...company.figures, ...then, debtEnd: undefined, asOf: then.counted,
    // a split between the count and the trade
    shares: then.shares && (then.shares * prices.grown(then.counted)) / prices.grown(before) } : null;
  const x = {
    sym, name: sym, now, daily, live: daily, L, bias: frames.bias, fundItself: isFund, market, fund, pos: null, answered: true, basic: false, own: false, loading: false, next,
    info: { group, figures: f, report: told, filings: null, headlines: null, reach: null, newer: null, cik: company?.cik, failed },
    drop: compareDrop(daily, market, role.id, fund && group ? { ...group, daily: fund } : null), groupState: failed.includes("industry") ? "failed" : "", rating: null,
    ride: readRisk(daily, now), week: null, earnings: null, exact: (v: number) => `$${v.toFixed(2)}`,
    about: (v: number) => `$${v.toLocaleString("en-US", v < 20 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`,
  };
  return { x, failed, split };
}

/** The same as the six points of the page, to keep. Null when factsBefore has nothing. */
export async function rebuild(sym: string, day: string, price: number | null, hold: RoleId): Promise<Known | null> {
  const key = `${sym} ${day} ${price} ${roleThen(hold)}`, hit = done.get(key);
  if (hit !== undefined) return hit;
  const got = await factsBefore(sym, day, price, hold);
  if (!got) return null;
  const { x, failed, split } = got, known = knownNow(x as unknown as Facts);
  // The calendar counts profit per share as after today's splits, so beside the price of the time it would mislead.
  const mixed = (k: string) => split && (k === "Profit per share" || k === "What analysts expected");
  const made: Known = { ...known, rebuilt: true, points: known.points.filter((p) => p.label !== "This week").map((p) => ({ ...p, used: p.used.filter(([k]) => !mixed(k)) })) };
  if (!failed.length) done.set(key, made);
  return made;
}
