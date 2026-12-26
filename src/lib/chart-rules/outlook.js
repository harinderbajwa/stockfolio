// "My time frame" on the picture at the top of Charts: how far back it looks and how far ahead its likely
// range reaches. Someone who thinks in days sees the past week and the next trading day, not three months.
// The ranges come from risk.js and events.js, so they say how far a price may move, never which way.
// Measured in OUTLOOK_TEST. Pure functions, no I/O.
import { EVENT_TEST, MONTH, readRange } from './events.js';
import { QUARTER, readRisk, RISK_TEST, YEAR } from './risk.js';

/**
 * For each time frame: `days` ahead in trading days, `back` in trading days (`bars`: drawn from 15 minute
 * candles, because a week has only five closes), and both in words.
 */
export const SPANS = {
  day: { days: 1, name: 'Next trading day', within: 'in one trading day', back: 5, past: 'The past week', bars: true },
  short: { days: MONTH, name: 'Next month', within: 'in a month', back: QUARTER, past: 'The past three months' },
  medium: { days: QUARTER, name: 'Next three months', within: 'in three months', back: YEAR, past: 'The past year' },
  long: { days: YEAR, name: 'Next year', within: 'in a year', back: 5 * YEAR, past: 'The past five years' },
};

/**
 * What testing showed (Dec 2026: 495 US stocks, month ends 1995 to 2026, and every report since 2004): how often
 * the price ended inside the range. `report` counts days with an earnings report, `y2008` readings made that year.
 * For a year ahead, `crash` counts readings made from October 2007 to September 2008.
 */
export const OUTLOOK_TEST = { stocks: 495, from: 1995, to: 2026, day: { inside: 79, report: 89, y2008: 71 }, year: { inside: 80, crash: 57 } };

/** Prices of a range in words: rounded with `about`, or in cents when a day's range is so narrow that round dollars would hide it.
 * @param {{ days: number, low: number | null, high: number | null } | null | undefined} o
 * @param {(v: number) => string} about */
export const inRange = (o, about) => o?.days === 1 && o.low != null && o.high != null && o.high - o.low < 20 ? v => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : about;

/** Fewer than 1 in 100 reports came within this many days of the one before (484 US stocks, 2002 to 2026). */
const SOON = 60;

const HOW = 'We stretch the size of its daily moves, over the last three months and the last year, to';
const RULES = {
  day: 'We take the size of its usual daily move, over the last three months and the last year. With an earnings report due, we use its past moves around reports.',
  short: `${HOW} a month ahead, and add its past moves around earnings reports when one is due.`,
  medium: `${HOW} three months ahead.`,
  long: `${HOW} a year ahead.`,
};
const ended = (inside, stocks, from, to) => `The price ended inside the range ${inside}% of the time (${stocks} US stocks, ${from} to ${to})`;
/** How often it was right, for the picture beside it. */
function record(role, report) {
  const T = OUTLOOK_TEST, [inside, x] = role === 'day' ? [report ? T.day.report : T.day.inside, T] : role === 'short' ? [report ? EVENT_TEST.month.report : EVENT_TEST.month.none, EVENT_TEST] : role === 'long' ? [T.year.inside, T] : [RISK_TEST.inside, RISK_TEST];
  return { inside, on: `${x.stocks} US stocks, ${x.from} to ${x.to}` };
}
/** What the test of this range showed, in a sentence or two. */
function tested(role, report) {
  const T = OUTLOOK_TEST, E = EVENT_TEST, R = RISK_TEST;
  if (role === 'day') return `${ended(T.day.inside, T.stocks, T.from, T.to)}, and ${T.day.y2008}% in 2008.${report ? ` With an earnings report due it was ${T.day.report}%.` : ''}`;
  if (role === 'short') return `${ended(report ? E.month.report : E.month.none, E.stocks, E.from, E.to)}.`;
  if (role === 'long') return `${ended(T.year.inside, T.stocks, T.from, T.to)}. Before the 2008 crash it was only ${T.year.crash}%.`;
  return `${ended(R.inside, R.stocks, R.from, R.to)}, and ${R.crash}% in the 2008 crash.`;
}

/**
 * @typedef {{ days: number, name: string, within: string, back: number, past: string, low: number | null, high: number | null, note: string, why: string, rule: string, test: string, inside: number, on: string }} Outlook
 *   low, high: null when we have no range, and `why` says why. note: what the range counts on, about earnings reports.
 *   inside: how often, in percent, the price ended in such a range in our tests, and `on` what
 */

/**
 * The likely range for a time frame.
 * @param {string} role
 * @param {{ t: string, c: number }[]} daily closed daily candles, oldest first
 * @param {number} price today's price
 * @param {{ past: string[], next: string | null } | null | 'loading' | 'failed'} reports its earnings reports: null for a fund, which has none
 * @returns {Outlook}
 */
export function readOutlook(role, daily, price, reports) {
  const S = SPANS[role] ?? SPANS.medium, base = { days: S.days, name: S.name, within: S.within, back: S.back, past: S.past, rule: RULES[role] ?? RULES.medium };
  /** @returns {Outlook} */
  const none = why => ({ ...base, low: null, high: null, note: '', why, test: '', inside: 0, on: '' });
  if (!daily || daily.length <= YEAR) return none('Our range needs a full year of prices.');
  if (S.days >= QUARTER) { // long enough to have a report in it nearly always, so the past moves already count them
    const r = S.days === QUARTER ? readRisk(daily, price) : readRange(daily, price, S.days, null);
    return r ? { ...base, low: r.low, high: r.high, note: '', why: '', test: tested(role, false), ...record(role, false) } : none('We could not work out a range from its prices.');
  }
  if (reports === 'loading') return none('Checking for an earnings report…');
  if (reports === 'failed') return none('We could not check for an earnings report, so we give no range.');
  const r = readRange(daily, price, S.days, reports);
  if (!r) return none('An earnings report is due, and we know too few of its past ones to size the move.');
  // the next date is not known yet, but companies hardly ever report again so soon
  const today = daily[daily.length - 1].t, last = reports?.past.filter(d => d <= today).sort().at(-1), quiet = !!last && (Date.parse(today) - Date.parse(last)) / 86_400_000 + S.days * 1.4 <= SOON;
  return { ...base, low: r.low, high: r.high, note: r.report ? 'with an earnings report' : r.sure || quiet ? '' : 'if no earnings report comes', why: '', test: tested(role, r.report), ...record(role, r.report) };
}
