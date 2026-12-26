// "What moves together": which holdings have gone up and down together over the past year, once the moves
// of the whole market are taken out, and what else moved like them (chip stocks, long-term bonds).
//
// It says what happened, never why, and never that one will follow the other. The rule was set before it
// was tested on made-up past portfolios (TOGETHER_TEST). Pure functions, no I/O.
import { YEAR } from './risk.js';

/** Holdings are put together while they match, on average, at least this closely (1 is in step, 0 is unrelated). */
export const ALIKE = 0.25;
/** A holding with less than a tenth of its moves its own is the whole market itself, such as an S&P 500 fund. */
const MARKET = 0.9;
/** One wild day counts for no more than this many usual ones. */
const CUT = 8;
/** How closely a group must match a fund before we name it. Each of its holdings must also match it by ALIKE. */
const NAMED = 0.5;

/**
 * What testing showed (Dec 2026: 400 random portfolios a year of 8 to 20 US stocks and funds, July 2012 to
 * June 2026). `held`: groups that still moved together the next year (at least half of ALIKE), in percent, on
 * the years kept for the test, 2019 to 2025, and `least` in the worst of them. `next`: how closely grouped
 * holdings matched the next year, and `others` the same for holdings we did not group. `like`: how often the
 * fund we named was among the closest three again. Companies that are no longer listed are missing.
 */
export const TOGETHER_TEST = { portfolios: 5200, from: 2012, to: 2026, held: 83, least: 78, next: 0.28, others: 0.06, like: 93 };

/** Funds that each stand for one thing, and what to call it in "moved most like …". */
const FUNDS = {
  SMH: 'chip stocks', IGV: 'software stocks', XBI: 'biotech stocks', PPH: 'drug makers', IHI: 'medical device stocks', KRE: 'regional bank stocks', KIE: 'insurance stocks',
  XLE: 'energy stocks', XLU: 'utility stocks', VNQ: 'property stocks', ITB: 'home builders', GDX: 'gold and silver miners', TLT: 'long-term government bonds', JETS: 'airline stocks',
  ITA: 'defense and aircraft stocks', XRT: 'retail stocks', XLP: 'everyday goods stocks', TAN: 'solar stocks', COPX: 'copper miners', FXI: 'large Chinese stocks', IYT: 'transport stocks',
};
/** The tickers of these funds. */
export const LIKE_FUNDS = Object.keys(FUNDS);

const dot = (a, b) => a.reduce((t, x, i) => t + x * b[i], 0);
const centered = a => { const m = a.reduce((t, x) => t + x, 0) / a.length; return a.map(x => x - m); };
const unit = a => { const n = Math.sqrt(dot(a, a)); return n > 0 ? a.map(x => x / n) : null; };

/** Daily moves on the market's days. A missing day takes the close before it. Null without a full year of prices. */
function movesOf(daily, days) {
  const closes = []; let i = 0, last = null;
  for (const d of days) { while (i < daily.length && daily[i].t <= d) last = daily[i++].c; closes.push(last); }
  if (!(closes[0] > 0) || !(daily[daily.length - 1].t >= days[days.length - 6])) return null; // too new, or no longer traded
  return centered(closes.slice(1).map((c, j) => Math.log(c / closes[j])));
}

/** A year of daily moves with the market's part taken out, each in its own usual moves. Null for the market itself. */
function ownMoves(moves, spy) {
  const all = dot(moves, moves);
  if (!(all > 0)) return null;
  const beta = dot(moves, spy) / dot(spy, spy), rest = moves.map((x, i) => x - beta * spy[i]), left = dot(rest, rest);
  if (left / all <= 1 - MARKET) return null;
  const usual = Math.sqrt(left / rest.length);
  return unit(rest.map(x => Math.max(-CUT, Math.min(CUT, x / usual))));
}

/**
 * Sorts holdings into groups that moved together.
 * @param {{ s: string, daily: { t: string, c: number }[] }[]} holdings closed daily candles, oldest first
 * @param {{ t: string, c: number }[]} market daily candles of SPY
 * @returns {{ groups: { in: string[], moves: number[][] }[], alone: string[], market: string[], left: string[], days: string[], spy: number[] } | null}
 *   groups: two or more holdings each, in the order given. alone: matched none of the others. market: moved with the whole
 *   market. left: too little history. days, spy and moves are for `likeWhat`. Null without a year of market prices
 */
export function moveTogether(holdings, market) {
  const days = market.slice(-YEAR - 1).map(d => d.t);
  if (days.length <= YEAR) return null;
  const spy = movesOf(market, days), left = [], same = [], own = [];
  for (const { s, daily } of holdings) {
    const moves = daily.length ? movesOf(daily, days) : null;
    if (!moves) { left.push(s); continue; }
    const z = ownMoves(moves, spy);
    if (z) own.push({ s, z }); else same.push(s);
  }
  const match = own.map(a => own.map(b => dot(a.z, b.z)));
  const sets = own.map((_, i) => [i]);
  for (;;) {
    let best = ALIKE, a = -1, b = -1;
    for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) {
      let sum = 0;
      for (const x of sets[i]) for (const y of sets[j]) sum += match[x][y];
      const mean = sum / (sets[i].length * sets[j].length);
      if (mean >= best) { best = mean; a = i; b = j; }
    }
    if (a < 0) break;
    sets[a] = [...sets[a], ...sets[b]].sort((x, y) => x - y);
    sets.splice(b, 1);
  }
  return {
    groups: sets.filter(g => g.length > 1).map(g => ({ in: g.map(i => own[i].s), moves: g.map(i => own[i].z) })),
    alone: sets.filter(g => g.length === 1).map(([i]) => own[i].s), market: same, left, days, spy,
  };
}

/**
 * What a group moved most like, such as "chip stocks". Null when nothing on our list comes close.
 * @param {number[][]} moves of one group, from `moveTogether`
 * @param {{ s: string, daily: { t: string, c: number }[] }[]} funds candles of LIKE_FUNDS
 * @param {string[]} days
 * @param {number[]} spy
 * @returns {string | null}
 */
export function likeWhat(moves, funds, days, spy) {
  const mean = unit(centered(days.slice(1).map((_, i) => moves.reduce((t, m) => t + m[i], 0))));
  let best = NAMED, name = null;
  for (const f of funds) {
    const m = f.daily.length ? movesOf(f.daily, days) : null, z = m && ownMoves(m, spy);
    if (!z || !mean) continue;
    const x = dot(mean, z);
    if (x >= best && moves.every(own => dot(own, z) >= ALIKE)) { best = x; name = FUNDS[f.s]; }
  }
  return name;
}
