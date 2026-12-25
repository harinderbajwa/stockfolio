// The daily record: everything we work out for one stock on one day, for every holding time and for
// someone who does not own it, owns it with a gain or owns it with a loss, and what happened later.
//
// Prices are kept as a part of the day's close, so stock splits do not matter and no prices are stored.
// Pure functions, no I/O. src/lib/record.ts loads the candles and saves the rows.

import { priceChances } from './chance.js';
import { compareDrop } from './decide.js';
import { MONTH, readRange, WEEK } from './events.js';
import { barsFor, readFrame, readHealth, readLadder, roleById, ROLES } from './ladder.js';
import { earningsMove, readRisk, spread, YEAR, Z80 } from './risk.js';

/** Trading days ahead at which we look back. 1, 15, 126 and 252 are the holding times of AHEAD in chance.js. */
export const SPANS = [1, 5, 15, 21, 63, 126, 252];
/** The holding time that looks this far ahead. */
export const ROLE_OF = { 1: 'day', 15: 'short', 126: 'medium', 252: 'long' };
/** Trading days to keep looking for the last price of a stock before counting it as "no price". */
export const PATIENCE = 10;

/** The rules of the health check by number: a rule's place here plus one. Only ever add at the end, because saved rows use the numbers. */
export const RULE_CODES = ['trend-by-swings', 'protected-level', 'break-of-structure', 'choch-vs-mss', 'liquidity-pools', 'liquidity-sweep', 'displacement', 'big-candle-trap',
  'volume-fade', 'momentum-divergence', 'candle-delta', 'order-block', 'breaker-block', 'mitigation-block', 'fair-value-gap', 'breakout-is-a-question', 'retest', 'premium-discount',
  'double-top', 'double-bottom', 'top-down', 'news-candle', 'regime-sizing', 'invalidation-first', 'reward-to-risk'];

const round = (v, n = 5) => v == null || !isFinite(v) ? null : +v.toFixed(n);
const TREND = { up: 'u', down: 'd', range: 'r' };
/** A day of a candle: '2026-12-24', or seconds in New York time for candles within the day. */
const dayOf = t => typeof t === 'number' ? new Date(t * 1000).toISOString().slice(0, 10) : t;

/**
 * Everything we say about one stock after one close.
 * @param {{ symbol: string, src: Record<string, any[]>, market: { t: string, c: number }[], fund: boolean,
 *   reports: { past: string[], next: string | null } | null, letter?: string | null, place?: number | null, version: number, advise: Function }} x
 *   advise: adviseFor in src/lib/advice/position.js, handed in so that this file, like all shared research, does not depend on advice
 *   src: closed candles by source interval, all up to the same close. reports: null when they could not be loaded
 */
export function readingOf({ symbol, src, market, fund, reports, letter = null, place = null, version, advise }) {
  const daily = src['1d'], last = daily[daily.length - 1], price = last.c, made_on = last.t, risk = readRisk(daily, price);
  const known = fund ? null : reports?.past.length ? reports : undefined; // undefined: we can't tell
  const range = n => known === undefined ? null : readRange(daily, price, n, known);
  const week = range(WEEK), month = range(MONTH), drop = compareDrop(daily, market, 'medium');
  const said = r => r && r.sure ? r.report : null;
  const reading = {
    symbol, made_on, version, step: risk && round(spread(daily.slice(-YEAR - 1).map((b, i, a) => i ? Math.log(b.c / a[i - 1].c) : 0).slice(1)), 6), ride: risk ? risk.step : null,
    wide5: week && round(Math.log(week.high / price)), wide21: month && round(Math.log(month.high / price)), report5: said(week), report21: said(month),
    report_move: known ? round(earningsMove(daily, known.past)?.usual) : null, fell: drop && round(drop.stock), market_fell: drop && round(drop.market), letter, place,
  };
  const signals = ROLES.map((role, k) => {
    const R = Object.fromEntries(['bias', 'setup', 'trigger'].map(x => [x, readFrame(barsFor(role[x], src), role[x])]));
    const L = readLadder(R, role), H = readHealth(role, src, { market, marketName: 'SPY' }), fmt = v => v.toFixed(2);
    // with a gain far above one usual move, and with a loss: the only two cases in which an owner's advice differs
    const say = pos => advise(L, R, pos, fmt), out = say({ owns: false }), ahead = say({ owns: true, paid: price / 2 }), behind = say({ owns: true, paid: price * 1.25 });
    const plan = L.plan, own = ahead.exit != null, odds = (aim, stop, side, owner) => priceChances({ price, aim, stop, side, daily, role: role.id, owner });
    const p = plan && odds(plan.targets[0], plan.invalidation, L.side, false), q = own ? odds(ahead.aim, ahead.exit, 1, true) : null, part = v => v == null ? null : round(v / price);
    return {
      symbol, made_on, role: k, side: L.side, state: L.state, say_new: out.key, say_ahead: ahead.key, say_behind: behind.key,
      score: Math.round(H?.score ?? 0), checks: (H?.findings ?? []).filter(f => f.dir).map(f => f.dir * (RULE_CODES.indexOf(f.rule) + 1)).filter(Boolean),
      trends: ['bias', 'setup', 'trigger'].map(x => R[x].ok ? TREND[R[x].trend] : '-').join(''),
      aim: part(plan?.targets[0]), stop: part(plan?.invalidation), aim_chance: round(p?.aim, 4), stop_chance: round(p?.stop, 4),
      own_aim: own ? part(ahead.aim) : null, own_stop: part(ahead.exit), own_aim_chance: round(q?.aim, 4), own_stop_chance: round(q?.stop, 4),
    };
  });
  return { reading, signals };
}

/**
 * Which price came first: 1 the one to aim for, as soon as a candle touches it; -1 the other one, once a
 * candle closes past it; 0 neither. Null when there is nothing to check.
 */
function firstOf(bars, base, side, aim, stop) {
  if (!side || stop == null || !bars.length || !base) return null;
  for (const b of bars) {
    if (aim != null && (side > 0 ? b.h >= aim * base : b.l <= aim * base)) return 1;
    if (side > 0 ? b.c < stop * base : b.c > stop * base) return -1;
  }
  return 0;
}

/**
 * How a reading turned out, or null when it is too early to say.
 * @param {{ symbol: string, made_on: string, span: number, side?: number | null, aim?: number | null, stop?: number | null, own_aim?: number | null, own_stop?: number | null }} due
 * @param {string[]} days every trading day up to the last close, oldest first
 * @param {Record<string, any[]> | null} src the stock's candles, fetched now; null when there are none any more
 */
export function resultOf(due, days, src) {
  const { symbol, made_on, span } = due, from = days.indexOf(made_on), end = from + span;
  if (from < 0 || end >= days.length) return null;
  const end_on = days[end], daily = src?.['1d'] ?? [], base = daily.find(b => b.t === made_on)?.c, last = daily.find(b => b.t === end_on)?.c;
  if (!base || !last) return days.length - 1 - end < PATIENCE ? null
    : { symbol, made_on, span, end_on, ended: null, high: null, low: null, high_close: null, low_close: null, first: null, own_first: null };
  const way = daily.filter(b => b.t > made_on && b.t <= end_on), closes = way.map(b => b.c);
  let first = null, own_first = null;
  const role = ROLE_OF[span] && roleById[ROLE_OF[span]];
  if (role) {
    // the close-up chart decides, as on the page; its own price of that day, in case one list is adjusted for a split and the other is not yet
    const all = barsFor(role.trigger, src) ?? [], at = all.findLastIndex(b => dayOf(b.t) <= made_on);
    if (at >= 0 && dayOf(all[at].t) === made_on) {
      const bars = all.slice(at + 1).filter(b => dayOf(b.t) <= end_on);
      first = firstOf(bars, all[at].c, due.side, due.aim, due.stop);
      own_first = firstOf(bars, all[at].c, 1, due.own_aim, due.own_stop);
    }
  }
  const part = v => round(v / base);
  return { symbol, made_on, span, end_on, ended: part(last), high: part(Math.max(...way.map(b => b.h))), low: part(Math.min(...way.map(b => b.l))), high_close: part(Math.max(...closes)), low_close: part(Math.min(...closes)), first, own_first };
}

/** Half the width of the 8-in-10 range over `span` days, as a logarithm. */
export const wideOf = (step, span) => Z80 * step * Math.sqrt(span);
