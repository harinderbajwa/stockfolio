// "How bumpy is it": how rough a stock's ride has been, the prices it is likely to stay between,
// and how much it tends to jump when the company reports earnings.
//
// This is the part of our tests that held up: it says how far a price may move, never which way.
// Measured in RISK_TEST; measure again after changing anything here, and raise RANGE_VERSION in
// src/lib/scorecard.ts. Pure functions, no I/O.

/** Trading days in about three months, and in a year. */
export const QUARTER = 63;
export const YEAR = 252;
/** Leaves 1 case in 10 above the range and 1 in 10 below it, if prices moved by the textbook. */
export const Z80 = 1.28;
/** Past earnings reports to average, and the fewest that say something. */
export const REPORTS = 8, MIN_REPORTS = 6;

/**
 * From calm to very bumpy, by the usual size of one day's move. `odds` is how often US stocks with
 * that label fell 20% or more at some point in the next six months. They are fixed limits: when the
 * whole market is nervous, more stocks count as bumpy.
 */
export const RIDES = [
  { id: 'calm', name: 'Calm', max: 0.013, odds: '1 in 12' },
  { id: 'fair', name: 'Fairly calm', max: 0.017, odds: '1 in 6' },
  { id: 'bumpy', name: 'Bumpy', max: 0.022, odds: '1 in 4' },
  { id: 'very', name: 'Very bumpy', max: Infinity, odds: '1 in 3' },
];

/**
 * What testing showed (Dec 2026: 320 US stocks we had not used before, 1995 to 2026, month ends).
 * `inside` is how often the price three months later was in the range, `crash` the same for 2008.
 */
export const RISK_TEST = { stocks: 320, from: 1995, to: 2026, inside: 82, crash: 73 };

/**
 * How often stocks fell that far when a crash came within the six months: 495 US stocks, month ends August 2019 to February 2020.
 * It was 77, 74, 72 and 76% from calm to very bumpy, so one figure does for all.
 */
export const CRASH = { odds: '3 in 4', stocks: 495 };

/** The average squared daily move around its mean, over the last `n` days. */
function variance(moves, n) {
  const a = moves.slice(-n), mean = a.reduce((t, x) => t + x, 0) / a.length;
  return a.reduce((t, x) => t + (x - mean) ** 2, 0) / (a.length - 1);
}

/** The size of a usual day's move: half the last three months, half the last year. Quick to notice a change, slow to forget one. */
export const spread = moves => Math.sqrt((variance(moves, QUARTER) + variance(moves, YEAR)) / 2);

/**
 * How bumpy the ride has been and where the price may be in three months.
 * @param {{ c: number }[]} daily closed daily candles, oldest first
 * @param {number} price today's price
 * @returns {{ ride: typeof RIDES[number], step: number, low: number, high: number } | null}
 *   null with less than a year of prices
 */
export function readRisk(daily, price) {
  if (!daily || daily.length <= YEAR || !(price > 0)) return null;
  const moves = daily.slice(-YEAR - 1).map((b, i, a) => i ? Math.log(b.c / a[i - 1].c) : 0).slice(1);
  if (!moves.every(isFinite)) return null;
  const s = spread(moves);
  if (!(s > 0)) return null;
  const step = RIDES.findIndex(r => s <= r.max), wide = Math.exp(Z80 * s * Math.sqrt(QUARTER));
  return { ride: RIDES[step], step, low: price / wide, high: price * wide };
}

/**
 * The stock's usual move around an earnings report, up or down: from the close before the report
 * day to the close after it, because some companies report in the morning and others in the evening.
 * @param {{ t: string, c: number }[]} daily closed daily candles, oldest first
 * @param {string[]} reports days of past reports, "2026-01-29"
 * @returns {{ usual: number, biggest: number, count: number } | null} null with too few reports
 */
export function earningsMove(daily, reports) {
  const moves = [];
  for (const day of [...new Set(reports)].sort().reverse()) {
    const i = daily.findIndex(b => b.t >= day);
    if (i < 1 || i + 1 >= daily.length) continue;
    moves.push(Math.abs(daily[i + 1].c / daily[i - 1].c - 1));
    if (moves.length === REPORTS) break;
  }
  if (moves.length < MIN_REPORTS) return null;
  return { usual: moves.reduce((t, x) => t + x, 0) / moves.length, biggest: Math.max(...moves), count: moves.length };
}

/** The market fall in the "what if" on the portfolio page. */
export const MARKET_FALL = 0.2;
/**
 * What testing showed for whole portfolios (Dec 2026: random mixes of 1 to 20 of the same 320 stocks,
 * 1995 to 2026). `inside` is the three-month range. `again` is how often, in percent, the stock that
 * carried the most risk did so again the next year. In 9 market falls of 15% or more since 1998,
 * `close` had an average guess within 10 points of what happened; the 2000 to 2002 fall was far off.
 */
export const MIX_TEST = { inside: 80, again: 84, falls: 9, close: 8 };

/**
 * How rough a whole portfolio may get, with the parts it has today.
 * @param {{ s: string, part: number, daily: { t: string, c: number }[] }[]} stocks part: its share of the money
 * @param {{ t: string, c: number }[]} market daily candles of SPY
 * @returns {{ low: number, high: number, fall: number, risk: { s: string, part: number, share: number }[], left: string[] } | null}
 *   low, high: likely value in three months, where 1 is today. fall: what a market fall of MARKET_FALL may
 *   do, as a negative part. risk: each stock's share of the ups and downs, biggest first. left: stocks with
 *   too short a history. Null when those are more than a fifth of the money.
 */
export function readMix(stocks, market) {
  const days = market.slice(-YEAR - 1);
  if (days.length <= YEAR) return null;
  const simple = closes => closes.slice(1).map((c, i) => c / closes[i] - 1);
  const used = [], left = [];
  for (const x of stocks) {
    // the close on each market day, or the one before when a day is missing
    const closes = []; let i = 0, last = null;
    for (const d of days) { while (i < x.daily.length && x.daily[i].t <= d.t) last = x.daily[i++].c; closes.push(last); }
    if (closes[0] > 0) used.push({ ...x, moves: simple(closes) }); else left.push(x.s);
  }
  const all = stocks.reduce((t, x) => t + x.part, 0), known = used.reduce((t, x) => t + x.part, 0);
  if (!known || known < all * 0.8) return null;
  const mix = days.slice(1).map((_, i) => used.reduce((t, x) => t + x.part / known * x.moves[i], 0));
  const mean = a => a.reduce((t, x) => t + x, 0) / a.length;
  const together = (a, b) => { const ma = mean(a), mb = mean(b); return a.reduce((t, x, i) => t + (x - ma) * (b[i] - mb), 0) / (a.length - 1); };
  const own = together(mix, mix), spy = simple(days.map(d => d.c));
  if (!(own > 0)) return null;
  const wide = Math.exp(Z80 * spread(mix.map(x => Math.log1p(x))) * Math.sqrt(QUARTER));
  // How it moves with the market, pulled a third of the way to 1 (the usual Blume adjustment): in a
  // real crash calm stocks fall too, even ones that hardly followed the market in a quiet year.
  const beta = together(mix, spy) / together(spy, spy) * 2 / 3 + 1 / 3;
  return {
    low: 1 / wide, high: wide,
    fall: -Math.min(1, Math.max(0, beta) * MARKET_FALL),
    risk: used.map(x => ({ s: x.s, part: x.part / known, share: x.part / known * together(x.moves, mix) / own })).sort((a, b) => b.share - a.share),
    left,
  };
}
