// "Test a rule": what a plain rule for buying and selling did with one stock, next to simply holding it. The same rules were
// run on thousands of companies, also on those that vanished: data/rule-results.json, made by the scripts in
// project-files/test-my-rule. A change here needs that run again. Pure functions, no I/O.

/** When it bought. The order is the one of rule-results.json. */
export const BUYS = [
  { id: 'now', name: 'Right away', why: 'Bought right away' },
  { id: 'day3', name: 'Down 3% in a day', why: 'Down 3% in a day' },
  { id: 'day5', name: 'Down 5% in a day', why: 'Down 5% in a day' },
  { id: 'fall10', name: '10% below its high', why: '10% below its high' },
  { id: 'fall20', name: '20% below its high', why: '20% below its high' },
  { id: 'fall30', name: '30% below its high', why: '30% below its high' },
  { id: 'high', name: 'Highest in a year', why: 'Highest in a year' },
  { id: 'avg', name: 'Above 200-day average', why: 'Above its 200-day average' },
  { id: 'monthly', name: 'A little each month', why: 'One month’s part' },
];
/** When it sold because of a fall. */
export const FALLS = [
  { id: 'none', name: 'Never' },
  { id: 's5', name: 'Down 5%', why: 'Down 5%' },
  { id: 's10', name: 'Down 10%', why: 'Down 10%' },
  { id: 's20', name: 'Down 20%', why: 'Down 20%' },
  { id: 's30', name: 'Down 30%', why: 'Down 30%' },
  { id: 't10', name: '10% below its best', why: '10% below its best' },
  { id: 't20', name: '20% below its best', why: '20% below its best' },
  { id: 'avg', name: 'Below 200-day avg.', why: 'Below its 200-day average' },
];
/** When it sold because of a gain, in %. */
export const GAINS = [0, 5, 10, 20, 50, 100];
/** How long, in trading days. A year of prices before that is needed for the high and the average. */
export const SPANS = [{ id: '1', name: '1 year', days: 252 }, { id: '5', name: '5 years', days: 1260 }];
export const BEFORE = 252;
export const START = 10_000;
/** Each trade costs 0.1% of its amount. */
const FEE = 0.001;
/** Closer than this, the two are about the same. */
const EVEN = 0.02;

/** What waiting money earned: 3-month Treasury bills in % a year, by month from December 2019. The last one counts from then on. Source: FRED, TB3MS. */
const BILLS_FROM = 2019 * 12 + 11;
const BILLS = [1.54, 1.52, 1.52, .29, .14, .13, .16, .13, .1, .11, .1, .09, .09, .08, .04, .03, .02, .02, .04, .05, .05, .04, .05, .05, .06, .15, .33, .44, .76, .98, 1.49, 2.23, 2.63, 3.13, 3.72, 4.15, 4.25, 4.54, 4.65, 4.69, 4.92, 5.14, 5.16, 5.25,
  5.3, 5.32, 5.34, 5.27, 5.24, 5.22, 5.24, 5.24, 5.24, 5.25, 5.24, 5.2, 5.05, 4.72, 4.51, 4.42, 4.27, 4.21, 4.22, 4.2, 4.21, 4.25, 4.23, 4.25, 4.12, 3.92, 3.82, 3.78, 3.59, 3.57, 3.6, 3.61, 3.61, 3.6, 3.66, 3.73, 3.72, 3.94, 4.05, 4.12];
const bill = day => BILLS[Math.max(0, Math.min(BILLS.length - 1, +day.slice(0, 4) * 12 + +day.slice(5, 7) - 1 - BILLS_FROM))] / 100;

/** @typedef {{ buy: number, fall: number, gain: number }} Rule places in BUYS, FALLS and GAINS */
/** @typedef {{ days: string[], closes: number[], growth: number[] }} Prices oldest first; `growth` is what 1 became with dividends */
/** @typedef {{ from: number, to: number, why: string, end: string | null, gain: number }} Trade places in the prices; `end` is null while it still held */

/** The place of a rule in rule-results.json. */
export const placeOf = r => r.buy * FALLS.length * GAINS.length + r.fall * GAINS.length + r.gain;
/** Buying right away and never selling is what every rule is compared with. */
export const isHolding = r => placeOf(r) === 0;

/**
 * Closing prices with their growth: dividends are put back in on the day the share price dropped by them.
 * @param {{ days: string[], closes: number[], dividends: [string, number][] }} past @returns {Prices}
 */
export function withDividends({ days, closes, dividends }) {
  const paid = new Map();
  for (const [day, amount] of dividends) paid.set(day, (paid.get(day) ?? 0) + amount);
  let sum = 1;
  const growth = closes.map((c, i) => (i ? sum *= (c + (paid.get(days[i]) ?? 0)) / closes[i - 1] : sum));
  return { days, closes, growth };
}

/** Highest close of a year and average of 200 days, for every day that has them. */
function lines(closes) {
  let sum = 0;
  const avg = closes.map((c, i) => { sum += c - (closes[i - 200] ?? 0); return i >= 199 ? sum / 200 : c; });
  const high = closes.map((c, i) => Math.max(...closes.slice(Math.max(0, i - BEFORE + 1), i + 1)));
  return { avg, high };
}

/** The trades of one purchase plan from one day on. A signal is read at the close and traded at the next close. */
function trades(rule, { closes: p }, { avg, high }, from) {
  const { id, why } = BUYS[rule.buy], last = p.length - 1, once = id === 'now' || id === 'monthly', out = [];
  const wants = t => id === 'day3' ? p[t] <= .97 * p[t - 1] : id === 'day5' ? p[t] <= .95 * p[t - 1] : id === 'fall10' ? p[t] <= .9 * high[t] : id === 'fall20' ? p[t] <= .8 * high[t]
    : id === 'fall30' ? p[t] <= .7 * high[t] : id === 'high' ? p[t] >= high[t] * (1 - 1e-9) : p[t] > avg[t];
  const fall = FALLS[rule.fall], gain = GAINS[rule.gain];
  const ends = (t, paid, best) => gain && p[t] >= (1 + gain / 100) * paid ? `Up ${gain}%`
    : ({ none: false, s5: p[t] <= .95 * paid, s10: p[t] <= .9 * paid, s20: p[t] <= .8 * paid, s30: p[t] <= .7 * paid, t10: p[t] <= .9 * best, t20: p[t] <= .8 * best, avg: p[t] < avg[t] })[fall.id] ? fall.why : null;
  let at = once ? from : null, best = once ? p[from] : 0, fresh = true; // after a sale, the reason to buy has to go away before it counts again
  for (let t = from; t < last; t++) {
    if (at === null) {
      if (once) break;
      if (!wants(t)) fresh = true;
      else if (fresh && t + 1 < last) { at = t + 1; best = p[at]; }
    } else if (t > at) {
      best = Math.max(best, p[t]);
      const end = t + 1 < last && ends(t, p[at], best);
      if (end) { out.push({ from: at, to: t + 1, why, end, gain: p[t + 1] / p[at] - 1 }); at = null; fresh = false; }
    }
  }
  if (at !== null && at < last) out.push({ from: at, to: last, why, end: null, gain: p[last] / p[at] - 1 });
  return out;
}

/**
 * What START dollars became with the rule and by holding, over the last days of these prices.
 * @param {Rule} rule @param {Prices} prices @param {number} span trading days
 * @returns {{ start: number, rule: number, hold: number, trades: Trade[], inside: number } | null} null when the prices don't go back far enough
 */
export function runRule(rule, prices, span) {
  const last = prices.closes.length - 1, start = last - span;
  if (start < BEFORE - 1) return null;
  const line = lines(prices.closes), g = prices.growth, waited = [1];
  for (let i = 1; i <= last; i++) waited[i] = waited[i - 1] * (1 + bill(prices.days[i - 1])) ** ((Date.parse(prices.days[i]) - Date.parse(prices.days[i - 1])) / 864e5 / 365.25);
  const parts = BUYS[rule.buy].id === 'monthly' ? 12 : 1, all = [];
  let sum = 0, inside = 0;
  for (let m = 0; m < parts; m++) {
    const list = trades(rule, prices, line, start + 21 * m);
    let money = waited[last] / waited[start];
    for (const t of list) {
      money *= (g[t.to] / g[t.from]) / (waited[t.to] / waited[t.from]) * (1 - FEE) ** (t.end ? 2 : 1);
      inside += t.to - t.from;
    }
    sum += money / parts;
    all.push(...list);
  }
  return { start, rule: START * sum, hold: START * g[last] / g[start] * (1 - FEE), trades: all.sort((a, b) => a.from - b.from), inside: inside / span / parts };
}

/** 1: the rule ended higher, -1: holding did, 0: about the same. */
export const compare = (rule, hold) => Math.abs(rule / hold - 1) <= EVEN ? 0 : rule > hold ? 1 : -1;

/**
 * What the same rule did across all companies.
 * @param {{ hold: number[], market: number, crash: number, runs: number, companies: number, rules: number[][] }} span one length of data/rule-results.json
 */
export function acrossAll(rule, span) {
  const [mean, bad, won, count, crash] = span.rules[placeOf(rule)];
  return { rule: mean, hold: span.hold[0], market: span.market, bad: { rule: bad, hold: span.hold[1] }, won, trades: count, crash: { rule: crash, hold: span.crash }, side: compare(mean, span.hold[0]) };
}
