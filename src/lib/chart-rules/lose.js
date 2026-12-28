// "What could I lose?": the low end of the likely range (outlook.js) and the deepest fall this stock has had, as a part of
// an amount somebody types. The amount is never sent or saved. Measured in LOSE_TEST. Pure functions, no I/O.

/**
 * What testing showed (Dec 2026: 495 US stocks, month ends 1995 to 2026): how often the price was below the low end at some point
 * on the way, not only at the end, and the same for readings made from October 2007 to September 2008. By days ahead.
 * A "bad year, 1 in 20" figure failed its test, so there is none here.
 */
export const LOSE_TEST = {
  stocks: 495, from: 1995, to: 2026,
  21: { name: 'month', odds: '1 time in 7', crash: '1 in 3' },
  63: { name: 'three months', odds: '1 time in 7', crash: 'nearly 1 in 2' },
  252: { name: 'year', odds: '1 time in 6', crash: '5 in 6' },
};

/** The time frame whose range is used: a day is too short to lose much, so it looks a month ahead. */
export const spanFor = role => role === 'day' ? 'short' : role;

/** The most an amount may be. */
export const MOST = 100_000_000;

/** The amount in what was typed, such as "$2,500". Null when there is none. */
export function amountOf(text) {
  const t = text.replace(/[$,\s]/g, '');
  const n = /^\d+(\.\d*)?$/.test(t) ? Number(t) : NaN;
  return n >= 1 && n <= MOST ? n : null;
}

/** Two digits that count, because it is an estimate: 1284 -> 1300. Never more than the amount. */
export function lossOf(amount, part) {
  const v = amount * part, step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1);
  return v > 0 ? Math.min(amount, Math.round(v / step) * step) : 0;
}

/**
 * The deepest fall from a high to a later low, by closing prices.
 * @param {{ t: string, c: number }[]} daily oldest first
 * @returns {{ part: number, from: string, to: string } | null} part: 0.4 for a fall of 40%
 */
export function worstFall(daily) {
  let high = daily[0], worst = null;
  for (const b of daily) {
    if (b.c > high.c) high = b;
    const part = 1 - b.c / high.c;
    if (part > (worst?.part ?? 0)) worst = { part, from: high.t, to: b.t };
  }
  return worst;
}
