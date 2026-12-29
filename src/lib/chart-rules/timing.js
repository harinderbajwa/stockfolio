// When news came out, next to when the price moved. A filing after the close can't explain that day's move.
// This only puts times in order: news that came before a move may still have nothing to do with it.
// Pure functions, no I/O.
import { size } from './size.js';

const ny = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** @param {number} at seconds since 1970 */
function newYork(at) {
  const p = Object.fromEntries(ny.formatToParts(new Date(at * 1000)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}
const OPEN = 9 * 60 + 30;
/** The market closes at 1 PM the day after Thanksgiving, on Christmas Eve and on July 3, when those are trading days. */
function closing(day) {
  const d = new Date(day + 'T12:00:00Z'), md = day.slice(5);
  return md === '12-24' || md === '07-03' || (md >= '11-23' && md <= '11-29' && d.getUTCDay() === 5) ? 13 * 60 : 16 * 60;
}

/**
 * When something came out, in New York time.
 * @param {number} at seconds since 1970
 * @returns {{ day: string, part: 'before' | 'during' | 'after' }} on a day without trading the part means nothing
 */
export function partOfDay(at) {
  const { day, minutes } = newYork(at);
  return { day, part: minutes < OPEN ? 'before' : minutes < closing(day) ? 'during' : 'after' };
}

/** Minutes since midnight in New York, and when the market opens and closes that day. @param {number} at */
export function minutesIn(at) {
  const { day, minutes } = newYork(at);
  return { minutes, open: OPEN, close: closing(day) };
}

/** The first trading day whose close came after it, or null when none has. @param {string[]} days @param {number} at */
export function feltOn(days, at) {
  const { day, part } = partOfDay(at);
  return days.find(d => part === 'after' ? d > day : d >= day) ?? null;
}

/** How many days to look back, and how many of those with a big move to look into. */
export const LOOK = 10;

/**
 * The days of the last two weeks on which the stock moved more than it usually does, newest first, each with
 * what came out between the close before it and its own close. "Bigger than usual" is the same as in market.ts:
 * it beats 80% of the last 60 days.
 * @template {{ at: number }} T
 * @param {{ t: string, c: number }[]} daily candles, oldest first. The last may be today's, still moving
 * @param {T[]} items filings and headlines
 * @returns {{ moves: { day: string, move: number, before: T[] }[], waiting: T[] }} waiting: came out after the last close
 */
export function matchMoves(daily, items) {
  const days = daily.map(b => b.t), last = days[days.length - 1];
  const on = items.map(x => [feltOn(days, x.at), x]), all = daily.map((b, i) => i ? b.c / daily[i - 1].c - 1 : 0), moves = [];
  for (let i = daily.length - 1; i > Math.max(0, daily.length - 1 - LOOK); i--) {
    const s = size(all.slice(1, i + 1));
    if (s && s.share >= 0.8) moves.push({ day: days[i], move: all[i], before: on.filter(([d]) => d === days[i]).map(([, x]) => x) });
  }
  return { moves, waiting: on.filter(([d, x]) => d === null && partOfDay(x.at).day >= last).map(([, x]) => x) };
}

/** Headlines that are stock tips, lists, questions, or that only look back at how the price moved. */
const FILLER = [/\?/, /^prediction\b/i, /\bvs\.?\s/i, /\b(better|best|top|cheap|undervalued|overvalued|fair value|trending|millionaire|dividend stocks?|key facts|things to know|to know (about|beyond)|stocks? to (buy|watch|own)|should you|how much|how many|here'?s (why|what|how)|here is)\b/i, /\$1,?0{3}\b/, /\b(donat|sponsor)/i, /^why\b.*\b(stock|shares)\b/i, /\b(out|under)(paced?|paces|performs?|performed)\b/i, /\bthan (the )?(broader )?market\b/i, /\bstock (market today|performance)\b/i, /\bmarket (talk|chatter)\b/i];
/** @param {string} title */
export const isFiller = title => FILLER.some(re => re.test(title));

export const RESULTS = 'its earnings results';
/** What an 8-K is about, by its item numbers at the SEC, most telling first. Bylaws, exhibits and the like are left out. */
const ITEMS = [
  ['1.03', 'bankruptcy'], ['4.02', 'past reports that can no longer be relied on'], ['3.01', 'a notice about its place on the stock exchange'], ['2.02', RESULTS],
  ['5.01', 'a change of who controls the company'], ['2.01', 'a business it finished buying or selling'], ['1.01', 'a new major agreement'], ['1.02', 'a major agreement that ended'],
  ['2.05', 'job cuts or closures'], ['2.06', 'a large write-down'], ['2.04', 'a debt it may have to repay early'], ['5.02', 'a change of directors or top managers'], ['4.01', 'a new auditor'],
  ['1.05', 'a cyberattack'], ['3.02', 'new shares it sold privately'], ['2.03', 'new debt'], ['5.07', 'votes by its shareholders'], ['7.01', 'information for investors'], ['8.01', 'other news'],
];
/** Routine on their own. A quarterly or yearly report comes after the earnings results that already gave the news. */
const ROUTINE = ['2.03', '3.02', '5.07', '7.01', '8.01'];
/** Whether a filing says nothing that matters by itself. @param {string} form @param {string} items */
export const isRoutine = (form, items) => form !== '8-K' || !items.split(',').some(x => { const id = x.trim(); return ITEMS.some(([i]) => i === id) && !ROUTINE.includes(id); });
const FORMS = { '10-Q': 'its quarterly report', '10-K': 'its yearly report' };
/**
 * What a filing at the SEC is about, in a few words, or null when it is not worth showing.
 * @param {string} form
 * @param {string} items "2.02,9.01"
 */
export function filingWords(form, items) {
  if (FORMS[form]) return FORMS[form];
  if (form !== '8-K') return null;
  const has = items.split(',').map(x => x.trim()), found = ITEMS.filter(([id]) => has.includes(id)).map(([, words]) => words);
  return found.length ? found.slice(0, 2).join(' and ') : null;
}
