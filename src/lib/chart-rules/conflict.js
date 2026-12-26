// "Where the evidence disagrees": pairs of facts about one stock that point different ways, such as growing
// sales and a falling price. It names the two facts and never adds them up to a score, because a count would
// only look exact. It is the same for everyone who picks the same holding time, and it never says which of the two
// is right or what to do. Pure functions, no I/O.
import { reportMove, valueFigures } from './means.js';

/**
 * What testing showed (Dec 2026, June 30 of 2012 to 2025, prices of companies still listed in Dec 2026): 14,055 times we
 * compared the side of the company below with a price more than 5% up or down over a year. Whether the two agreed made no
 * dependable difference to the next year against the S&P 500, nor to the number of moves of more than 25 points from it in
 * three months: the same sign in both halves and more than two standard errors were asked for. The other pairs are not tested.
 * Measure again after changing companySide.
 */
export const CONFLICT_TEST = { from: 2012, to: 2025, cases: 14055 };

const STRONG = 60, WEAK = 40; // average place among similar companies, from 0 to 100
const CHEAP = 65, DEAR = 35; // place of the price tag, the same limits as factorWord in company.js
const LEAST = 3; // parts of the rating needed for an average
const DRIFT = 0.2; // the price tag is worked out about once a month; after a larger move than this it no longer holds
const JUMP = 0.03; // a move on a report that is large enough to speak of

const percent = v => `${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
const upDown = v => Math.abs(v) < 0.0005 ? 'level' : `${v < 0 ? 'down' : 'up'} ${percent(v)}`;
const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** How far back the direction looks. */
const FOR = { day: 'for days', short: 'for weeks', medium: 'for months', long: 'for years' };

/**
 * How the business stands next to similar companies, without its price tag, which is compared with it.
 * @param {any} r the answer of /api/company
 * @returns {{ place: number, growth: number | null } | null}
 */
function business(r) {
  const parts = r?.letter ? (r.factors ?? []).filter(f => f.name !== 'Valuation' && f.score != null) : [];
  if (parts.length < LEAST) return r?.group ? { place: { top: 100, middle: 50, bottom: 0 }[r.group], growth: null } : null;
  return { place: parts.reduce((t, f) => t + f.score, 0) / parts.length, growth: parts.find(f => f.name === 'Growth')?.score ?? null };
}

/**
 * Which way the company's own figures point, and the figure that says so. Null when there is none.
 * @param {{ growth: number | null, profit: number | null, place: number | null }} f
 * @returns {{ side: number, text: string } | null}
 */
export function companySide({ growth, profit, place }) {
  if (growth == null && profit == null && place == null) return null;
  if (growth != null && growth < -0.02) return { side: -1, text: `Sales down ${percent(growth)} on a year ago` };
  if (profit != null && profit < 0) return { side: -1, text: 'It is losing money' };
  if (place != null && place <= WEAK) return { side: -1, text: 'Weaker than most like it' };
  if (growth != null && growth > 0.02 && profit != null) return { side: 1, text: `Sales up ${percent(growth)} on a year ago` };
  if (growth == null && place != null && place >= STRONG) return { side: 1, text: 'Stronger than most like it' };
  return { side: 0, text: '' };
}

/** @typedef {{ text: string, up: boolean, plain?: boolean }} Fact plain: neither good nor bad, so its arrow has no color */
/** @typedef {{ id: 'price' | 'report' | 'tag' | 'loss', a: Fact, b: Fact, note: string }} Pair */

/** What both readConflict and the short line on top of the page (points.js) go by. */
function readings(x) {
  const f = x.info?.figures ?? null, v = f ? valueFigures(f, x.now) : null, r = x.compared && typeof x.compared === 'object' ? x.compared : null, own = business(r);
  const growth = v ? v.growth ?? v.yearGrowth : null, profit = f?.profit ?? null;
  return { r, own, growth, profit, side: companySide({ growth, profit, place: own?.place ?? null }) };
}

/** Whether price and company point the same way: 1 or -1, or 0 when either has no clear side or is still loading. */
export function priceAndCompany(x) {
  if (x.compared === undefined) return 0;
  const S = x.L.side, side = readings(x).side?.side ?? 0;
  return S && side ? S === side ? 1 : -1 : 0;
}

/** Where the price tag stands among similar companies, or why we leave it out. */
function priceTag(x, r) {
  const score = r?.letter ? r.factors?.find(f => f.name === 'Valuation')?.score ?? null : null;
  if (score == null) return { score: null, told: x.compared === 'failed' ? 'Could not load' : 'No figures' };
  const then = x.daily.findLast(b => b.t <= r.asOf), since = then ? x.now / then.c - 1 : null;
  if (since == null || Math.abs(since) > DRIFT) return { score: null, told: since == null ? 'No figures' : `Out of date: ${upDown(since)} since ${date(r.asOf)}` };
  return { score, told: `${score >= CHEAP ? 'Cheaper than most' : score <= DEAR ? 'More expensive than most' : 'About average'}, on ${date(r.asOf)}` };
}

/** The stock, its industry and the market over the last three months of trading, or null. */
function background(x) {
  const own = x.daily.slice(-64), from = own[0]?.t, to = own.at(-1)?.t;
  if (own.length < 64) return null;
  const move = rows => { const a = rows?.findLast(b => b.t <= from), z = rows?.findLast(b => b.t <= to); return a && z && a.t !== z.t ? z.c / a.c - 1 : null; };
  const list = [[x.sym, move(own)], x.info?.group && x.fund ? [x.info.group.name, move(x.fund)] : null, ['S&P 500', move(x.market)]].filter(p => p && p[1] != null);
  return list.length > 1 ? list.map(([name, v]) => ({ name, move: v })) : null;
}

/**
 * @param {any} x what readMeans takes, with `loading`, and `compared`: the answer of /api/company, undefined while it loads and 'failed' when it did not
 * @returns {{ state: 'loading' | 'none' | 'some' | 'little', title: string, text: string, pairs: Pair[], seen: [string, string][],
 *   moves: { name: string, move: number }[] | null, next: string, test: string } | null} null for a fund or crypto, which have no company behind them
 */
export function readConflict(x) {
  if (x.basic || x.fundItself || x.L.state === 'no-data') return null;
  const blank = { pairs: [], seen: [], moves: null, next: '', test: '' };
  if (x.loading || x.compared === undefined) return { ...blank, state: 'loading', title: 'Where the evidence disagrees', text: 'Comparing its reports with its price…' };

  const { r, own, growth, profit, side } = readings(x), S = x.L.side, tag = priceTag(x, r), rep = x.info?.report ?? null, months = FOR[x.L.role];
  /** @type {Pair[]} */
  const pairs = [];
  let checked = 0;

  if (S && side) {
    checked++;
    if (side.side && side.side !== S) pairs.push({ id: 'price', a: { text: side.text, up: side.side > 0 }, b: { text: `Price ${S > 0 ? 'rising' : 'falling'} ${months}`, up: S > 0 }, note: 'A price also counts on what may come.' });
  }

  const beat = rep?.expected == null ? null : rep.actual - rep.expected, took = beat == null ? null : reportMove(x);
  if (took?.own != null) {
    checked++;
    const apart = took.own - (took.spy ?? 0), sign = Math.sign(took.own);
    if (Math.abs(beat) >= 0.005 && sign === -Math.sign(beat) && Math.abs(took.own) >= JUMP && apart * sign >= JUMP) pairs.push({ id: 'report', a: { text: `It earned ${beat > 0 ? 'more' : 'less'} than expected`, up: beat > 0 },
      b: { text: `Price ${sign > 0 ? 'rose' : 'fell'} ${percent(took.own)} on that report`, up: sign > 0 }, note: 'The outlook it gives counts too.' });
  }

  if (own && tag.score != null) {
    checked++;
    if (own.place <= WEAK && tag.score <= DEAR) pairs.push({ id: 'tag', a: { text: 'Weaker than most like it', up: false }, b: { text: 'More expensive than most like it', up: true, plain: true },
      note: profit != null && profit < 0 ? 'Next to a loss, almost any price looks high.' : own.growth != null && own.growth >= CHEAP ? 'Buyers may pay for its fast growth.' : 'Buyers may count on better times.' });
    if (own.place >= STRONG && tag.score >= CHEAP) pairs.push({ id: 'tag', a: { text: 'Stronger than most like it', up: true }, b: { text: 'Cheaper than most like it', up: false, plain: true }, note: 'Buyers may see a risk we do not.' });
  }

  if (growth != null && profit != null) {
    checked++;
    if (growth > 0.02 && profit < 0) pairs.push({ id: 'loss', a: { text: `Sales up ${percent(growth)} on a year ago`, up: true }, b: { text: 'It is losing money', up: false }, note: 'Growth may or may not pay off later.' });
  }

  const gone = x.info === null ? 'Could not load' : 'No figures';
  return {
    state: pairs.length ? 'some' : checked ? 'none' : 'little',
    title: pairs.length ? 'Where the evidence disagrees' : checked ? 'No disagreement found' : 'Too little to compare',
    text: pairs.length ? `${pairs.length > 1 ? 'In each pair, both' : 'Both'} facts are true. We don’t know which will matter more.` : checked ? 'None of the facts we could compare point against each other.' : 'We need its reports and a clear direction of its price.',
    pairs,
    seen: [
      ['Price', S ? `${S > 0 ? 'Rising' : 'Falling'} ${months}` : 'No clear direction'],
      ['Sales', growth == null ? gone : `${upDown(growth)[0].toUpperCase()}${upDown(growth).slice(1)} on a year ago`],
      ['Profit, last four quarters', profit == null ? gone : profit < 0 ? 'A loss' : 'A profit'],
      ['Similar companies', own ? `${own.place >= STRONG ? 'Stronger than most' : own.place <= WEAK ? 'Weaker than most' : 'About average'}, by its report to ${date(r.end)}` : x.compared === 'failed' ? 'Could not load' : 'Not compared'],
      ['Price tag', tag.told],
      ['Last report', !rep ? x.info === null || x.info.failed?.includes('report') ? 'Could not load' : 'None in four months' : beat == null ? 'No forecast to compare' : `${Math.abs(beat) < 0.005 ? 'As expected' : beat > 0 ? 'More than expected' : 'Less than expected'}, ${date(rep.day)}`],
    ],
    moves: background(x),
    next: x.next ? `Next report: ${date(x.next)}${x.earnings ? `, which usually moves it ${percent(x.earnings.usual)}` : ''}` : 'Next report: no date set yet',
    test: `For company against price we looked at ${CONFLICT_TEST.from} to ${CONFLICT_TEST.to}. Whether the two agreed made no dependable difference to the year after. Companies that failed or were bought since are missing from that test. The other pairs are not tested yet.`,
  };
}
