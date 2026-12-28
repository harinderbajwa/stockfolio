// What a plan watches, as plain yes or no: is it true now? Shared by the page and by the daily job, so both say the same.
// Pure, no I/O.

/** @typedef {{ price?: number | null, sales?: number | null, letter?: string | null, market?: number | null, today: string }} Now
 *  `sales`: growth of the newest quarter in %. `market`: how far the S&P 500 is below its highest close of a year, in %. */

const YEAR = 252;

/** How far the last close is below the highest close of a year, in %. Null without prices. @param {{ c: number }[] | null | undefined} rows @returns {number | null} */
export function belowHigh(rows) {
  if (!rows?.length) return null;
  const year = rows.slice(-YEAR).map((r) => r.c);
  const top = Math.max(...year);
  return Math.round(((top - year.at(-1)) / top) * 1e8) / 1e6; // so that 10% is 10, not 9.999…
}

/** The first day from `day` on when the market stood at least `part` % below its high. @param {{ t: string, c: number }[]} rows @param {(t: string) => boolean} counts @returns {{ t: string, fall: number } | null} */
export function firstFall(rows, part, counts) {
  for (let i = 0; i < rows.length; i++) {
    if (!counts(rows[i].t)) continue;
    const fall = belowHigh(rows.slice(Math.max(0, i - YEAR + 1), i + 1));
    if (fall >= part) return { t: rows[i].t, fall };
  }
  return null;
}

/** Whether it is true now. Null when that can't be told from numbers (a filing, a report) or a number is missing. @param {string} kind @param {string} value @param {Now} now @returns {boolean | null} */
export function trueNow(kind, value, now) {
  const n = Number(value), has = (v) => v !== null && v !== undefined;
  switch (kind) {
    case "below": return has(now.price) ? now.price < n : null;
    case "above": return has(now.price) ? now.price > n : null;
    case "sales": return has(now.sales) ? now.sales < n : null;
    case "grows": return has(now.sales) ? now.sales >= n : null;
    case "market": return has(now.market) ? now.market >= n : null;
    case "letter": return now.letter ? now.letter >= value : null;
    case "date": return value <= now.today;
    default: return null;
  }
}

/** Two things that can never be true at once, in words, or "". @param {{ kind: string, value: string }[]} rows filled in */
export function clash(rows) {
  const v = (kind) => { const r = rows.find((x) => x.kind === kind); return r ? Number(r.value) : null; };
  const below = v("below"), above = v("above"), slow = v("sales"), fast = v("grows");
  if (below !== null && above !== null && below <= above) return "The two prices can’t both be true.";
  if (slow !== null && fast !== null && slow <= fast) return "The two sales figures can’t both be true.";
  return "";
}

/** Whether a plan that waits for everything still waits: it told them once, until they change one of the things. @param {{ hit_at: string | null }[]} rows */
export const waiting = (rows) => rows.some((r) => !r.hit_at);
