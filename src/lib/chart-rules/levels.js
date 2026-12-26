// Finds where buyers and where sellers stepped in before: the nearest price on each side at which the stock
// turned more than once and which has not been broken since.
//
// These only help someone read the chart. They never change a sign, a score or an email, and they are not prices
// to buy or sell at: on 495 US stocks (1995 to 2026) such a price held no more often than any other. Sizes are in typical candle sizes (ATR), so the same limits work on every time frame.
// Pure functions, no I/O.

import { atrArr } from './engine.js';
import { N } from './settings.js';

/** @typedef {{ t: any, o: number, h: number, l: number, c: number, v?: number }} Bar */
/** @typedef {{ side: 1 | -1, p: number, turns: number[], near: number }} Level side: 1 buyers (below the price), -1 sellers (above). turns: the candles where it turned. near: prices this close count as the same */

/**
 * @param {Bar[]} d closed candles of the period to look at, oldest first
 * @returns {Level[]} at most one of each side
 */
export function findLevels(d) {
  const atr = atrArr(d);
  if (d.length < 31 || !atr[d.length - 1]) return [];
  return /** @type {const} */ ([1, -1]).map(side => nearest(d, side, atr)).filter(x => x != null);
}

/** The sellers' side is the buyers' side upside down, so prices are multiplied by `side` and only one case is left. */
function nearest(d, side, atr) {
  const k = N.levelSide, n = d.length - 1, now = side * d[n].c, far = Math.min(N.levelFar * atr[n], N.levelMost * d[n].c);
  const low = d.map(b => side > 0 ? b.l : -b.h), close = d.map(b => side * b.c);
  const turns = [];
  for (let i = k; i <= n - k; i++) {
    let ok = true;
    for (let j = 1; j <= k && ok; j++) ok = low[i] < low[i - j] && low[i] <= low[i + j];
    if (ok) turns.push(i);
  }
  const near = turns.filter(i => low[i] < now && now - low[i] <= far).sort((a, b) => low[b] - low[a]);
  for (const top of near) {
    const A = Math.min(atr[n], atr[top] ?? atr[n]); // candles were smaller when a stock that has risen a lot was cheap
    let group = turns.filter(i => low[i] <= low[top] && low[i] >= low[top] - N.levelWidth * A);
    const floor = Math.min(...group.map(i => low[i])) - N.levelBreak * A;
    const broken = close.findLastIndex(c => c < floor);
    group = group.filter(i => i > broken); // what it did before it was broken no longer counts
    if (group.length >= 2 && group[group.length - 1] - group[0] >= N.levelApart)
      return { side, p: side * group.reduce((s, i) => s + low[i], 0) / group.length, turns: group, near: N.levelWidth * A };
  }
  return null;
}
