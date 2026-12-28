// A stock's drop next to the market and its industry. Facts only. Pure functions, no I/O.

import { besideGroup } from './group.js';

/** How far back to look for the high a drop started from, in trading days, by holding time. */
const LOOKBACK = { day: 5, short: 21, medium: 63, long: 126 };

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

/**
 * Where the price would be if, from the stock's high, it had moved like the market: the line on the picture at the top of
 * Charts. Ends at the same market move as compareDrop, so the line and the details behind it always agree.
 * @param {{ t: string, c: number }[]} past the prices in the picture, oldest first; a day can come more than once
 * @param {{ t: string, c: number }[]} stock daily candles, oldest first
 * @param {{ t: string, c: number }[]} market
 * @param {{ since: string, market: number }} drop what compareDrop found
 * @returns {{ at: number, v: number }[]} at: how far along the picture, from 0 to 1
 */
export function asMarket(past, stock, market, drop) {
  const high = stock.find(b => b.t === drop.since)?.c, from = market.findLast(b => b.t <= drop.since)?.c;
  if (!high || !from || !past.length) return [];
  const out = [];
  past.forEach((b, i) => {
    if (b.t < drop.since || past[i + 1]?.t === b.t || i === past.length - 1) return;
    const then = market.findLast(m => m.t <= b.t);
    if (then) out.push({ at: (i + 1) / past.length, v: high * then.c / from });
  });
  return [...out, { at: 1, v: high * (1 + drop.market) }];
}

/** Whole days from one "2026-01-31" to another. */
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
