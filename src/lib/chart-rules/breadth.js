// "Are most stocks rising, or just a few?": how many of the stocks of our scorecard rose, beside the S&P 500, which a few giant
// companies can carry. It says what happened and is no sign of what comes next: that was not tested. Pure functions, no I/O.

/** "Over three months": trading days. */
export const QUARTER = 63;
/** How many earlier days we look back on for "that happened on ... of the last ... days". */
export const LOOKED_BACK = 60;
/** Say nothing when more than a tenth of the stocks have no price of that day. */
const ENOUGH = 0.9;
/** Rounded, the index did not move. */
const FLAT = 0.0005;
/** Between these shares, about as many rose as fell. */
const FEW = 0.45, MOST = 0.55;

/** @typedef {{ day: string, days: string[], prices: number[] }} Prices closes by day, oldest first, the last one being the latest price */
/** @typedef {{ up: number, down: number, of: number, move: number }} Count how many rose and fell, and the move of the index */
/** @typedef {{ today: Count, quarter: Count | null, against: { days: number, of: number } }} Breadth `against`: how often, before today, the index and most stocks went opposite ways */

/** @param {number} share @param {number} move whether the index went one way and most stocks the other */
const opposite = (share, move) => move >= FLAT ? share < FEW : move <= -FLAT && share > MOST;

/**
 * @param {Prices[]} stocks
 * @param {Prices} index
 * @param {number} all how many stocks there should be
 * @returns {Breadth | null}
 */
export function readBreadth(stocks, index, all) {
  const at = stocks.filter(s => s.day === index.day).map(s => new Map(s.days.map((d, i) => [d, s.prices[i]])));
  const days = index.days, last = days.length - 1;
  /** @param {number} from @param {number} to @returns {Count | null} */
  const count = (from, to) => {
    let up = 0, down = 0, of = 0;
    if (from < 0) return null;
    for (const m of at) {
      const a = m.get(days[from]), b = m.get(days[to]);
      if (!a || !b) continue;
      of++;
      if (b > a) up++; else if (b < a) down++;
    }
    return of >= all * ENOUGH ? { up, down, of, move: index.prices[to] / index.prices[from] - 1 } : null;
  };
  const today = count(last - 1, last);
  if (!today) return null;
  const past = Array.from({ length: LOOKED_BACK }, (_, i) => count(last - 2 - i, last - 1 - i)).filter(c => c !== null);
  return { today, quarter: count(last - QUARTER, last), against: { days: past.filter(c => opposite(c.up / c.of, c.move)).length, of: past.length } };
}

const went = move => Math.abs(move) < FLAT ? 'hardly moved' : `${move > 0 ? 'rose' : 'fell'} ${(Math.abs(move) * 100).toFixed(1)}%`;

/**
 * In words: a title, and a sentence for the day and one for three months.
 * @param {Breadth} b
 */
export function sayBreadth(b) {
  const { up, down, of, move } = b.today, share = up / of, against = opposite(share, move);
  const title = against ? `The market ${move > 0 ? 'rose, but most stocks fell' : 'fell, but most stocks rose'}`
    : share >= 0.8 ? 'Almost all stocks rose' : down / of >= 0.8 ? 'Almost all stocks fell'
    : share > MOST ? 'Most stocks rose' : share < FEW ? 'Most stocks fell' : 'About half the stocks rose';
  const day = `The S&P 500 ${went(move)}.` + (against
    ? ` A few very large companies can move it on their own. The two went opposite ways on ${b.against.days} of the ${b.against.of} trading days before.` : '');
  const q = b.quarter;
  return { title, day, quarter: q && `Over three months, the S&P 500 ${went(q.move)}, ${opposite(q.up / q.of, q.move) ? q.move > 0 ? 'but only' : 'yet' : 'and'} ${q.up} of ${q.of} stocks are higher.` };
}
