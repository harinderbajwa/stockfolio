// What an earnings report does to a stock's signal. Two honest answers and no forecast:
//  - after a report: the signal just before it next to the signal once the price has reacted;
//  - before a report: the signal the same rules would give if the price rose or fell by the stock's
//    usual move. Which of the two will happen, nobody can say: our tests found no way to tell.
// Measured in EFFECT_TEST; measure again after changing anything here. Pure functions, no I/O.
import { barsFor, readFrame, readLadder } from './ladder.js';
import { adviseFor } from './position.js';

/**
 * What testing showed (Dec 2026: 10,600 past reports of 385 large US stocks, 2004 to 2026, medium
 * holding time), in percent. `worse` is how often the signal really got worse when the rules said a
 * usual fall would do that, and when they said it would not. `better` is the same for a usual rise.
 * `same` is how often a made-up day (withDay) led to the same signal as the real candles.
 */
export const EFFECT_TEST = { reports: 10600, stocks: 385, from: 2004, to: 2026, worse: { yes: 35, no: 3 }, better: { yes: 43, no: 2 }, same: 98 };

/**
 * Candles by source interval, as barsFor in ladder.js takes them: '1d' with days ("2026-01-29") and,
 * for some holding times, '1h' with seconds since 1970 shifted to New York time.
 * @typedef {Record<string, { t: any, o: number, h: number, l: number, c: number, v: number }[]>} Src
 */

const DAY = 86_400;
const secs = day => Date.parse(day + 'T00:00:00Z') / 1000;
const dayOf = s => new Date(s * 1000).toISOString().slice(0, 10);

/** The candles up to and including one day. @param {Src} src @param {string} day @returns {Src} */
export function until(src, day) {
  const end = secs(day) + DAY;
  return Object.fromEntries(Object.entries(src).map(([k, d]) => [k, d.filter(b => k === '1d' ? b.t <= day : b.t < end)]));
}

/** The candles with one more trading day on which the price goes to `price` and stays there. @param {Src} src @param {number} price @returns {Src} */
export function withDay(src, price) {
  const last = src['1d'][src['1d'].length - 1], next = [1, 2, 3].map(n => secs(last.t) + n * DAY).find(s => new Date(s * 1000).getUTCDay() % 6);
  const flat = (t, v) => ({ t, o: price, h: price, l: price, c: price, v });
  return Object.fromEntries(Object.entries(src).map(([k, d]) => [k, [...d,
    ...(k === '1d' ? [flat(dayOf(next), last.v)] : Array.from({ length: 7 }, (_, i) => flat(next + 9.5 * 3600 + i * 3600, d[d.length - 1]?.v ?? 0)))]]));
}

/**
 * The advice for an owner, from the same rules as the Trade signal card.
 * @param {Src} src @param {{ bias: string, setup: string, trigger: string }} role @param {any} pos @param {(n: number) => string} fmt
 */
export function signalAt(src, role, pos, fmt) {
  const frame = tf => readFrame(barsFor(tf, src), tf);
  const R = { bias: frame(role.bias), setup: frame(role.setup), trigger: frame(role.trigger) };
  return adviseFor(readLadder(R, role, { fmt }), R, pos, fmt);
}

/** How good a signal is for an owner: 2 going up, 1 no clear direction, 0 falling. "Take some profit" comes in a rise, so it counts as going up. */
const rank = A => !A || A.key === 'none' ? null : A.key === 'trim' ? 2 : { up: 2, wait: 1, down: 0 }[A.tone] ?? null;
/**
 * Whether a signal became better or worse: 1, -1, or 0 for about the same. Null when there was none.
 * @param {{ key: string, tone: string } | null} a @param {{ key: string, tone: string } | null} b
 */
export function shift(a, b) {
  const x = rank(a), y = rank(b);
  return x == null || y == null ? null : Math.sign(y - x);
}

/**
 * The close before a report and the close once the price has reacted to it: a report moves the
 * price on its own day or on the next one, depending on the hour. `after` is null until then.
 * @param {{ t: string, c: number }[]} daily closed candles, oldest first
 * @param {string} day the day of the report
 */
export function around(daily, day) {
  const i = daily.findIndex(b => b.t >= day);
  const before = i < 0 ? daily[daily.length - 1] : daily[i - 1], after = i < 0 ? null : daily[i + 1] ?? null;
  return before ? { before, after } : null;
}
