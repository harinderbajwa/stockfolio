// How likely each price on the Trade signal card is to be reached first: the price to aim for (or
// that it could fall to), or the price that proves the idea wrong.
//
// The chance comes from three things: how far away each price is, how much this stock usually moves
// in a day, and how long the reader plans to hold. The signal itself is left out on purpose: in our
// tests it changed the chance by only a few points beyond what the distance already says (CHANCE_TEST).
// Measure again after changing anything here. Pure functions, no I/O.

import { spread, YEAR } from './risk.js';

/** For each holding time: the trading days we look ahead, the same in words, and closing candles in a day. */
export const AHEAD = {
  day: { days: 1, words: 'one trading day', candles: 78 },
  short: { days: 15, words: 'three weeks', candles: 7 },
  medium: { days: 126, words: 'six months', candles: 2 },
  long: { days: 252, words: 'a year', candles: 1 },
};

/** Stocks have risen over time, so a price above is a little easier to reach than one below. Per year, set on 1995 to 2011. */
const DRIFT = 0.07;
/** The idea is only wrong when a candle closes past the price, so that price acts as if it were this much further away, in usual candle moves. */
const CLOSE_GAP = 0.5826;

/**
 * What testing showed (Dec 2026: readings where the card showed these prices, with only the prices known that
 * day). The drift was set on 165 of the stocks up to 2011; 317 stocks and 11 funds were only used to check.
 * Long and medium: daily prices since 1995. Short: two years of hourly prices. Day: 60 days of 5-minute prices.
 * Grouped by the chance we gave, what happened was within `within` points in nearly every group.
 */
export const CHANCE_TEST = { cases: 164000, stocks: 482, within: 5 };
/** The same test for an owner's prices, "Could rise to" and "Price to watch", on the same stocks. */
export const OWNER_TEST = { cases: 101000, within: 5 };

/**
 * With only a price to watch, the distance alone said too often that a stock would fall that far within
 * months (by up to 13 points). This pulls the chance back. Set on 165 stocks up to 2011, then checked on 317 others.
 */
const WATCH_ONLY = { shift: -0.25, slope: 0.81 };

/** The chance that a standard normal draw is above x (Numerical Recipes erfc, good to 1e-7). */
function above(x) {
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + z / 2);
  const e = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806
    + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? e / 2 : 1 - e / 2;
}

/**
 * The chance that a random walk goes `a` one way before it goes `b` the other way, within `days`.
 * Distances are in usual daily moves; `drift` is the daily push towards `a`, in the same unit.
 */
function first(a, b, days, drift) {
  const m = Math.abs(drift), q = Math.sqrt(days);
  const reach = z => Math.exp(-m * z) * above((z - m * days) / q) + Math.exp(m * z) * above((z + m * days) / q);
  let sum = 0;
  for (let n = 0; n < 200; n++) {
    const near = reach(a + 2 * n * (a + b));
    sum += near - reach(a + 2 * b + 2 * n * (a + b));
    if (near < 1e-6) break;
  }
  return Math.min(1, Math.max(0, Math.exp(drift * a) * sum));
}

/**
 * @param {{ price: number, aim: number | null | undefined, stop: number, side: number, daily: { c: number }[] | null | undefined, role: string, owner?: boolean }} x
 *   aim: counts as soon as the price touches it. stop: counts when a candle closes past it. side: above 0 when the aim is above the price and the stop below.
 *   daily: closed daily candles, oldest first. owner: these are an owner's prices, not a plan to buy
 * @returns {{ aim: number | null, stop: number, neither: number } | null} chances from 0 to 1 that add up
 *   to 1; null with less than a year of prices, or when the price has already passed one of the two
 */
export function priceChances({ price, aim, stop, side, daily, role, owner = false }) {
  const look = AHEAD[role];
  if (!look || !daily || daily.length <= YEAR || !(price > 0) || !(stop > 0) || !side) return null;
  const up = side > 0;
  if (up ? stop >= price : stop <= price) return null;
  if (aim != null && !(up ? aim > price : aim < price && aim > 0)) return null;
  const moves = daily.slice(-YEAR - 1).map((b, i, a) => i ? Math.log(b.c / a[i - 1].c) : 0).slice(1);
  const s = spread(moves);
  if (!(s > 0) || !isFinite(s)) return null;
  const drift = (up ? 1 : -1) * DRIFT / YEAR / s;
  // without a price to aim for, put it out of reach
  const a = aim == null ? 20 * Math.sqrt(look.days) : Math.abs(Math.log(aim / price)) / s;
  const b = Math.abs(Math.log(stop / price)) / s + CLOSE_GAP / Math.sqrt(look.candles);
  const hit = aim == null ? 0 : first(a, b, look.days, drift);
  let out = Math.min(1 - hit, first(b, a, look.days, -drift));
  if (owner && aim == null && look.days > 100 && out > 0 && out < 1) out = 1 / (1 + Math.exp(-WATCH_ONLY.shift - WATCH_ONLY.slope * Math.log(out / (1 - out))));
  return { aim: aim == null ? null : hit, stop: out, neither: Math.max(0, 1 - hit - out) };
}

/** A chance in words, to the nearest 5%: more detail than that would claim more than we know. */
export function chanceWords(p) {
  const n = Math.round(p * 20) * 5;
  return n < 5 ? 'Less than 5%' : n > 95 ? 'More than 95%' : `About ${n}%`;
}
