// How the price stood an hour after a company told the SEC something, next to its industry or the market in the same
// minutes. Only for filings, as their minute is known: a headline may be written long after the price moved. And only
// for news that stands alone in that hour. It is a measurement, not proof that the news moved it. Pure functions, no I/O.
import { minutesIn } from './timing.js';

const HOUR = 3600, BAR = 300;
/** The last price before the start may be this old, and the one an hour later this old, in seconds. Otherwise too few shares changed hands to say anything. */
const OLD_START = 3600, OLD_END = 900;

/** From when to measure. The news itself is often out some minutes before the filing: results after the close count from the close, those in the morning from two hours before. @param {{ at: number, results: boolean }} f */
function startOf(f) {
  const { minutes, open, close } = minutesIn(f.at), closed = f.at - (minutes - close) * 60;
  if (minutes >= close) return f.results ? closed : Math.max(closed, f.at - HOUR / 2);
  return f.at - (f.results && minutes < open ? 2 * HOUR : HOUR / 2);
}
/** @param {{ t: number, c: number }[]} bars @param {number} at @param {number} old */
function priceAt(bars, at, old) {
  const b = bars.findLast(x => x.t + BAR <= at);
  return b && at - b.t - BAR <= old ? b.c : null;
}

/**
 * @template {{ url: string, at: number, results: boolean, routine: boolean }} F
 * @param {F[]} filings
 * @param {{ at: number }[]} events the company's other news that stood out
 * @param {{ t: number, c: number }[]} bars five minutes each, before and after hours too, oldest first. t: when it starts, seconds since 1970
 * @param {{ t: number, c: number }[] | null} fund its industry's. Many hardly trade before and after hours: then the market stands beside it
 * @param {{ t: number, c: number }[] | null} market
 * @returns {Record<string, { move: number, beside: number, industry: boolean }>} by the filing's address
 */
export function firstHours(filings, events, bars, fund, market) {
  const real = filings.filter(f => !f.routine), out = {};
  for (const f of real) {
    const from = startOf(f), to = f.at + HOUR, near = x => x.at > from - HOUR / 2 && x.at < to;
    // the headlines around an earnings report are about that report
    if (real.some(o => o !== f && near(o) && (!f.results || o.results)) || (!f.results && events.some(near))) continue;
    const moved = (x, old) => { const a = x && priceAt(x, from, old), b = x && priceAt(x, to, OLD_END); return a && b ? b / a - 1 : null; };
    const move = moved(bars, OLD_START), industry = moved(fund, OLD_END), beside = industry ?? moved(market, OLD_END);
    if (move !== null && beside !== null) out[f.url] = { move, beside, industry: industry !== null };
  }
  return out;
}
