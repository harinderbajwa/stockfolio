// "Help me decide": the thinking behind the four questions an owner sees when a stock is falling.
//
// It helps someone look at the drop calmly. It does not predict the price and it never says to
// sell: in our test no selling rule did better than holding. Pure functions, no I/O.

import { besideGroup } from './group.js';
import { HEAVY } from './position.js';
import { N } from './settings.js';

/** How far back to look for the high a drop started from, in trading days, by holding time. */
const LOOKBACK = { day: 5, short: 21, medium: 63, long: 126 };
/** An earnings report this many days away or less is close enough to matter now. */
const SOON = 14;

/**
 * Whether this advice is about a falling stock someone owns, which is when the check is offered.
 * @param {{ key: string } | null | undefined} A
 */
export const isFalling = A => !!A && (A.key === 'warn' || A.key === 'lean');

/**
 * A stock's drop from its recent high, next to what the overall market and its own industry did over the
 * same days. The industry only has a say when its fund passed our test (see group.js).
 * @param {{ t: any, c: number }[]} stock daily candles, oldest first
 * @param {{ t: any, c: number }[]} market
 * @param {string} role holding time
 * @param {{ fund: string, name: string, tested: boolean, daily: { t: any, c: number }[] } | null} [group] the fund of its industry
 * @returns {{ since: any, stock: number, market: number, kind: 'small'|'market'|'group'|'partly'|'partgroup'|'own',
 *   group: ({ fund: string, name: string, tested: boolean } & NonNullable<ReturnType<typeof besideGroup>>) | null } | null}
 */
export function compareDrop(stock, market, role, group = null) {
  if (!stock?.length || !market?.length) return null;
  const recent = stock.slice(-(LOOKBACK[role] ?? 63) - 1), last = recent[recent.length - 1];
  const high = recent.reduce((a, b) => b.c >= a.c ? b : a);
  const from = market.findLast(b => b.t <= high.t), to = market.findLast(b => b.t <= last.t);
  if (!from || !to) return null;
  const drop = last.c / high.c - 1, m = to.c / from.c - 1;
  const beside = group && besideGroup(stock, group.daily, high.t, last.t, group.tested), like = beside?.suggested ?? 0, share = beside?.share ?? 0;
  const kind = drop > -0.03 ? 'small' : m <= -0.03 && m / drop >= 0.5 ? 'market' : like <= -0.03 && share >= 0.5 ? 'group'
    : m <= -0.02 && m / drop >= 0.25 ? 'partly' : like <= -0.02 && share >= 0.25 ? 'partgroup' : 'own';
  return { since: high.t, stock: drop, market: m, kind, group: beside && { fund: group.fund, name: group.name, tested: group.tested, ...beside } };
}

/** The answer to "Is it just this stock?" */
export function dropAnswer(c) {
  if (c.kind === 'small') return 'It has not dropped much';
  if (c.kind === 'market') return 'No, the whole market fell';
  if (c.kind === 'group') return `No, ${c.group.name} fell too`;
  if (c.kind === 'partgroup') return `Partly, ${c.group.name} fell too`;
  if (c.kind === 'partly') return 'Partly, the market fell too';
  return c.market >= 0 ? 'Yes, the market did not fall' : 'Mostly, the market fell far less';
}

/** Whole days from one "2026-01-31" to another. */
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const inDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
const ago = n => n === 1 ? 'yesterday' : `${n} days ago`;

/**
 * What the earnings dates mean today.
 * @param {string[]} dates days of past and coming reports
 * @param {string} today
 * @returns {{ day: string, text: string, soon: boolean } | null} null when none is listed
 */
export function earningsAnswer(dates, today) {
  const next = dates.filter(d => d >= today).sort()[0], last = dates.filter(d => d < today).sort().pop();
  if (next && daysBetween(today, next) <= SOON) return { day: next, text: `Earnings report ${inDays(daysBetween(today, next))}`, soon: true };
  if (last && daysBetween(last, today) <= SOON) return { day: last, text: `Reported earnings ${ago(daysBetween(last, today))}`, soon: false };
  return next ? { day: next, text: `Next earnings report ${inDays(daysBetween(today, next))}`, soon: false } : null;
}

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
 * @param {{ sym: string, drop: ReturnType<typeof compareDrop>, share: number | null, fund: boolean, report: ReturnType<typeof earningsAnswer> }} x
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
