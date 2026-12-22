// "Buy in parts": spreading one purchase over three, a month apart, or sooner after a 10% drop.
//
// It is for someone who already wants to own the stock. It does not predict the price and it is
// not a way to earn more: see PARTS_TEST. Pure functions, no I/O.

import { shareWords } from './position.js';

export const PARTS = 3;
/** The next part comes early when the price falls this far below the last purchase. */
export const PARTS_DROP = 0.1;

/**
 * What testing showed (Dec 2026: 164 large US stocks, 2012 to 2026, value after about six months):
 * three parts by these same rules, next to buying everything at once. `bad` is the loss in the
 * worst 1 in 20 cases. Measure again after changing PARTS or PARTS_DROP.
 */
export const PARTS_TEST = { parts: { gain: 6.9, bad: 20 }, once: { gain: 8.1, bad: 22 } };

/** Today in New York as "2026-01-31". */
export const nyToday = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/** One month after a "2026-01-31" day, moved to Monday when it falls on a weekend. */
export function monthLater(day) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m counts from 1, so this is the next month's last day
  const t = new Date(Date.UTC(y, m, Math.min(d, last))), w = t.getUTCDay();
  if (w === 6 || w === 0) t.setUTCDate(t.getUTCDate() + (w === 6 ? 2 : 1));
  return t.toISOString().slice(0, 10);
}

/** The price that brings the next part forward. */
export const dropPrice = price => Math.round(price * (1 - PARTS_DROP) * 100) / 100;

/**
 * Whether to offer it: the stock is going up overall, the advice does not say to stay away, and
 * the holding time is long enough for three monthly parts.
 * @param {{ side: number, state: string }} L readLadder result
 * @param {{ key: string } | null} A advice, or null when they have not said if they own it
 * @param {string} role
 */
export const offerParts = (L, A, role) => (role === 'medium' || role === 'long') && L.side > 0
  && ['signal', 'wait-trigger', 'wait-pullback'].includes(L.state) && (!A || ['buy', 'wait', 'add', 'hold'].includes(A.key));

/**
 * One part of the money in words, such as "$667, about 3 shares".
 * @param {number | null} amount everything they plan to invest in this stock
 * @param {number | null} price today's price; leave it out for a later part
 * @param {(n: number) => string} fmt
 */
export function partWords(amount, price, fmt) {
  if (!amount) return 'a third of your money';
  const part = amount / PARTS;
  if (!price) return fmt(part);
  const n = Math.floor(part / price);
  return `${fmt(part)}, ${n ? `about ${shareWords(n)}` : 'less than one share'}`;
}

/**
 * Why the next part is due, or null when it is not yet.
 * @param {{ next_on: string, dip_price: number }} plan
 * @param {string} today
 * @param {number | null} low the lowest price since the last part, when known
 * @returns {'date' | 'drop' | null}
 */
export const partDue = (plan, today, low) => low != null && low <= plan.dip_price ? 'drop' : plan.next_on <= today ? 'date' : null;
