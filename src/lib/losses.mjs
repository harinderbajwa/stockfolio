// The stocks a member owns below what they paid, sized by the question they pick, and what waiting, adding or selling
// does to each. Plain arithmetic on their own records: the member asks, and it never ranks by a view of its own or says
// what to do. No AI. Pure, so tests/losses.test.mjs can check it.
import { countdown } from "./tax-dates.mjs";
import { ifSold } from "./tax-estimate.mjs";

/**
 * @typedef {"lost" | "rise" | "tax" | "part" | "year"} Question
 * @typedef {{ day: string, days: number, shares: number, all: boolean }} Next the next shares to pass one year. all: none of the others is older
 * @typedef {{ s: string, worth: number, lost: number, down: number, rise: number, part: number, tax: number | null, over: number, half: { lost: number, tax: number | null }, dated: boolean, year: Next | null }} Loss
 *   lost: dollars below what was paid. down: the same as a part of what was paid. rise: how far the price has to go up to get back, as
 *   a part of today's. part: of everything they own. tax: how much less federal tax this year if all of it were sold, null when unknown.
 *   half: the same two for selling half, oldest shares first; its tax is null too when shares bought in the last 30 days would be kept, because
 *   they can block the loss. over: the loss left for later years after that sale. dated: their report has the day it was bought, and no more shares than they own now
 * @typedef {{ status: import("./tax-estimate.mjs").Status, income: number }} Me
 */

/**
 * A to Z. Stocks without a share count, price paid or price are left out.
 * @param {{ s: string, worth: number | null, gain: number | null, part: number | null, shares: number | null }[]} lines
 * @param {import("./tax-dates.mjs").TaxDates | null} tax from their uploaded trades
 * @param {Me | null} me @param {string} today
 * @returns {Loss[]}
 */
export function readLosses(lines, tax, me, today) {
  const sold = tax?.years[today.slice(0, 4)] ?? { short: 0, long: 0 };
  return lines.flatMap((l) => {
    if (!l.worth || l.gain == null || l.gain > -1 || !l.shares) return [];
    const lost = -l.gain, price = l.worth / l.shares, found = tax?.lots.filter((x) => x.s === l.s) ?? [];
    // A report with more shares than they own now is out of date for this stock.
    const lots = found.reduce((t, x) => t + x.shares, 0) <= l.shares * 1.01 ? found : [], next = countdown(lots, today)[0];
    const x = me && tax && lots.length ? ifSold(lots, tax.recent, () => price, { today, ...me, short: sold.short, long: sold.long }) : null;
    const known = lots.reduce((t, x) => t + x.shares, 0) >= l.shares * 0.99, part = known ? oldest(lots, l.shares / 2) : [];
    const kept = tax?.recent.some((r) => r.s === l.s && !r.ira), h = x && known && !kept ? ifSold(part, tax.recent, () => price, { today, ...me, short: sold.short, long: sold.long }) : null;
    const half = { lost: known ? part.reduce((t, p) => t + p.shares * (p.paid - price), 0) : lost / 2, tax: h ? -h.tax : null };
    return [{
      half, s: l.s, worth: l.worth, lost, down: lost / (l.worth + lost), rise: lost / l.worth, part: l.part ?? 0, tax: x ? -x.tax : null, over: x?.over ?? 0, dated: lots.length > 0,
      year: next ? { day: next.day, days: next.days, shares: next.shares, all: next.over === 0 && next.shares === next.all } : null,
    }];
  }).sort((a, b) => a.s.localeCompare(b.s));
}

/** The oldest shares up to a number, the way most brokers sell them. @param {import("./tax-dates.mjs").Lot[]} lots @param {number} want */
function oldest(lots, want) {
  let left = want;
  return [...lots].sort((a, b) => a.from.localeCompare(b.from)).flatMap((l) => {
    const shares = Math.min(l.shares, left);
    left -= shares;
    return shares > 1e-9 ? [{ ...l, shares }] : [];
  });
}

/** How big a stock's box is for a question: 0 when the question does not touch it. @param {Loss} x @param {Question} ask */
export function sizeOf(x, ask) {
  if (ask === "tax") return x.tax != null && x.tax >= 1 ? x.tax : 0;
  if (ask === "year") return x.year ? Math.max(1, 367 - x.year.days) : 0; // sooner is bigger
  return x[ask];
}

/** After putting in more at today's price: how far it then has to rise to break even. The loss so far stays. @param {Loss} x @param {number} amount */
export const riseAfter = (x, amount) => x.lost / (x.worth + amount);
