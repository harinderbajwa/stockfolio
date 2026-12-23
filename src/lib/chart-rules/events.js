// "What is coming up": how far a stock may move over the next week and month, knowing whether the
// company reports earnings in that time. A report day is far bigger than other days, so a range
// that does not know about it is too narrow in a week with a report, and too wide in one without.
//
// Like risk.js this says how far a price may move, never which way. Measured in EVENT_TEST; measure
// again after changing anything here, and raise RANGE_VERSION in src/lib/scorecard.ts. Pure functions, no I/O.
import { MIN_REPORTS, REPORTS, spread, YEAR, Z80 } from './risk.js';

/** The two short spans, in trading days. Three months stays with readRisk, which has a report in it nearly always. */
export const WEEK = 5, MONTH = 21;

/**
 * What testing showed (Dec 2026: 385 large US stocks, 2004 to 2026): how often the price was inside
 * the range, over a week and over a month, with a report in it and without. `before` is what the
 * range gave in a week with a report when it did not know about the report, and `crash` what the
 * new one gave in such weeks in 2008. The report date was taken as known beforehand.
 */
export const EVENT_TEST = { stocks: 385, from: 2004, to: 2026, week: { report: 81, none: 83 }, month: { report: 82, none: 83 }, before: 65, crash: 70 };

/** Weekdays after `from` up to and including `to`. Holidays count as trading days: at most one or two too many. */
export function weekdaysTo(from, to) {
  let n = 0;
  for (let d = new Date(from + 'T12:00:00Z'), end = new Date(to + 'T12:00:00Z'); d < end;) {
    d = new Date(d.getTime() + 86_400_000);
    if (d.getUTCDay() % 6) n++;
  }
  return n;
}

/**
 * Where the price may be in `n` trading days, about 8 times in 10.
 *
 * A report moves the price on its own day or on the next one, depending on the hour, so a report
 * takes the place of two ordinary days. Its size is the root mean square of the stock's last reports.
 * @param {{ t: string, c: number }[]} daily closed daily candles, oldest first
 * @param {number} price today's price
 * @param {number} n trading days ahead
 * @param {{ past: string[], next: string | null } | null} reports days of past reports and the next
 *   one. Null for a fund, which has none. `next` is null when the company has not set the date.
 * @returns {{ low: number, high: number, report: boolean, sure: boolean } | null}
 *   report: a report falls in this time. sure: false when we do not know if one does. Null with too
 *   little history, or too few past reports to size the coming one.
 */
export function readRange(daily, price, n, reports) {
  if (!daily || daily.length <= YEAR || !(price > 0)) return null;
  const last = daily[daily.length - 1].t, past = reports?.past ?? [];
  const moves = daily.slice(-YEAR - 1).map((b, i, a) => i ? Math.log(b.c / a[i - 1].c) : 0).slice(1);
  if (!moves.every(isFinite)) return null;
  // the move after a report on the last closed day may still be ahead, if it came out in the evening
  const due = [...past, reports?.next].filter(d => d && d >= last && weekdaysTo(last, d) <= n);
  const report = due.length > 0, sure = !reports || report || !!reports.next;
  let sum = spread(moves) ** 2 * n;
  if (reports && sure) {
    const loud = new Set(), sizes = [];
    for (const day of [...new Set(past)].sort().reverse()) {
      const i = daily.findIndex(b => b.t >= day);
      if (i < 1 || i + 1 >= daily.length) continue;
      loud.add(i).add(i + 1);
      if (sizes.length < REPORTS) sizes.push(Math.log(daily[i + 1].c / daily[i - 1].c) ** 2);
    }
    const from = daily.length - YEAR, quiet = moves.filter((_, i) => !loud.has(from + i));
    if (report && sizes.length < MIN_REPORTS) return null;
    const usual = spread(quiet) ** 2;
    sum = report ? usual * Math.max(0, n - 2) + sizes.reduce((t, x) => t + x, 0) / sizes.length : usual * n;
  }
  if (!(sum > 0)) return null;
  const wide = Math.exp(Z80 * Math.sqrt(sum));
  return { low: price / wide, high: price * wide, report, sure };
}
