// "How bumpy is it": how rough a stock's ride has been, the prices it is likely to stay between,
// and how much it tends to jump when the company reports earnings.
//
// This is the part of our tests that held up: it says how far a price may move, never which way.
// Measured in RISK_TEST; measure again after changing anything here. Pure functions, no I/O.

/** Trading days in about three months and in a year. */
const QUARTER = 63, YEAR = 252;
/** Leaves 1 case in 10 above the range and 1 in 10 below it, if prices moved by the textbook. */
const Z80 = 1.28;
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

/** The average squared daily move around its mean, over the last `n` days. */
function variance(moves, n) {
  const a = moves.slice(-n), mean = a.reduce((t, x) => t + x, 0) / a.length;
  return a.reduce((t, x) => t + (x - mean) ** 2, 0) / (a.length - 1);
}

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
  // half the last three months, half the last year: quick to notice a change, slow to forget one
  const s = Math.sqrt((variance(moves, QUARTER) + variance(moves, YEAR)) / 2);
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
