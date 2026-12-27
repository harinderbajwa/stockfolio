// The research record: what our research says about one stock after one close, for every time frame, as it is
// saved and never changed afterwards. It is made from public prices and reports alone. It takes nothing about any
// member, so there is nothing in it that could differ from one member to the next. Pure functions, no I/O.
// src/lib/research.ts loads and saves, migration 20261229000000_research_records.sql keeps them.
import { readCompany } from './company.js';
import { readConflict } from './conflict.js';
import { compareDrop } from './decide.js';
import { barsFor, readFrame, readLadder, ROLES } from './ladder.js';
import { readMeans } from './means.js';
import { readOutlook } from './outlook.js';
import { readPoints } from './points.js';
import { earningsMove, readRisk } from './risk.js';

/** Raise this when a rule or a wording that ends up in a record changes. Every stock then gets a new record on the next night. */
export const RESEARCH_VERSION = 1;

/** @typedef {{ id: string, label: string, tile: string, state: 'good' | 'look' | 'unknown', head: string, text: string, used: [string, string][] }} RecordPoint */
/** @typedef {{ side: number, word: string, when: string, points: RecordPoint[], disagree: { a: string, b: string, note: string }[] }} RecordTime */
/** @typedef {{ name: string, url: string, at: string | null }} RecordSource at: the day it goes up to, or was published */
/**
 * @typedef {{ name: string, price: number, times: Record<'day' | 'short' | 'medium' | 'long', RecordTime>, company: RecordPoint[], sources: RecordSource[], next: string | null }} ResearchRecord
 *   price: the close it starts from. company: the points that are the same for every time frame. next: the day of its next report, as expected then
 */

const exact = v => `$${v.toFixed(2)}`;
/** Estimates in round dollars, or in cents for a cheap stock: more digits would look too exact. */
const about = v => `$${v.toLocaleString('en-US', v < 20 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;

const directions = src => {
  const frames = {}, read = tf => (frames[tf] ??= readFrame(barsFor(tf, src), tf));
  return ROLES.map(role => { const fr = { bias: read(role.bias), setup: read(role.setup), trigger: read(role.trigger) }; return { role, bias: fr.bias, L: readLadder(fr, role, { fmt: exact }) }; });
};

/**
 * What has to change for a new record before a week is over: the direction over months or years, the company letter,
 * a new earnings report, or our own rules. The direction over days and weeks turns too often for that.
 * @param {{ src: Record<string, any[]>, letter: string | null, report: string | null }} x report: the day of its last report
 */
export function researchKey({ src, letter, report }) {
  const side = Object.fromEntries(directions(src).map(({ role, L }) => [role.id, L.state === 'no-data' ? 'x' : L.side]));
  return [RESEARCH_VERSION, side.medium, side.long, letter ?? '-', report ?? '-'].join(' ');
}

/**
 * @param {{ symbol: string, name: string, src: Record<string, any[]>, market: { t: string, c: number }[], fundItself: boolean,
 *   group: { name: string, fund: string, tested: boolean } | null, fund: { t: string, c: number }[] | null,
 *   cik: string | null, figures: any, newer: any, report: any, filings: any[] | null, rating: any, reports: { past: string[], next: string | null } | null }} x
 *   src: closed candles by source interval, all up to the same close. market, fund: daily candles of SPY and of its industry's fund, up to the same day
 *   filings: its newest filings at the SEC, which tell the hour of its last report. rating: the answer of getCompanyRating. reports: null for a fund, which has none
 * @returns {ResearchRecord}
 */
export function researchOf({ symbol, name, src, market, fundItself, group, fund, cik, figures, newer, report, filings, rating, reports }) {
  const daily = src['1d'], last = daily.at(-1), now = last.c;
  const V = rating && readCompany(rating, last.t), info = { group, figures, report, cik, newer, filings, headlines: null, reach: null, failed: [] };
  const all = directions(src).map(({ role, bias, L }) => ({
    sym: symbol, name, now, daily, live: daily, L, bias, fundItself, market, fund, info, basic: false, loading: false, groupState: '',
    rating: V?.letter ? V : null, compared: rating?.kind === 'standard' && !V?.letter ? null : rating, next: reports?.next ?? null,
    drop: symbol === 'SPY' ? null : compareDrop(daily, market, role.id, fund && group ? { ...group, daily: fund } : null),
    ride: readRisk(daily, now), week: null, earnings: reports ? earningsMove(daily, reports.past) : null, outlook: readOutlook(role.id, daily, now, reports), exact, about,
  }));
  const ofTime = ['trend', 'fall', 'range'], read = all.map(readPoints);
  /** @returns {RecordPoint} */
  const keep = ({ id, label, tile, state, head, text, used }) => ({ id, label, tile, state, head, text, used: used.map(([k, v]) => [k === 'Price now' ? 'Closing price' : k, v]) }); // read later, "now" would be wrong
  const times = Object.fromEntries(all.map((x, i) => [x.L.role, {
    ...read[i].gist, points: read[i].points.filter(p => ofTime.includes(p.id)).map(keep),
    disagree: (readConflict(x)?.pairs ?? []).map(({ a, b, note }) => ({ a: a.text, b: b.text, note })),
  }]));
  // what came out this week changes by the hour, so it is not part of a record
  const company = read[0].points.filter(p => !ofTime.includes(p.id) && p.id !== 'news').map(keep);

  /** @type {Map<string, RecordSource>} */
  const sources = new Map();
  for (const line of all.flatMap(x => readMeans(x).lines).filter(l => l.id !== 'news')) for (const { name: title, url } of line.links) {
    if (!url.startsWith('https://') || sources.has(url)) continue; // our own pages are no source
    sources.set(url, { name: title, url, at: url.includes('/history/') ? last.t : url.includes('sec.gov') ? figures?.filed ?? null : url.includes('/analysis/') ? report?.day ?? null : null });
  }
  return { name, price: now, times: /** @type {any} */ (times), company, sources: [...sources.values()], next: reports?.next ?? null };
}
