// What a stock pays, read from its past payments, and the warning signs before a cut. Nothing here says what comes next: the odds
// are what happened to earlier companies with the same number of signs (DIVIDEND_TEST). Pure, no I/O.

const DAY = 864e5, days = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;
const back = (day, n) => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);
const middle = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
/** Times a year a company can pay, with the usual days between two payments. */
const RHYTHM = [[12, 30], [4, 91], [2, 182], [1, 365]];
/** A payment this many times the usual one is a one-off. A dividend this part of the old one is a cut. */
const ONE_OFF = 1.8, CUT = 0.9;

/**
 * @typedef {{ yearly: number, times: number, last: number, lastDay: string, was: string | null, up: number | null, varies: boolean, extra: boolean, pays: [string, number][] }} Pay
 *   `yearly`: what a share pays in a year at today's rate; `was`: the day of its last cut in the past three years; `up`: how much more than a year
 *   ago, as a part; `varies`: a different amount almost every time; `extra`: one-offs in the past year were left out; `pays`: the usual payments of the past year
 */

/**
 * What a share pays now. Null when it pays nothing (or stopped), or too little is known.
 * @param {[string, number][]} all every payment, oldest first, per share as counted today, by the first day a buyer no longer gets it
 * @param {string} today @returns {Pay | null}
 */
export function readPay(all, today) {
  const list = all.filter(([d]) => d <= today && d > back(today, 5 * 365));
  // the usual amount around a payment, so that an old one is not held against today's; one as large as its neighbour is a raise, not a one-off
  const usual = list.filter(([d, v], i) => [list[i - 1], list[i + 1]].some((p) => p && Math.abs(p[1] / v - 1) < 0.1) || v <= ONE_OFF * middle(list.filter(([o]) => Math.abs(days(o, d)) <= 400).map(([, a]) => a)));
  if (usual.length < 2) return null;
  const gaps = usual.slice(-9).map(([d], i, a) => i ? days(a[i - 1][0], d) : 0).slice(1), gap = middle(gaps);
  const [times, apart] = RHYTHM.reduce((best, r) => Math.abs(Math.log(gap / r[1])) < Math.abs(Math.log(gap / best[1])) ? r : best);
  const [lastDay, last] = usual.at(-1);
  if (days(lastDay, today) > apart * 1.5 + 10 || usual.length < times) return null;
  const year = usual.slice(-times), sum = year.reduce((t, [, v]) => t + v, 0), uneven = times === 1 && usual.slice(-4).some(([, v], i, l) => i && Math.abs(v / l[i - 1][1] - 1) > 0.2), varies = uneven || times >= 4 && new Set(usual.slice(-8).map(([, v]) => v.toFixed(3))).size >= 6;
  const yearly = varies || times < 4 ? sum : Math.min(sum, last * times); // after a cut, what it pays now
  // the same payment a year earlier; one that varies is only compared by whole years
  const pair = usual.map(([d, v], i) => ({ d, v, old: usual[i - times]?.[1] })).filter(x => x.old), low = x => x?.v <= CUT * x?.old;
  const was = varies ? (() => { const s = [0, 1, 2, 3].map(k => usual.slice(-times * (k + 1), k ? -times * k : undefined)).filter(y => y.length === times).map(y => y.reduce((t, [, v]) => t + v, 0)); return s.some((v, i) => i && s[i - 1] <= CUT * v) ? usual.at(-times)[0] : null; })()
    : pair.findLast((x, i) => low(x) && !low(pair[i - 1]) && x.d > back(today, 3 * 365))?.d ?? null; // the first of the lower ones
  return { yearly, times, last, lastDay, was, up: pair.at(-1)?.d === lastDay ? last / pair.at(-1).old - 1 : null, varies, extra: list.some(p => !usual.includes(p) && p[0] > back(today, 365)), pays: year };
}

/** More than this part of the price a year is a high dividend. */
export const HIGH = 0.05;
/** The warning signs. `said` stands beside a stock. */
export const SIGNS = [
  { id: 'profit', said: 'Pays out more than it earns' },
  { id: 'cash', said: 'Pays out more cash than comes in' },
  { id: 'high', said: 'Very high for its price' },
  { id: 'before', said: 'Was cut before' },
];
/**
 * Which signs a stock has, and which we can't tell. All amounts for the whole company, over a year.
 * @param {Pay} pay @param {{ price: number | null, shares: number | null, profit: number | null, free: number | null }} x `free`: cash from the business after investments
 */
export function signsOf(pay, { price, shares, profit, free }) {
  const paid = shares ? pay.yearly * shares : null;
  const has = { profit: profit === null ? null : profit <= 0 || (paid === null ? null : paid > profit), cash: paid === null || free === null ? null : paid > free, high: price ? pay.yearly / price > HIGH : null, before: !!pay.was };
  return { yes: SIGNS.filter(s => has[s.id]), unknown: SIGNS.filter(s => has[s.id] === null) };
}

/**
 * How many in 100 were cut by 10% or more, or stopped, within a year, by the number of signs: 0, 1, 2, and 3 or more. 8,277 cases of ordinary US
 * companies on each June 30 of 2013 to 2025 (2013-2018: 1.5, 4.3, 13, 39; 2019-2025: 2.7, 8.5, 22, 30). Companies gone since are missing.
 * Banks, insurers and property companies pay by other rules and were not tested. Measure again after changing readPay or a sign.
 */
export const DIVIDEND_TEST = { from: 2013, to: 2025, cases: 8277, cut: [2.2, 6.8, 18.2, 32.4], odds: ['1 in 45', '1 in 15', '1 in 5', '1 in 3'], high: 31, rest: 3 };

/**
 * @typedef {{ s: string, name: string, pay: Pay, price: number, usual: boolean, signs: string[], unknown: string[] }} Payer
 *   `usual`: an ordinary company, which the odds are for; `signs` and `unknown` are ids of SIGNS
 */
/** The group of the odds: 0 to 3, or null when they are not for this one. @param {Payer} x */
export const groupOf = x => x.usual ? Math.min(3, x.signs.length) : null;
/** What a stock pays a year for each dollar put in. @param {Payer} x */
export const yieldOf = x => x.pay.yearly / x.price;
/** The usual yearly payment for each dollar in a group: the middle one. @param {Payer[]} list */
export const usualYield = list => list.length ? middle(list.map(yieldOf)) : null;

/** A year of payments by month, January first, in dollars a share, if it pays as it did in the past year. @param {Pay} pay @returns {number[]} */
export function byMonth(pay) {
  const out = Array(12).fill(0), sum = pay.pays.reduce((t, [, v]) => t + v, 0);
  for (const [d, v] of pay.pays) out[Number(d.slice(5, 7)) - 1] += v / sum * pay.yearly;
  return out;
}

/** How close `nextPay` came in the past: cases, and of 100 how many dates within a week and how many amounts within a tenth (stopped ones count as misses). */
export const NEXT_TEST = { from: 2013, to: 2025, cases: 17781, date: 89, amount: 89 };
/**
 * About when a share has to be owned for the next payment, and about how much it pays, if it goes on as before: the day of the same payment
 * a year ago (for a monthly one, a month after the last), and the last amount. Null for one payment a year that jumps about. It is not an announced date.
 * @param {Pay} pay @returns {{ day: string, amount: number } | null}
 */
export function nextPay(pay) {
  if (pay.times === 1 && pay.varies) return null;
  return { day: pay.times === 12 ? back(pay.lastDay, -30) : back(pay.pays[0][0], -364), amount: pay.last };
}

/** @typedef {Payer & { about: string, ride: number | null }} Peer `about`: its industry, "" when it fits none; `ride`: 0 calm to 3 very bumpy, null when unknown */
/**
 * The payers like this one, itself included, in the order of `list`: the same industry, and as bumpy or one step from it. A fixed rule,
 * the same for everyone. It takes those that pay less as well as those that pay more. Null when its industry or ride is not known.
 * @template {Peer} T @param {T} x @param {T[]} list @returns {T[] | null}
 */
export const alike = (x, list) => x.about && x.ride !== null ? list.filter(y => y.about === x.about && y.ride !== null && Math.abs(y.ride - x.ride) <= 1) : null;
