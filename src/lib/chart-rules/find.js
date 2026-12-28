// "Find stocks": six plain questions about each stock of the scorecard. Nobody would say no to any of them, and hardly any stock has
// them all, so the page asks for a choice: the one thing somebody wants most, and then the catches they can't live with. The same
// choice gives everyone the same list, in the order of the alphabet: never ranked, and never worded as stocks to own. Pure, no I/O.

import { COMPANY_TEST } from './company.js';
import { RIDES } from './risk.js';

/** Raise this when a question or its limit changes, so that old and new lists can be told apart. */
export const FIND_VERSION = 1;
/** Sales growth over a year that counts as growing, and the place for price among similar companies that counts as low. */
export const GROWING = 0.1, LOW_PRICE = 65;
/** After this many days the figures of the reports are too old to answer with. The same as for the letter on Charts. */
const TOO_OLD = 120;

/**
 * What testing showed (counts in data/growth-odds.json, starts 2012 to 2025): of companies whose sales grew 10% or more, how many in 100 did
 * so again the next year, and of all companies.
 */
export const GROWTH_TEST = { again: 55, all: 37 };

/**
 * `bit` marks the answer in the saved lists: never use one again for another question.
 * `few` ends "Only 11 in 100 ...", and `catch` is what a no is called beside a stock.
 * `meant` is what the answer has meant in the past, from our own tests. Null: not tested.
 * @type {{ id: string, bit: number, name: string, text: string, few: string, catch: string, meant: string | null }[]}
 */
export const QUESTIONS = [
  { id: 'calm', bit: 1, name: 'A calm ride', text: 'Small price moves from day to day', few: 'have a calm ride', catch: 'Bumpy ride', meant: `Between ${RIDES[0].odds} and ${RIDES[1].odds} such stocks fell 20% or more within six months. Of the very bumpy ones, ${RIDES[3].odds}.` },
  { id: 'strong', bit: 2, name: 'A strong company', text: 'Our letter A or B, against similar companies', few: 'are strong companies', catch: 'Not a strong company', meant: `About ${Math.round(COMPANY_TEST.failedA[0])} in 100 with an A were in deep trouble within two years. With an E, ${Math.round(COMPANY_TEST.failedE[0])} to ${Math.round(COMPANY_TEST.failedE[1])} in 100.` },
  { id: 'growing', bit: 4, name: 'Growing sales', text: 'Up 10% or more in a year', few: 'have growing sales', catch: 'Little growth', meant: `${GROWTH_TEST.again} in 100 grew that much again the next year. Of all companies, ${GROWTH_TEST.all} in 100.` },
  { id: 'profit', bit: 8, name: 'Making money', text: 'A profit over the last four quarters', few: 'make money', catch: 'Losing money', meant: null },
  { id: 'cash', bit: 16, name: 'More cash than debt', text: 'Enough to pay back all it borrowed', few: 'have more cash than debt', catch: 'More debt than cash', meant: null },
  { id: 'price', bit: 32, name: 'A low price for its profit', text: 'Lower than for most similar companies', few: 'have a low price', catch: 'Not a low price', meant: null },
];
export const EVERY = QUESTIONS.reduce((t, q) => t | q.bit, 0);

/**
 * @typedef {{ ride: number | null, rating: any, figures: any }} Facts ride: the label from `readRisk`; rating and figures from src/lib/company-rating.ts
 * @typedef {{ s: string, name: string, about: string, yes: number, known: number, ride: number | null, letter: string | null, growth: number | null }} Stock
 */

/**
 * True when the sales in the data can't be right. Some companies mark a year as a quarter in their filing, or a quarter as a year; then the
 * year does not fit its last quarter, and the two disagree on whether sales grow. And sales this small, for companies of this size, are only
 * a part of them.
 */
export function salesInDoubt(f) {
  if (!f || f.sales === null) return false;
  if (f.sales < 3e8) return true;
  if (!(f.salesBefore > 0) || !(f.quarter > 0) || !(f.quarterBefore > 0)) return false;
  const fit = f.sales / (4 * f.quarter), grows = (now, before) => now / before - 1 >= GROWING;
  return (fit > 1.4 || fit < 0.7) && grows(f.sales, f.salesBefore) !== grows(f.quarter, f.quarterBefore);
}

/**
 * The answers for one stock. What we can't tell is not a no: it is left out of `known`.
 * @param {Facts} x @param {string} today YYYY-MM-DD
 */
export function answersOf({ ride, rating, figures }, today) {
  const fresh = rating && (Date.parse(today) - Date.parse(rating.asOf)) / 864e5 <= TOO_OLD, f = fresh ? figures : null, doubt = salesInDoubt(f);
  // the letter and the place for price lean on sales too
  const letter = fresh && !doubt && rating.kind === 'standard' ? rating.letter ?? null : null;
  const price = fresh && !doubt && rating.kind === 'standard' ? rating.factors?.find(x => x.name === 'Valuation')?.score ?? null : null;
  const growth = f && !doubt && f.sales !== null && f.salesBefore > 0 ? f.sales / f.salesBefore - 1 : null;
  // for a bank, insurer or lender, cash and debt are its trade
  const cash = f && !f.lender && f.cash !== null && f.debt !== null ? f.cash > f.debt : null;
  const said = {
    calm: ride === null ? null : ride <= 1, // calm or fairly calm
    strong: letter && 'AB'.includes(letter), growing: growth === null ? null : growth >= GROWING,
    profit: f && f.profit !== null ? f.profit > 0 : null, cash, price: price === null ? null : price >= LOW_PRICE,
  };
  let yes = 0, known = 0;
  for (const { id, bit } of QUESTIONS) if (said[id] !== null) { known |= bit; if (said[id]) yes |= bit; }
  return { yes, known, ride, letter, growth };
}

/**
 * The stocks with a yes to every question asked, and how many could be on the list too but for something we can't tell.
 * @param {Stock[]} stocks @param {number} want the bits of the questions
 */
export function pick(stocks, want) {
  return {
    list: stocks.filter(x => (x.yes & want) === want),
    unknown: stocks.filter(x => (x.yes & want) !== want && ((x.yes | (EVERY & ~x.known)) & want) === want).length,
  };
}

/** What somebody can want most. Making money is left to the catches, because nearly every large company does. */
export const WANTS = ['calm', 'growing', 'price', 'strong'].flatMap(id => QUESTIONS.filter(q => q.id === id));

/** What speaks against a stock: every question with a no. What we can't tell is left out. @param {Stock} x */
export const catchesOf = x => QUESTIONS.filter(q => x.known & q.bit && !(x.yes & q.bit));

/** How many in 100 have it, of those we can tell. @param {Stock[]} stocks @param {number} bit */
export function shareOf(stocks, bit) {
  const known = stocks.filter(x => x.known & bit);
  return known.length ? Math.round(known.filter(x => x.yes & bit).length / known.length * 100) : null;
}

/**
 * What somebody gives up with a want: the other want that is rarest among these stocks, next to all of them. Counted from today's answers.
 * @param {Stock[]} stocks @param {number} bit
 * @returns {{ q: typeof QUESTIONS[number], here: number, all: number } | null}
 */
export function priceOf(stocks, bit) {
  const group = pick(stocks, bit).list;
  const others = WANTS.filter(q => q.bit !== bit).map(q => ({ q, here: shareOf(group, q.bit), all: shareOf(stocks, q.bit) })).filter(x => x.here !== null && x.all && x.here < x.all);
  return others.sort((a, b) => a.here / a.all - b.here / b.all)[0] ?? null;
}

/** "A calm ride and growing sales". */
export function namesOf(want) {
  const n = QUESTIONS.filter(q => want & q.bit).map((q, i) => i ? q.name[0].toLowerCase() + q.name.slice(1) : q.name);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? '';
}
