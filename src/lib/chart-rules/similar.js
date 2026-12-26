// "Similar past situations": which company of each past year looked most like this one does today. Every past
// case is a company on June 30 of a year, with only what was public that day (data/past-cases.json, made by
// data-service/rating/history.py). It shows what followed; it does not say what comes next. Measured in SIMILAR_TEST:
// measure again after changing anything here. Pure functions, no I/O.

/** Where each figure stands in a stored case; the names are in `columns` of the file. */
const AT = { company: 0, year: 1, business: 2, growth: 6, sales: 7, profit: 8, tag: 9, past: 10, quarter: 11, swing: 12, report: 13 };
/**
 * What testing showed (Dec 2026: every case of 2017 to 2025, with matches from the years before it). How the matches
 * did a year later said nothing about how the stock itself did against the S&P 500: a rank correlation of 0.01. The
 * size of their moves did hint at the size of its own, but less than the stock's own usual swings do (0.26 and 0.35). A first version that
 * also compared yearly sales gave the same answer.
 */
export const SIMILAR_TEST = { cases: 11888, from: 2017, to: 2025 };

const YEAR = 252, QUARTER = 63; // trading days
const PARTS = 4; // growth, profitability, strength and quality, each from 0 to 100
const LEAST = 3; // of those, for a comparison

/**
 * @typedef {{ business: (number | null)[], sales: number | null, tag: number | null, past: number | null, quarter: number | null, swing: number | null }} Shape
 *   the four scores, yearly sales in millions of dollars, and the tenths from 0 to 9
 * @typedef {(number | string | null)[]} Case
 */

/** What is compared, and how much it counts. The business holds four scores, so it counts double. */
export const COMPARED = [{ id: 'business', counts: 2 }, { id: 'tag', counts: 1 }, { id: 'past', counts: 1 }, { id: 'quarter', counts: 1 }, { id: 'swing', counts: 1 }];

/**
 * Whether two figures are close enough to call alike, from the exact numbers: 10 points of 100 for the business, two
 * tenths for the price tag, 15 points for the past year, 10 for three months, and a usual day at most a quarter larger.
 */
export const ALIKE = {
  business: (a, b) => Math.abs(a - b) <= 10, tag: (a, b) => Math.abs(a - b) <= 2,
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
 * The closest company of each year, each company once, oldest first.
 * @param {Shape} now
 * @param {Case[]} cases
 * @param {{ not?: Set<number>, before?: number }} [only] companies to leave out, and the year to stop before
 * @returns {Case[] | null} null when we know too little about this stock
 */
export function closest(now, cases, { not = new Set(), before = Infinity } = {}) {
  const has = COMPARED.filter(({ id }) => apart(id, now, now) !== null);
  if (['business', 'past', 'quarter', 'swing'].some(id => !has.some(h => h.id === id))) return null;
  const found = [];
  for (const c of cases) {
    if (not.has(c[AT.company]) || c[AT.year] >= before || c[AT.swing] == null) continue;
    const s = shapeOf(c);
    let sum = 0;
    for (const { id, counts } of has) { const d = apart(id, now, s); if (d === null) { sum = NaN; break; } sum += d * counts; }
    if (sum === sum) found.push([sum, c]);
  }
  found.sort((a, b) => a[0] - b[0]);
  const years = new Set(), companies = new Set(), out = [], all = new Set(found.map(f => f[1][AT.year])).size;
  for (const [, c] of found) {
    if (years.has(c[AT.year]) || companies.has(c[AT.company])) continue;
    years.add(c[AT.year]); companies.add(c[AT.company]);
    out.push(c);
    if (years.size === all) break;
  }
  return out.sort((a, b) => a[AT.year] - b[AT.year]);
}

/**
 * The companies with the most similar business and sales on June 30 of each year, also those without a price today.
 * @param {Shape} now @param {Case[]} cases @param {number} each how many a year @param {Set<number>} not
 */
export function sameBusiness(now, cases, each, not) {
  const years = new Map();
  for (const c of cases) {
    if (not.has(c[AT.company])) continue;
    const s = shapeOf(c), a = apart('business', now, s), b = apart('size', now, s);
    if (a === null || b === null) continue;
    if (!years.has(c[AT.year])) years.set(c[AT.year], []);
    years.get(c[AT.year]).push([a + b, c]);
  }
  return [...years.values()].flatMap(list => list.sort((a, b) => a[0] - b[0]).slice(0, each).map(f => f[1]));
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
export const readCase = c => ({ company: c[AT.company], year: c[AT.year], growth: c[AT.growth], sales: c[AT.sales], profit: c[AT.profit], report: c[AT.report] });
