// "Help me decide": what the four questions an owner sees when a stock is falling come to. Only for
// the version with signals (see words.js). It helps someone look at the drop calmly. It does not predict
// the price and it never says to sell: in our test no selling rule did better than holding. Pure functions, no I/O.

import { HEAVY } from '../chart-rules/position.js';
import { N } from '../chart-rules/settings.js';

/** @typedef {import('../chart-rules/decide.js')} Facts */

/**
 * Whether this advice is about a falling stock someone owns, which is when the check is offered.
 * @param {{ key: string } | null | undefined} A
 */
export const isFalling = A => !!A && (A.key === 'warn' || A.key === 'lean');

/**
 * A price to think again at: the nearest low on the chart that is far enough below today's price
 * not to be reached by an ordinary wobble. Without one, 10% below.
 * @param {{ bias: any, setup: any }} R readFrame results
 * @param {number} price
 * @returns {{ price: number, chart: boolean }}
 */
export function thinkAgainPrice(R, price) {
  const frames = [R.setup, R.bias].filter(f => f?.ok), wobble = R.setup?.ok ? R.setup.atr : price * 0.03;
  const lows = frames.flatMap(f => [...f.pools.below.map(s => s.p), ...f.levels.filter(l => l.score >= N.strongLevel).map(l => l.price)])
    .filter(p => p <= price - wobble && p >= price * 0.75);
  return lows.length ? { price: Math.max(...lows), chart: true } : { price: price * 0.9, chart: false };
}

/**
 * The check in one plain line. Never says to sell.
 * @param {{ sym: string, drop: ReturnType<Facts['compareDrop']>, share: number | null, fund: boolean, report: ReturnType<Facts['earningsAnswer']> }} x
 *   share: the stock's part of everything they entered, when known
 */
export function conclusion({ sym, drop, share, fund, report }) {
  const cause = drop && { small: `${sym} has not dropped much`, market: 'The whole market is down', group: `Most of this drop matches the fall of ${drop.group?.name}`, partgroup: `Part of this drop matches the fall of ${drop.group?.name}`, partly: 'The market explains part of this drop', own: `This drop is mostly about ${sym} itself` }[drop.kind];
  const part = share == null ? '' : `${share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`} of your stocks`;
  const it = drop && drop.kind !== 'small' && drop.kind !== 'own' ? sym : 'it'; // after the market, "it" would be unclear
  const facts = cause && part ? `${cause}, and ${it} is ${part}.` : cause ? `${cause}.` : part ? `${sym} is ${part}.` : '';
  const todo = !fund && share != null && share > HEAVY ? 'That is a lot in one company. No rush, but put new money elsewhere.'
    : report?.soon ? `${report.text}, and the price can jump either way. No rush, but wait before buying more.`
      : drop?.kind === 'own' ? 'No rush. Check that your reasons for owning it still hold, and wait before buying more.'
        : 'No rush, but wait before buying more.';
  return `${facts} ${todo}`.trim();
}
