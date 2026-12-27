// "Did its managers buy?": purchases of a company's own shares by its directors and top managers, from their
// reports to the SEC (Form 4). A plain fact, never a reason to expect anything: see INSIDER_TEST. Pure functions, no I/O.

/** How far back to look, in days. */
export const LOOK_BACK = 90;

/**
 * Dec 2026: 2,000 US companies still listed, reports from 2006 on. How many in 100 beat the S&P 500 in the year after a purchase
 * of $10,000 or more, and how many similar stocks without one. In 2006 to 2015 it was 50 against 47. Large purchases and
 * several buyers were not reliably better, so the app must not say that they are.
 */
export const INSIDER_TEST = { bought: 40, without: 37, from: 2016, to: 2026 };

/** @typedef {{ id: string, role: string, day: string, shares: number, price: number }} Purchase id: the person's number at the SEC */

const inside = (xml, tag) => xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] ?? '';
/** A figure or word, which some fields wrap in <value>. */
const value = (xml, tag) => { const t = inside(xml, tag); return (inside(t, 'value') || t).trim(); };
const yes = v => v === '1' || v.toLowerCase() === 'true';

/** What someone does at the company, in plain words. Empty for a large shareholder who does not run it. */
function role(owner) {
  const title = value(owner, 'officerTitle');
  if (yes(value(owner, 'isOfficer'))) {
    if (/\b(former|division|segment|assistant|deputy)\b/i.test(title)) return 'a manager';
    if (/\bCFO\b|chief financial/i.test(title)) return 'the finance chief';
    if (/\bCEO\b|chief executive/i.test(title)) return 'the CEO';
    return 'a manager';
  }
  return yes(value(owner, 'isDirector')) ? 'a director' : '';
}

/**
 * Purchases on the open market in one report. Shares somebody was given, or got from options, are not purchases.
 * @param {string} xml
 * @returns {Purchase[]}
 */
export function readForm4(xml) {
  const owner = (xml.match(/<reportingOwner>[\s\S]*?<\/reportingOwner>/g) ?? []).find(role);
  if (!owner) return [];
  return (xml.match(/<nonDerivativeTransaction>[\s\S]*?<\/nonDerivativeTransaction>/g) ?? []).flatMap(t => {
    if (value(t, 'transactionCode') !== 'P' || value(t, 'transactionAcquiredDisposedCode') !== 'A') return [];
    const shares = Number(value(t, 'transactionShares')), price = Number(value(t, 'transactionPricePerShare')), day = value(t, 'transactionDate').slice(0, 10);
    return shares > 0 && price > 0 && day ? [{ id: value(owner, 'rptOwnerCik'), role: role(owner), day, shares, price }] : [];
  });
}

/**
 * A corrected report repeats the purchases of the first one.
 * @param {Purchase[]} list
 */
export const once = list => [...new Map(list.map(p => [[p.id, p.day, p.shares, p.price].join(' '), p])).values()];

const usd = v => { // no more digits than one needs
  const big = v >= 1e9 ? [1e9, ' billion'] : v >= 1e6 ? [1e6, ' million'] : null, step = v >= 1e4 ? 1000 : 10;
  return big ? `$${(v / big[0]).toFixed(1).replace('.0', '')}${big[1]}` : `$${(Math.round(v / step) * step).toLocaleString('en-US')}`;
};
const dayName = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const COUNT = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/**
 * The fact in words, always with how little it has meant.
 * @param {{ since: string, purchases: Purchase[] }} x since: the first day we looked at
 * @returns {{ big: string, text: string }}
 */
export function readInsiders({ since, purchases }) {
  const people = [...new Map(purchases.map(p => [p.id, p.role])).values()], T = INSIDER_TEST;
  if (!people.length) return { big: 'None bought', text: `Its managers and directors have reported no purchases since ${dayName(since)}. That is common and says little.` };
  const who = people.length > 1 ? `${COUNT[people.length] ?? people.length} of them` : people[0].charAt(0).toUpperCase() + people[0].slice(1);
  return {
    big: `${who} bought ${usd(purchases.reduce((t, p) => t + p.shares * p.price, 0))}`,
    text: `Reported since ${dayName(since)}. It has meant little: ${T.bought} in 100 such stocks beat the market in the next year, and ${T.without} in 100 without a purchase. Sales are not counted.`,
  };
}
