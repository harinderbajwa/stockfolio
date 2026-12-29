// What the news says the whole market, or one industry, moved on. Headlines about markets nearly always have the
// same form: what prices did, a word such as "as" or "after", and then the reason. Here that form is read: only
// headlines from news desks that fit the way the price really went, and only reasons on the list below. Prices can't
// show how much belongs to each of two reasons on one day, so nothing here says so. Pure functions, no I/O.
import { feltOn, partOfDay } from './timing.js';

const UP = /^(rises?|rising|rose|gains?|gained|climb\w*|higher|rall(y|ies|ied)|jump\w*|surg\w+|soar\w*|advanc\w+|rebound\w*|up|tops?|recover\w*)$/i;
const DOWN = /^(falls?|falling|fell|slips?|slipped|dips?|dipped|drops?|dropped|lower|slid\w*|sinks?|sank|tumbl\w*|down|loss\w*|lose\w*|lost|declin\w*|retreat\w*|slump\w*|plung\w*|eases?|eased|sell-?off)$/i;
/** "Stocks fall after ...": what happened comes first, then the reason. */
export const AFTER = /\b(as|after|amid|on|following|due to|because of|because|with)\b/i;
/** "Trade truce lifts stocks": the reason comes first. */
export const LIFTS = /^(.{4,}?)\b(lifts?|boosts?|fuels?|spurs?|helps?|supports?|buoys?)\b(.+)$/i, PRESSES = /^(.{4,}?)\b(weighs? on|drags?|pressures?|hits?|damps?|hurts?|batters?|rattles?)\b(.+)$/i;
/** News desks that report on markets. Yahoo also lists stock tips and press releases, which are left out. */
export const DESKS = /^(reuters|associated press|bloomberg|the wall street journal|wall street journal|yahoo finance|mt newswires|afp|investing\.com|barchart|cnbc|marketwatch|barron|financial times|investopedia|investorshub|investor's business daily|business insider|cnn|fortune|usa today|coindesk)/i;
/** Words that say a headline is about US stocks as a whole. */
export const WALL_STREET = /^(stocks?|shares|equities|(stock |equity )?futures)\b|\b(us|u\.s\.|american) (stocks?|shares|equit(y|ies)|(stock |equity )?futures)( indexes| indices)?\b|\bwall st(reet)?\b|\bs&p 500\b|\bdow\b|\bnasdaq\b/i;

/** The first word that says up (1) or down (-1), or 0. @param {string} text @returns {number} */
export function way(text) {
  for (const w of text.split(/[^\w-]+/)) if (UP.test(w)) return 1; else if (DOWN.test(w)) return -1;
  return 0;
}
/** Before the market opens, headlines are about what may come. Once it has traded, they count for less. */
export const EARLY = /\b(futures|pre-?(bell|market)|before the bell)\b/i;

const PLACES = 'Cuba|Iran|Israel|Gaza|Lebanon|Ukraine|Russia|Taiwan|China|Venezuela|North Korea|Syria|Yemen|Hormuz|Red Sea|Middle East|Mexico|Greenland|Panama|India|Pakistan';
const FIGHT = 'strikes?|attacks?|war|bomb\\w*|missiles?|tensions?|troops|invasion|invades?|conflict|cease-?fire|truce|sanctions|blockade|developments|next move', IAN = '(?:n|ian|s|i)?';
/** "Cuba strikes", "attack on Cuba": the place and the fight belong together. */
const FIGHTS = [new RegExp(`\\b(${PLACES})${IAN}\\b[^,;:]{0,15}\\b(?:${FIGHT})\\b`, 'gi'), new RegExp(`\\b(?:${FIGHT})\\b (?:on|in|with|against|over|near) (?:the )?(${PLACES})${IAN}\\b`, 'gi')];
/** What comes after these did not move prices that way. */
const BUT = /\b(while|despite|even as|offsets?|offsetting|though|but)\b/i;
/** What headlines give as a reason: id, words for the page, and how they say it. */
const REASONS = [
  ['export', 'chip export rules', /\b((chip|export|ai chip)s? (export )?(controls?|curbs?|bans?|rules|restrictions?|limits)|chip export\w*|chips? (bill|legislation))\b/i],
  ['rates', 'interest rates', /\b(yields?|rate (hikes?|cuts?|rise|path|bets|decision|outlook)|interest rates?|the fed|fed('s|’s)?|fomc|powell|treasur(y|ies))\b/i],
  ['inflation', 'inflation', /\b(inflation|cpi|pce|ppi|consumer prices)\b/i],
  ['jobs', 'jobs figures', /\b(jobs (report|data|growth)|payrolls?|unemployment|jobless claims|labor market)\b/i],
  ['tariffs', 'tariffs and trade', /\b(tariffs?|trade (war|deal|talks|truce|tensions))\b/i],
  ['oil', 'oil prices', /\b(oil|crude)\b(?! (stocks|shares))/i],
  ['ai', 'the AI trade', /\bai\b.{0,20}\b(trade|worr\w+|fears?|jitters|spending|bubble|concerns?|doubts?|optimism|boom|demand|valuations?)\b|\b(worr\w+|fears?|jitters|concerns?|doubts?|optimism) (about|over|on|around) (the )?ai\b/i],
  ['earnings', 'company earnings', /\b(earnings|quarterly results)\b/i],
  ['growth', 'the economy', /\b(recession|gdp|economic (growth|data|slowdown)|consumer (confidence|sentiment|spending)|retail sales)\b/i],
  ['banks', 'worries about banks', /\b(bank (failures?|collapse|run)|credit (fears|worries|stress)|bad loans)\b/i],
  ['shutdown', 'the US budget', /\b(government shutdown|debt ceiling|us debt|budget (deal|talks))\b/i],
  ['drugs', 'drug prices and rules', /\b(drug pric\w+|medicare|medicaid|most[- ]favored[- ]nation|vaccine policy)\b/i],
];
/** The reasons in a piece of text, in our words. A fight abroad goes by the name of the place. @param {string} text @returns {string[]} */
export function reasonsIn(text) {
  text = text.split(BUT)[0];
  return [...new Set(FIGHTS.flatMap(re => [...text.matchAll(re)].map(m => m[1]))), ...REASONS.filter(([, , re]) => re.test(text)).map(([, words]) => words)];
}

/** Another country's market, in a headline that says nothing of the US one. */
const ABROAD = /\b(ftse|dax|cac|stoxx|nikkei|kospi|hang seng|sensex|nifty|tsx|bovespa|europe(an)?|asian?|uk|london|canadian|japan(ese)?|chinese|hong kong|indian)\b/i, US = /\b(us|u\.s\.|american|wall st(reet)?|s&p 500|dow|nasdaq)\b/i;
/** What may come, or what someone thinks: no report of what prices did. */
const GUESS = /\b(could|may|might|should|sees?|expects?|predicts?|names|picks|says)\b/i;

/** How headlines name an industry, by its fund. One without an entry gets no news of its own. */
const NAMED = {
  SMH: 'chips?|chipmakers?|semiconductors?', IGV: 'software', XLK: 'tech|technology|big tech', XBI: 'biotechs?', PPH: 'drugmakers?|pharma\\w*|drug (stocks|shares|makers)', XLV: 'health ?care', IHF: 'health insurers?|managed care', IHI: 'medical devices?|medtech',
  KRE: 'regional (banks?|lenders)', KBE: 'banks?|lenders', XLF: 'financials?|banks?', KIE: 'insurers?|insurance', XLE: 'energy (stocks|shares|sector)|oil (majors|stocks|producers)', XOP: 'oil (majors|stocks|producers|companies)|energy (stocks|shares)', OIH: 'oil ?(field)? services?',
  ITB: 'homebuilders?|home builders?|housing stocks', ITA: 'defen[sc]e (stocks|shares|contractors)|aerospace', JETS: 'airlines?', IYT: 'truckers?|railroads?|transport(ation)? (stocks|shares)', XLU: 'utilit(y|ies)', XLRE: 'reits?|real estate', XLB: 'materials (stocks|shares)|chemical (stocks|makers)',
  GDX: 'gold miners?|miners|gold stocks', COPX: 'copper (miners?|stocks)', SLX: 'steel ?(makers?|stocks|shares)', XRT: 'retailers?|retail (stocks|shares)', TAN: 'solar', URA: 'uranium', PEJ: 'travel stocks|cruise|casinos?|hotels?', XLY: 'consumer discretionary|travel stocks|retailers?', XLP: 'consumer staples', FDN: 'internet stocks|big tech', XLC: 'media stocks|communication services', XLI: 'industrials?',
};
const named = Object.fromEntries(Object.entries(NAMED).map(([fund, of]) => [fund, new RegExp(`\\b(${of})\\b`, 'i')]));

/**
 * What a headline says: which way prices went, and on what. Null when it does not have the form, or is a question.
 * @param {string} title
 * @param {string} fund 'SPY' for the whole market
 * @returns {{ way: number, reasons: string[] } | null}
 */
export function readHeadline(title, fund) {
  const t = title.replace(/^(update|[^:]*\btoday\b[^:]*): */i, ''), us = t.search(WALL_STREET), own = named[fund];
  if (/\?|^sector update/i.test(t) || (fund !== 'SPY' && !own?.test(t)) || (ABROAD.test(title) && !US.test(title))) return null;
  const cut = t.search(new RegExp(`${AFTER.source}|:`, 'i')), about = fund === 'SPY' ? us : Math.max(us, t.search(own));
  if (about < 0 || GUESS.test(cut > 0 ? t.slice(0, cut) : t)) return null;
  if (cut > 0) {
    const first = t.slice(0, cut), w = way(first), reasons = reasonsIn(t.slice(cut));
    // for an industry, either it is what moved, or it is in the reason itself: "indexes fall after new chip controls"
    if (w && first.search(fund === 'SPY' ? WALL_STREET : new RegExp(`${WALL_STREET.source}|${own.source}`, 'i')) >= 0 && reasons.length) return { way: w, reasons };
  }
  for (const [re, w] of [[LIFTS, 1], [PRESSES, -1]]) {
    const verb = t.match(re), reasons = verb ? reasonsIn(verb[1]) : [];
    if (verb && reasons.length && (WALL_STREET.test(verb[3].trim()) || own?.test(verb[3]))) return { way: w, reasons };
  }
  return null;
}

/** The day a headline about prices is about. After the close and until midnight it looks back at that day, unless it is about what may come. */
function dayOf(days, n) {
  const { day, part } = partOfDay(n.at);
  return part === 'after' && !EARLY.test(n.title) && days.includes(day) ? day : feltOn(days, n.at);
}
/** Headlines kept for one day of the market or of one industry. */
const A_DAY = 6;
/**
 * Which headlines to keep about the market or one industry, from those kept before and new ones: from each news desk
 * one for each reason, the newest, those written while the market was open first.
 * @param {any[]} kept
 * @param {{ title: string, publisher: string, url: string, at: number }[]} fresh
 * @param {string[]} days closed trading days, oldest first
 * @param {string} fund
 */
export function rememberReasons(kept, fresh, days, fund) {
  const known = new Set(kept.map(k => k.url)), byDay = new Map();
  for (const n of [...kept, ...fresh.filter(f => !known.has(f.url) && DESKS.test(f.publisher))]) {
    const read = readHeadline(n.title, fund);
    if (read) { const day = dayOf(days, n); byDay.set(day, [...byDay.get(day) ?? [], { n, read, early: EARLY.test(n.title) ? 1 : 0 }]); }
  }
  const out = [];
  for (const list of byDay.values()) {
    const seen = new Set();
    out.push(...list.sort((a, b) => a.early - b.early || b.n.at - a.n.at).filter(({ n, read }) => { const fresh = read.reasons.filter(r => !seen.has(`${n.publisher} ${read.way} ${r}`)); fresh.forEach(r => seen.add(`${n.publisher} ${read.way} ${r}`)); return fresh.length; }).slice(0, A_DAY)
      .map(({ n, read }) => ({ title: n.title, publisher: n.publisher, url: n.url, at: n.at, topic: read.reasons[0], outlets: [n.publisher], story: n.at, weight: 1 })));
  }
  return out.sort((a, b) => a.at - b.at);
}

/** With no headline of its own a day may still go on with what was in the news this many trading days before. */
const GOES_ON = 2;
/**
 * The reasons in the news for one day's move of the market or an industry, those with the most outlets first.
 * @param {any[]} kept
 * @param {string[]} days up to and with that day; the last may still be going on
 * @param {number} i which of them
 * @param {number} move of the market or the fund that day. Headlines that say the opposite are left out
 * @param {string} fund
 * @returns {Reason[]}
 */
export function reasonsOf(kept, days, i, move, fund) {
  const read = kept.map(n => ({ n, on: days.indexOf(dayOf(days, n) ?? ''), ...readHeadline(n.title, fund) })).filter(r => r.reasons && r.on >= 0);
  const early = n => EARLY.test(n.title) ? 1 : 0, outlets = l => new Set(l.map(n => n.publisher)).size;
  for (let k = i; k >= Math.max(0, i - GOES_ON); k--) {
    const by = new Map();
    for (const r of read) if (r.on === k && r.way === Math.sign(move)) for (const w of r.reasons) by.set(w, [...by.get(w) ?? [], r.n]);
    if (!by.size) continue;
    return [...by].map(([words, news]) => {
      // back to the first day it was in the news, as long as it did not go quiet for longer than GOES_ON
      let first = k;
      for (const on of new Set(read.filter(r => r.reasons.includes(words) && r.on < k).map(r => r.on).sort((a, b) => b - a))) if (first - on <= GOES_ON) first = on; else break;
      return { words, since: first < i ? days[first] : null, today: k === i, news: news.sort((a, b) => early(a) - early(b) || b.at - a.at) };
    }).sort((a, b) => early(a.news[0]) - early(b.news[0]) || outlets(b.news) - outlets(a.news) || b.news[0].at - a.news[0].at).slice(0, 3);
  }
  return [];
}
/** @typedef {{ words: string, since: string | null, today: boolean, news: { title: string, publisher: string, url: string, at: number }[] }} Reason since: the first day it was in the news, when that is before this one. today: false when only the days before had it */
