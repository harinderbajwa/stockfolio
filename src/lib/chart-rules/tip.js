// "Check a tip": what somebody who recommends a stock tends to leave out. The same for everyone who enters the same
// stock, and it never says what to do with it. Pure functions, no I/O.

import { LETTER_WORDS, readCompany } from './company.js';
import { earningsMove, readRisk, spread, YEAR } from './risk.js';

/** How long the tip gives the price, in trading days. */
export const TIMES = [{ id: '1m', name: '1 month', days: 21 }, { id: '3m', name: '3 months', days: 63 }, { id: '6m', name: '6 months', days: 126 }, { id: '1y', name: '1 year', days: 252 }];

/**
 * How often, in percent, a price was reached at some point within so many trading days. The first figure is for a
 * price no distance away, each next one for a quarter more of the stock's usual swing over that time.
 * Counted on past prices: the textbook formula gave chances up to 15 points too high, so it is not used.
 */
const REACHED = {
  21: { up: [100, 70.2, 54.9, 39, 26.3, 17, 11, 6.9, 4.5, 2.7, 2, 1.2, 0.8, 0.5, 0.4, 0.3, 0], down: [100, 68.9, 52.1, 36.6, 25.1, 17.2, 12.4, 8.5, 6, 4.2, 3.1, 2.7, 1.8, 1.6, 1.1, 1.1, 0.4] },
  63: { up: [100, 76.7, 58.7, 41.3, 28.1, 18.1, 11.6, 7, 4.3, 2.5, 1.5, 0.9, 0.6, 0.3, 0.3, 0.2, 0.1], down: [100, 71.8, 53, 37.3, 26.5, 18.3, 13.2, 9.3, 7.1, 4.8, 4.3, 3.2, 2.4, 2.3, 1.8, 1.4, 0.9] },
  126: { up: [100, 79.3, 60.4, 43.1, 29.4, 19.2, 12, 7.6, 4.6, 2.8, 1.9, 1.1, 0.8, 0.4, 0.3, 0.2, 0.1], down: [100, 72.4, 52.2, 37.2, 27.2, 19.4, 14.2, 10.7, 8, 6.1, 4.6, 3.8, 3.3, 2.6, 1.9, 1.9, 1.7] },
  252: { up: [100, 80.9, 62.2, 45.5, 31.6, 21.2, 13.6, 9, 5.4, 3.8, 2.1, 1.5, 1, 0.6, 0.6, 0.4, 0.4], down: [100, 71.3, 51.4, 37.9, 28.2, 21.4, 16.5, 11.9, 10, 7, 5.8, 5, 4.4, 3.8, 3, 2.7, 2.7] },
};
/** Dec 2026: learned on 247 US stocks, then tried on 269 others. `off` is the most a group of them was away from the table, in points. */
export const TIP_TEST = { learned: 247, stocks: 269, from: 2000, to: 2026, off: 3.4 };

/**
 * How often a price this far away was reached in that time, in percent.
 * @param {number} price @param {number} target @param {number} step the stock's usual day, from `spread` @param {number} days one of TIMES
 */
export function reached(price, target, step, days) {
  const far = Math.log(target / price), row = REACHED[days][far >= 0 ? 'up' : 'down'];
  const at = Math.min(row.length - 1, Math.abs(far) / (step * Math.sqrt(days)) * 4), i = Math.min(row.length - 2, Math.floor(at));
  return row[i] + (row[i + 1] - row[i]) * (at - i);
}

/** 28 -> "3 in 10", 7 -> "1 in 14". */
export function odds(percent) {
  if (percent < 1) return 'Fewer than 1 in 100';
  if (percent >= 95) return 'Nearly always';
  return percent >= 15 ? `About ${Math.round(percent / 10)} in 10` : `About 1 in ${Math.round(100 / percent)}`;
}

const usd = v => '$' + v.toLocaleString('en-US', v < 1000 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
const pct = v => { const p = Math.abs(v) * 100; return `${p < 10 ? Math.round(p * 10) / 10 : Math.round(p).toLocaleString('en-US')}%`; };
const money = v => v >= 1e9 ? `$${(v / 1e9).toFixed(1).replace('.0', '')} billion` : v >= 1e6 ? `$${Math.round(v / 1e6)} million` : v >= 1e5 ? `$${(v / 1e6).toFixed(1)} million` : 'Less than $100,000';

/**
 * @typedef {{ id: string, label: string, big: string, text: string, state: 'look' | 'good' | 'unknown' | null, more?: { text: string, href: string } }} Card
 * @typedef {{ price: number, step: number | null, low: number | null, high: number | null }} Now
 */

/**
 * The price that came with the tip, or how far the stock may move when there was none.
 * @param {Now} now @param {number | null} target @param {number} days
 * @returns {Card}
 */
export function promised(now, target, days) {
  const time = TIMES.find(t => t.days === days)?.name;
  if (now.step === null || now.low === null || now.high === null) return { id: 'price', label: target ? 'Reaching that price' : 'How far it may move', big: 'Too new to say', text: 'It has traded for less than a year. We need more past prices.', state: 'unknown' };
  if (!target) return { id: 'price', label: 'In three months', big: `${usd(now.low)} to ${usd(now.high)}`, text: `Where it is likely to be, going by its own swings. It is at ${usd(now.price)} now.`, state: null };
  const move = target / now.price - 1;
  if (Math.abs(move) < 0.005) return { id: 'price', label: `Reaching ${usd(target)}`, big: 'It is there now', text: `The price is ${usd(now.price)}.`, state: null };
  const often = reached(now.price, target, now.step, days);
  return {
    id: 'price', label: `Reaching ${usd(target)} within ${time}`, big: odds(often), state: often < 30 ? 'look' : null,
    text: `That is ${pct(move)} ${move > 0 ? 'above' : 'below'} today’s ${usd(now.price)}. This is how often stocks that swing this much moved that far, if only for a day.`,
  };
}

const MONTH = 21, WEEK = 5;
/** Below this much traded a day a few buyers can move a stock. For a share that costs less than CHEAP we say so sooner. */
const THIN = 5e6, CHEAP = 5, THIN_CHEAP = 25e6;
/** What the SEC says about tips that are made up to sell shares at a higher price. */
export const FAKE_TIPS = 'https://www.investor.gov/protect-your-investments/fraud/types-fraud/pump-and-dump-schemes';
const LOST = 'It could not be loaded just now.';
const gone = (id, label) => ({ id, label, big: 'Not loaded', text: LOST, state: 'unknown' });

/** @param {{ c: number }[]} daily @returns {Card} */
function already(daily) {
  const label = 'What already happened';
  if (daily.length < YEAR + MONTH + 1) return { id: 'month', label, big: 'Too new to say', text: 'We cannot tell yet what a usual month is for it.', state: 'unknown' };
  const now = daily.at(-1).c / daily.at(-1 - MONTH).c - 1, before = daily.slice(-YEAR - MONTH - 1, -MONTH);
  // the average size of a month's move, going by the year before this month
  const usual = 0.8 * Math.sqrt(MONTH) * spread(before.slice(1).map((b, i) => Math.log(b.c / before[i].c)));
  const times = Math.abs(Math.log1p(now)) / usual, big = Math.abs(now) < 0.005 ? 'No change in a month' : `${now > 0 ? 'Up' : 'Down'} ${pct(now)} in a month`;
  return { id: 'month', label, big, state: times >= 2 ? 'look' : null, text: times >= 2 ? `About ${Math.round(times)} times its usual month. Part of the move is already over.` : `Nothing unusual. In a usual month it moves about ${pct(usual)}.` };
}

/** @param {{ c: number, v: number }[]} daily @param {number} price @returns {Card} */
function traded(daily, price) {
  const label = 'How much it trades', middle = a => [...a].sort((x, y) => x - y)[a.length >> 1], days = daily.slice(-63 - WEEK), before = days.slice(0, -WEEK);
  if (before.length < MONTH) return { id: 'traded', label, big: 'Too new to say', text: 'It has only just started trading.', state: 'unknown' };
  const a = middle(before.map(b => b.c * b.v)), rush = days.slice(-WEEK).reduce((t, b) => t + b.v, 0) / WEEK / middle(before.map(b => b.v));
  const small = a < (price < CHEAP ? THIN_CHEAP : THIN), big = `${money(a)} a day`, more = { text: 'How fake tips work', href: FAKE_TIPS };
  if (small) return { id: 'traded', label, big, state: 'look', more, text: `That is little. A few buyers can push such a price up, and fake tips count on that.${rush >= 3 ? ` This week ${Math.round(rush)} times more shares than usual changed hands.` : ''}` };
  if (rush >= 3) return { id: 'traded', label, big: `${Math.round(rush)} times the usual`, text: 'That many shares changed hands this week. Many people heard something, not only you.', state: 'look' };
  return { id: 'traded', label, big, text: 'Enough that a few buyers can hardly move the price.', state: 'good' };
}

const dayName = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** @returns {Card} */
function report(daily, reports, today) {
  const label = 'Next earnings report';
  if (reports === undefined) return gone('report', label);
  const move = earningsMove(daily, reports?.past ?? []), usual = move ? `Its past reports moved the price about ${pct(move.usual)}, up or down.` : 'We have too few past reports to say how far they move the price.';
  if (!reports?.next || reports.next < today) return { id: 'report', label, big: 'No date yet', text: usual, state: 'unknown' };
  const left = Math.round((Date.parse(reports.next) - Date.parse(today)) / 864e5);
  return { id: 'report', label, big: left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : left <= 30 ? `In ${left} days` : dayName(reports.next), text: usual, state: left <= 30 ? 'look' : null };
}

/** @returns {Card} */
function ride(risk) {
  const label = 'How bumpy it is';
  if (!risk) return { id: 'bumpy', label, big: 'Too new to say', text: 'We need a year of prices.', state: 'unknown' };
  return { id: 'bumpy', label, big: risk.ride.name, text: `About ${risk.ride.odds} such stocks fell 20% or more at some point in six months.`, state: risk.step < 2 ? 'good' : 'look' };
}

/** @returns {Card} */
function company(rating, today) {
  const label = 'The company behind it';
  if (rating === undefined) return gone('company', label);
  const r = readCompany(rating, today);
  if (!r.letter && !r.group) return { id: 'company', label, big: 'No grade', text: r.text, state: 'unknown' };
  return { id: 'company', label, big: r.letter ? `${r.letter}: ${LETTER_WORDS[r.letter].title.toLowerCase()}` : r.title, text: r.text, state: { up: 'good', down: 'look' }[r.tone] ?? null };
}

/** @returns {Card} */
function similar(all) {
  const label = 'Companies that looked like this one';
  if (all === undefined) return gone('similar', label);
  if (!all?.priced) return { id: 'similar', label, big: 'Nothing to compare', text: 'We lack the figures to find similar cases.', state: 'unknown' };
  const ten = n => Math.round(n / all.priced * 10);
  return { id: 'similar', label, big: `${ten(all.beat)} in 10 beat the market`, text: `${ten(all.rose)} in 10 went up within a year, in ${all.priced.toLocaleString('en-US')} past cases. It is history, not a forecast.`, state: null };
}

/**
 * Everything but the promised price.
 * @param {{ daily: { t: string, c: number, v: number }[], price: number, today: string, fund: boolean,
 *   reports: { past: string[], next: string | null } | undefined, rating: any, similar: { priced: number, rose: number, beat: number } | null | undefined }} x
 *   undefined for what could not be loaded, null for what there is not
 * @returns {{ now: Now, cards: Card[] }}
 */
export function readTip({ daily, price, today, fund, reports, rating, similar: all }) {
  const risk = readRisk(daily, price), moves = daily.slice(-YEAR - 1).map((b, i, a) => i ? Math.log(b.c / a[i - 1].c) : 0).slice(1);
  return {
    now: { price, step: risk && spread(moves), low: risk?.low ?? null, high: risk?.high ?? null },
    cards: [already(daily), traded(daily, price), ...(fund ? [] : [report(daily, reports, today)]), ride(risk), ...(fund ? [] : [company(rating, today), similar(all)])],
  };
}

/** What to ask whoever gave the tip. The same for every stock. */
export const QUESTIONS = ['Do you own it already, and since when?', 'Is anybody paying you to share this?', 'What would prove you wrong?'];
