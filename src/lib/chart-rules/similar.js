// "Similar past situations": the companies that looked most like this one does today, on June 30 of each past year,
// with only what was public that day (data/past-cases.json, made by data-service/rating/history.py). It shows what
// followed; it does not say what comes next. Many of the companies were bought or failed since. So matches are found by
// reports alone, which we have for all of them, and one without a price is counted, never replaced.
// Measured in SIMILAR_TEST: measure again after changing `found`. No I/O.

/** Where each figure stands in a stored case; the names are in `columns` of the file. */
const AT = { company: 0, year: 1, business: 2, growth: 6, sales: 7, profit: 8, tag: 9, past: 10, quarter: 11, swing: 12, report: 13, next: 14, against: 15 };
/**
 * What testing showed (Dec 2026: every case of 2017 to 2025 with a price, with matches from the years before it). How
 * the matches did said nothing about how the stock itself did against the S&P 500 a year later: a rank correlation of
 * 0.04, 1.8 standard errors from zero. The size of their moves hinted at the size of its own, but less than its own
 * usual swings do (0.22 and 0.34).
 */
export const SIMILAR_TEST = { cases: 13900, from: 2017, to: 2025 };

const YEAR = 252, QUARTER = 63; // trading days
const PARTS = 4; // growth, profitability, strength and quality, each from 0 to 100
const LEAST = 3; // of those, for a comparison
const EACH = 20; // matches per year

/**
 * @typedef {{ business: (number | null)[], sales: number | null, tag: number | null, past: number | null, quarter: number | null, swing: number | null }} Shape
 *   the four scores, yearly sales in millions of dollars, and the tenths from 0 to 9
 * @typedef {(number | string | null)[]} Case
 */

/** What makes two cases alike, and how much it counts. The business holds four scores, so it counts double. */
export const COMPARED = [{ id: 'business', counts: 2 }, { id: 'size', counts: 1 }, { id: 'tag', counts: 1 }, { id: 'past', counts: 1 }, { id: 'quarter', counts: 1 }, { id: 'swing', counts: 1 }];

/**
 * Whether two figures are close enough to call alike, from the exact numbers: 10 points of 100 for the business, sales
 * at most twice as large, two tenths for the price tag, 15 points for the past year, 10 for three months, and a usual day at most a quarter larger.
 */
export const ALIKE = {
  business: (a, b) => Math.abs(a - b) <= 10, size: (a, b) => Math.max(a, b) <= Math.min(a, b) * 2, tag: (a, b) => Math.abs(a - b) <= 2,
  past: (a, b) => Math.abs(a - b) <= 0.15, quarter: (a, b) => Math.abs(a - b) <= 0.1, swing: (a, b) => Math.max(a, b) <= Math.min(a, b) * 1.25,
};

/** The tenth a value falls in, between the limits stored with the cases. */
export const tenth = (value, limits) => limits.filter(l => l <= value).length;

/** @param {Case} c @returns {Shape} */
export const shapeOf = c => ({ business: /** @type {(number | null)[]} */ (c.slice(AT.business, AT.business + PARTS)), sales: c[AT.sales], tag: c[AT.tag], past: c[AT.past], quarter: c[AT.quarter], swing: c[AT.swing] });

function apart(id, a, b) {
  if (id === 'business') {
    let sum = 0, n = 0;
    for (let i = 0; i < PARTS; i++) if (a.business[i] != null && b.business[i] != null) { sum += Math.abs(a.business[i] - b.business[i]); n++; }
    return n < LEAST ? null : sum / n / 100;
  }
  if (id === 'size') return a.sales > 0 && b.sales > 0 ? Math.min(1, Math.abs(Math.log10(a.sales / b.sales)) / 2) : null;
  return a[id] == null || b[id] == null ? null : Math.abs(a[id] - b[id]) / 9;
}

/**
 * The closest cases of each June 30 by reports alone: the four business scores and yearly sales.
 * @param {Shape} now @param {Case[]} cases @param {number} not the company itself
 * @returns {Case[]} the closest first within a year
 */
export function found(now, cases, not) {
  const years = new Map();
  for (const c of cases) {
    if (c[AT.company] === not) continue;
    const s = shapeOf(c), a = apart('business', now, s), b = apart('size', now, s);
    if (a === null || b === null) continue;
    if (!years.has(c[AT.year])) years.set(c[AT.year], []);
    years.get(c[AT.year]).push([a + b, c]);
  }
  return [...years.values()].flatMap(list => list.sort((a, b) => a[0] - b[0]).slice(0, EACH).map(f => f[1]));
}

/** How far apart two shapes are over everything in COMPARED, from 0 to 1. Null when `b` lacks something `a` has. */
function distance(a, b) {
  let sum = 0, all = 0;
  for (const { id, counts } of COMPARED) {
    if (apart(id, a, a) === null) continue;
    const d = apart(id, a, b);
    if (d === null) return null;
    sum += d * counts; all += counts;
  }
  return all ? sum / all : null;
}

/**
 * A similarity score: 100 is the same in everything we compare, 0 is no closer than the average past case.
 * @param {Shape} now @param {Case[]} cases @returns {(c: Case) => number | null}
 */
export function likeness(now, cases) {
  let sum = 0, n = 0;
  for (const c of cases) { const d = distance(now, shapeOf(c)); if (d !== null) { sum += d; n++; } }
  return c => { const d = distance(now, shapeOf(c)); return d === null || !n ? null : Math.max(0, Math.round(100 * (1 - d / (sum / n)))); };
}

/** One example per year, the match with the highest score, each company once. Only cases with a price then have a score. */
export function examples(matches, like) {
  const order = matches.map(c => ({ c, like: like(c) })).filter(m => m.like !== null).sort((a, b) => b.like - a.like);
  const years = new Set(), companies = new Set();
  return order.filter(({ c }) => !years.has(c[AT.year]) && !companies.has(c[AT.company]) && years.add(c[AT.year]) && companies.add(c[AT.company]));
}

/** The value a share of the way through a list of bands, spread evenly inside its band. In percent. */
function through(bands, moves, share) {
  const order = [...bands].sort((a, b) => a - b), at = share * order.length, band = order[Math.min(order.length - 1, Math.floor(at))];
  const low = band ? moves[band - 1] : -100, high = moves[band] ?? low * 1.5, first = order.indexOf(band), count = order.lastIndexOf(band) - first + 1;
  return low + (high - low) * (at - first) / count;
}

const BARS = [-80, -60, -40, -20, 0, 20, 40, 60, 80, 100]; // limits between the bars of the picture, all of them also in `moves`

/**
 * What followed for all matches. The price moves come from bands a few points wide, so they are close, not exact.
 * @param {Case[]} matches
 * @param {number[]} moves the limits between the bands
 * @param {(c: Case) => string | null} fate how a company ended after that day, if it did
 * @param {Record<string, { next: number }>} market the S&P 500 from each June 30, in percent
 */
export function followed(matches, moves, fate, market) {
  const with_ = matches.filter(c => c[AT.next] != null), own = with_.map(c => c[AT.next]), against = with_.map(c => c[AT.against]), missing = matches.length - own.length;
  const since = { trading: 0, bought: 0, bankrupt: 0, left: 0, silent: 0 };
  for (const c of matches) since[fate(c) ?? 'trading']++;
  if (!own.length) return null;
  const zero = moves.indexOf(0) + 1, gaps = v => Array(missing).fill(v);
  return {
    found: matches.length, companies: new Set(matches.map(c => c[AT.company])).size, priced: own.length, /** what became of all of them since */ since,
    middle: through(own, moves, 0.5), low: through(own, moves, 0.25), high: through(own, moves, 0.75),
    rose: own.filter(b => b >= zero).length, against: through(against, moves, 0.5), beat: against.filter(b => b >= zero).length,
    /** the middle year of the S&P 500 for the same cases */ index: with_.map(c => market[c[AT.year]].next).sort((a, b) => a - b)[own.length >> 1],
    /** the middle if every match without a price had done worse, or better, than all others */
    worst: through([...own, ...gaps(0)], moves, 0.5), best: through([...own, ...gaps(moves.length)], moves, 0.5),
    bars: [...BARS, null].map((to, i) => own.filter(b => (i ? b > moves.indexOf(BARS[i - 1]) : true) && (to === null || b <= moves.indexOf(to))).length),
  };
}

/** What a price had done up to row `at`: over a year, over three months, and its usual daily move. Null without a full year. */
export function priceFacts(closes, at) {
  if (at < YEAR || closes.length <= at) return null;
  const moves = [];
  for (let i = at - YEAR + 1; i <= at; i++) moves.push(Math.log(closes[i] / closes[i - 1]));
  const mean = moves.reduce((t, v) => t + v, 0) / YEAR;
  return { past: closes[at] / closes[at - YEAR] - 1, quarter: closes[at] / closes[at - QUARTER] - 1, swing: Math.sqrt(moves.reduce((t, v) => t + (v - mean) ** 2, 0) / YEAR) };
}

/** The average of the four scores. */
export const average = business => { const v = business.filter(b => b != null); return v.length ? v.reduce((t, b) => t + b, 0) / v.length : null; };

/** A stored case by name. */
export const readCase = c => ({ company: c[AT.company], year: c[AT.year], growth: c[AT.growth], sales: c[AT.sales], profit: c[AT.profit], report: c[AT.report], next: c[AT.next], against: c[AT.against] });
